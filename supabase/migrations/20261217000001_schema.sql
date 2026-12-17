-- Thuis Gerust MVP – 1/3: tabellen, hulpfuncties en triggers
-- Doel: 5 tot 10 testgezinnen. Zo weinig mogelijk persoonsgegevens (GDPR):
-- geen adressen, geen medische gegevens, geen rijksregisternummers.

-- ---------- tabellen ----------
create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default now()
);

create table public.households (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),          -- bv. "Familie Peeters"
  senior_name text not null check (char_length(senior_name) between 1 and 80), -- voornaam volstaat
  neighbourhood text check (char_length(neighbourhood) <= 80),               -- alleen de wijk, geen adres
  monthly_budget numeric(10,2) not null default 150 check (monthly_budget >= 0),
  approval_limit numeric(10,2) not null default 40 check (approval_limit >= 0),
  created_at timestamptz not null default now()
);
create index on public.households (organisation_id);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  household_id uuid references public.households(id) on delete cascade,
  role text not null check (role in ('senior','family','coordinator','partner')),
  full_name text not null check (char_length(full_name) between 1 and 80),
  email text,
  created_at timestamptz not null default now(),
  constraint profile_household_needed check (role not in ('senior','family') or household_id is not null)
);
create index on public.profiles (household_id);
create index on public.profiles (organisation_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  household_id uuid references public.households(id) on delete cascade,
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role text not null check (role in ('family','coordinator')),
  full_name text not null check (char_length(full_name) between 1 and 80),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid,
  constraint invitation_household_needed check (role <> 'family' or household_id is not null)
);
create unique index invitations_open_email on public.invitations (lower(email)) where accepted_at is null;

create table public.pairing_codes (
  code text primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '48 hours',
  used_at timestamptz,
  used_by uuid
);

create table public.pairing_attempts (
  user_id uuid not null,
  attempted_at timestamptz not null default now()
);
create index on public.pairing_attempts (user_id, attempted_at);

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  category text not null default 'anders'
    check (category in ('IT','kapper','klusjes','vervoer','poetsen','maaltijd','administratie','anders')),
  text text check (char_length(text) <= 2000),
  audio_path text,
  status text not null default 'nieuw'
    check (status in ('nieuw','offerte_gevraagd','wacht_op_goedkeuring','ingepland','klaar','doorverwezen')),
  ai_suggestion jsonb,               -- voorstel van de intake; de coördinator bevestigt altijd zelf
  quote_amount numeric(10,2) check (quote_amount >= 0),
  quote_note text check (char_length(quote_note) <= 500),
  partner_name text check (char_length(partner_name) <= 80),
  scheduled_at timestamptz,
  approved_amount numeric(10,2),     -- wordt gezet door de goedkeuring van de familie (trigger)
  approved_at timestamptz,
  is_example boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint request_has_content check (coalesce(text, '') <> '' or audio_path is not null)
);
create index on public.requests (household_id, created_at desc);
create index on public.requests (organisation_id, status);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  decided_by uuid not null references public.profiles(id) on delete cascade,
  decision text not null check (decision in ('goedgekeurd','geweigerd')),
  amount numeric(10,2) not null,
  comment text check (char_length(comment) <= 500),
  created_at timestamptz not null default now()
);
create index on public.approvals (request_id);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  household_id uuid references public.households(id) on delete cascade,
  request_id uuid references public.requests(id) on delete cascade,
  kind text not null,                -- aanvraag, status, goedkeuring_nodig, goedkeuring, noodknop, notitie, ...
  message text not null check (char_length(message) <= 600),
  audience text not null default 'all' check (audience in ('all','team')),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index on public.events (household_id, created_at desc);
create index on public.events (organisation_id, created_at desc);

create table public.emergency_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  triggered_by uuid references public.profiles(id) on delete set null,
  status text not null default 'actief' check (status in ('actief','vals_alarm','afgehandeld')),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  resolved_by uuid,
  resolved_at timestamptz
);
create index on public.emergency_events (household_id, created_at desc);

create table public.monthly_billing (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  total_amount numeric(10,2) check (total_amount >= 0),
  payment_link text check (payment_link is null or payment_link ~ '^https://'),
  status text not null default 'open' check (status in ('open','verstuurd','betaald')),
  note text check (char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  unique (household_id, month)
);

-- ---------- hulpfuncties voor RLS (security definer, zodat policies niet in een lus geraken) ----------
create or replace function public.app_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.current_household() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from public.profiles where id = auth.uid()
$$;

create or replace function public.current_org() returns uuid
language sql stable security definer set search_path = public as $$
  select organisation_id from public.profiles where id = auth.uid()
$$;

create or replace function public.household_org(hh uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select organisation_id from public.households where id = hh
$$;

create or replace function public.is_coordinator(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'coordinator' and p.organisation_id = org)
$$;

create or replace function public.is_household_member(hh uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role in ('senior','family') and p.household_id = hh)
$$;

create or replace function public.can_see_household(hh uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_household_member(hh) or public.is_coordinator(public.household_org(hh))
$$;

create or replace function public.category_label(c text) returns text
language sql immutable as $$
  select case c when 'IT' then 'IT-hulp' when 'kapper' then 'Kapper' when 'klusjes' then 'Klusjes'
    when 'vervoer' then 'Vervoer' when 'poetsen' then 'Poetsen' when 'maaltijd' then 'Maaltijd'
    when 'administratie' then 'Administratie' else 'Andere vraag' end
$$;

create or replace function public.status_label(s text) returns text
language sql immutable as $$
  select case s when 'nieuw' then 'Nieuw' when 'offerte_gevraagd' then 'Offerte gevraagd'
    when 'wacht_op_goedkeuring' then 'Wacht op goedkeuring familie' when 'ingepland' then 'Ingepland'
    when 'klaar' then 'Klaar' when 'doorverwezen' then 'Doorverwezen' else s end
$$;

-- ---------- triggers: organisatie altijd afleiden van het huishouden ----------
create or replace function public.tg_set_org_from_household() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.household_id is not null then
    new.organisation_id := public.household_org(new.household_id);
    if new.organisation_id is null then
      raise exception 'Onbekend huishouden';
    end if;
  end if;
  return new;
end $$;

create trigger invitations_org before insert or update on public.invitations
  for each row execute function public.tg_set_org_from_household();
create trigger pairing_org before insert or update on public.pairing_codes
  for each row execute function public.tg_set_org_from_household();
create trigger emergency_org before insert on public.emergency_events
  for each row execute function public.tg_set_org_from_household();
create trigger billing_org before insert or update on public.monthly_billing
  for each row execute function public.tg_set_org_from_household();

-- profielen: huishouden moet bij dezelfde organisatie horen
create or replace function public.tg_profile_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.household_id is not null and public.household_org(new.household_id) is distinct from new.organisation_id then
    raise exception 'Huishouden hoort niet bij deze organisatie';
  end if;
  if tg_op = 'UPDATE' and new.id <> old.id then
    raise exception 'id kan niet wijzigen';
  end if;
  return new;
end $$;
create trigger profiles_check before insert or update on public.profiles
  for each row execute function public.tg_profile_check();

-- ---------- aanvragen ----------
create or replace function public.tg_requests_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := public.app_role();
begin
  new.organisation_id := public.household_org(new.household_id);
  if new.organisation_id is null then raise exception 'Onbekend huishouden'; end if;
  if auth.uid() is not null then
    new.created_by := auth.uid();
  end if;
  new.approved_amount := null;
  new.approved_at := null;
  if r is distinct from 'coordinator' and auth.uid() is not null then
    -- oudere en familie maken altijd een gewone nieuwe vraag
    new.status := 'nieuw';
    new.quote_amount := null; new.quote_note := null;
    new.partner_name := null; new.scheduled_at := null;
    new.ai_suggestion := null; new.is_example := false;
  end if;
  new.created_at := now(); new.updated_at := now();
  return new;
end $$;
create trigger requests_bi before insert on public.requests
  for each row execute function public.tg_requests_before_insert();

create or replace function public.tg_requests_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim numeric;
begin
  if new.household_id <> old.household_id or new.organisation_id <> old.organisation_id
     or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
    raise exception 'Huishouden, maker en aanmaakdatum van een aanvraag kunnen niet wijzigen';
  end if;
  new.updated_at := now();

  -- goedkeuring vervalt als het bedrag stijgt boven wat de familie goedkeurde
  if new.approved_amount is not null and coalesce(new.quote_amount, 0) > new.approved_amount then
    new.approved_amount := null; new.approved_at := null;
  end if;

  if new.status = 'wacht_op_goedkeuring' and new.status is distinct from old.status and new.quote_amount is null then
    raise exception 'Vul eerst een offertebedrag in voor je goedkeuring vraagt';
  end if;

  if new.status = 'ingepland' and old.status is distinct from 'ingepland' then
    select approval_limit into lim from public.households where id = new.household_id;
    if coalesce(new.quote_amount, 0) > coalesce(lim, 40)
       and (new.approved_amount is null or new.approved_amount < new.quote_amount) then
      raise exception 'Boven de limiet van € %: de familie moet eerst goedkeuren voor dit ingepland kan worden', lim
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger requests_bu before update on public.requests
  for each row execute function public.tg_requests_before_update();

create or replace function public.tg_requests_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare short text := left(coalesce(nullif(new.text, ''), 'Spraakbericht'), 60);
begin
  if tg_op = 'INSERT' then
    insert into public.events (organisation_id, household_id, request_id, kind, message, created_by)
    values (new.organisation_id, new.household_id, new.id, 'aanvraag',
            'Nieuwe vraag (' || public.category_label(new.category) || '): ' || short, auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.events (organisation_id, household_id, request_id, kind, message, created_by)
    values (new.organisation_id, new.household_id, new.id,
            case when new.status = 'wacht_op_goedkeuring' then 'goedkeuring_nodig' else 'status' end,
            case when new.status = 'wacht_op_goedkeuring'
                 then 'Goedkeuring nodig: ' || short || ' – € ' || to_char(new.quote_amount, 'FM999990.00')
                 else '"' || short || '" staat nu op: ' || public.status_label(new.status) end,
            auth.uid());
  end if;
  return null;
end $$;
create trigger requests_ai after insert or update on public.requests
  for each row execute function public.tg_requests_after();

-- ---------- goedkeuringen (alleen familie) ----------
create or replace function public.tg_approvals_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare req public.requests;
begin
  select * into req from public.requests where id = new.request_id;
  if req.id is null then raise exception 'Onbekende aanvraag'; end if;
  if req.status <> 'wacht_op_goedkeuring' then
    raise exception 'Deze aanvraag wacht niet op goedkeuring';
  end if;
  new.household_id := req.household_id;
  new.amount := req.quote_amount;
  if auth.uid() is not null then new.decided_by := auth.uid(); end if;
  new.created_at := now();
  return new;
end $$;
create trigger approvals_bi before insert on public.approvals
  for each row execute function public.tg_approvals_before_insert();

create or replace function public.tg_approvals_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare req public.requests; who text;
begin
  select * into req from public.requests where id = new.request_id;
  select full_name into who from public.profiles where id = new.decided_by;
  if new.decision = 'goedgekeurd' then
    update public.requests set approved_amount = new.amount, approved_at = new.created_at where id = new.request_id;
  else
    update public.requests set approved_amount = null, approved_at = null, status = 'offerte_gevraagd'
      where id = new.request_id;
  end if;
  insert into public.events (organisation_id, household_id, request_id, kind, message, created_by)
  values (req.organisation_id, req.household_id, req.id, 'goedkeuring',
          coalesce(who, 'Familie') || ' heeft ' || new.decision || ': ' || left(coalesce(nullif(req.text,''), 'Spraakbericht'), 60)
          || ' (€ ' || to_char(new.amount, 'FM999990.00') || ')', new.decided_by);
  return null;
end $$;
create trigger approvals_ai after insert on public.approvals
  for each row execute function public.tg_approvals_after_insert();

-- ---------- noodknop ----------
create or replace function public.tg_emergency_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := public.app_role();
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.triggered_by := auth.uid(); end if;
    new.status := 'actief'; new.resolved_by := null; new.resolved_at := null;
    new.created_at := now();
  else
    if new.household_id <> old.household_id or new.organisation_id <> old.organisation_id
       or new.triggered_by is distinct from old.triggered_by or new.created_at <> old.created_at then
      raise exception 'Alleen de status van een noodmelding kan wijzigen';
    end if;
    if r = 'senior' and new.status not in ('actief','vals_alarm') then
      raise exception 'De oudere kan een melding alleen als vals alarm markeren';
    end if;
    if new.status is distinct from old.status and new.status <> 'actief' then
      new.resolved_by := auth.uid(); new.resolved_at := now();
    end if;
  end if;
  return new;
end $$;
create trigger emergency_b before insert or update on public.emergency_events
  for each row execute function public.tg_emergency_before();

create or replace function public.tg_emergency_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; senior text;
begin
  select full_name into who from public.profiles where id = coalesce(auth.uid(), new.triggered_by);
  select senior_name into senior from public.households where id = new.household_id;
  if tg_op = 'INSERT' then
    insert into public.events (organisation_id, household_id, kind, message, created_by)
    values (new.organisation_id, new.household_id, 'noodknop',
      'NOODKNOP ingedrukt bij ' || coalesce(senior, 'de oudere') || ' (door ' || coalesce(who, 'onbekend') ||
      '). Bel bij gevaar meteen 112. Thuis Gerust is geen erkend personenalarm en geen hulpdienst.', auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.events (organisation_id, household_id, kind, message, created_by)
    values (new.organisation_id, new.household_id, 'noodknop_update',
      'Noodmelding ' || case new.status when 'vals_alarm' then 'gemarkeerd als vals alarm'
                                        when 'afgehandeld' then 'afgehandeld' else 'opnieuw actief' end ||
      ' door ' || coalesce(who, 'onbekend') || '.', auth.uid());
  end if;
  return null;
end $$;
create trigger emergency_a after insert or update on public.emergency_events
  for each row execute function public.tg_emergency_after();

create or replace function public.tg_touch_updated() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger billing_touch before update on public.monthly_billing
  for each row execute function public.tg_touch_updated();
