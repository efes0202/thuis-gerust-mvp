-- Thuis Gerust MVP – 4/4: zelfstandige partners, aangeboden beschikbaarheid en 1-klik-bevestigingslinks
-- Zelfstandige partners werken niet in loondienst: ze bieden vrijwillig beschikbaarheidsblokken aan
-- en mogen elk blok of elke losse opdracht zonder sanctie weigeren of verzetten.
-- Een opdracht ligt pas vast zodra de partner via de bevestigingslink accepteert.
-- De publieke bevestigingslink toont zo weinig mogelijk persoonsgegevens (alleen de wijk, geen adres, geen medische info).

-- ---------- partners & vrijwillig aangeboden beschikbaarheid ----------
create table public.partners (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  category text not null default 'anders'
    check (category in ('IT','kapper','klusjes','vervoer','poetsen','maaltijd','administratie','anders')),
  contact_note text check (char_length(contact_note) <= 160),   -- bv. gsm/WhatsApp/e-mail voor de coördinator
  notes text check (char_length(notes) <= 500),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.partners (organisation_id, active, name);

create table public.partner_availability_blocks (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners(id) on delete cascade,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 1 and 7), -- 1 = ma .. 7 = zo
  start_time text not null check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text not null check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and end_time > start_time),
  neighbourhood text not null check (char_length(neighbourhood) between 1 and 80),
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
create index on public.partner_availability_blocks (partner_id);
create index on public.partner_availability_blocks (organisation_id, day_of_week);

-- ---------- uitbreiding op aanvragen: voorkeursmomenten (max. 2) en partnerverwijzing ----------
alter table public.requests
  add column if not exists preferred_slots jsonb not null default '[]'::jsonb,
  add column if not exists partner_id uuid references public.partners(id) on delete set null;

alter table public.requests
  drop constraint if exists requests_preferred_slots_check;
alter table public.requests
  add constraint requests_preferred_slots_check
  check (jsonb_typeof(preferred_slots) = 'array' and jsonb_array_length(preferred_slots) <= 2);

-- werk bestaande insert-trigger bij zodat niet-coördinatoren geen partner_id kunnen meegeven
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
    new.status := 'nieuw';
    new.quote_amount := null; new.quote_note := null;
    new.partner_name := null; new.partner_id := null; new.scheduled_at := null;
    new.ai_suggestion := null; new.is_example := false;
  end if;
  new.created_at := now(); new.updated_at := now();
  return new;
end $$;

-- ---------- bevestigingslinks voor partners ----------
create table public.partner_confirmations (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (char_length(token) >= 24),
  request_id uuid not null references public.requests(id) on delete cascade,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  partner_id uuid references public.partners(id) on delete set null,
  partner_name text not null check (char_length(partner_name) between 1 and 80),
  job_summary text not null check (char_length(job_summary) between 1 and 400),
  neighbourhood text check (char_length(neighbourhood) <= 80), -- alleen de wijk, nooit een straatadres
  proposed_slots jsonb not null
    check (jsonb_typeof(proposed_slots) = 'array' and jsonb_array_length(proposed_slots) between 1 and 2),
  duration_min integer not null default 60 check (duration_min between 15 and 480),
  status text not null default 'wacht_op_partner'
    check (status in ('wacht_op_partner','geaccepteerd','geweigerd','ander_moment','ingetrokken')),
  accepted_slot timestamptz,
  alternative_slot timestamptz,
  partner_note text check (char_length(partner_note) <= 500),
  responded_at timestamptz,
  expires_at timestamptz not null default now() + interval '14 days',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.partner_confirmations (request_id, created_at desc);
create index on public.partner_confirmations (organisation_id, status);

-- ---------- triggers ----------
create or replace function public.tg_partners_bu() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger partners_bu before update on public.partners
  for each row execute function public.tg_partners_bu();

create or replace function public.tg_partner_block_org() returns trigger
language plpgsql security definer set search_path = public as $$
declare org uuid;
begin
  select organisation_id into org from public.partners where id = new.partner_id;
  if org is null then raise exception 'Onbekende partner'; end if;
  new.organisation_id := org;
  return new;
end $$;
create trigger partner_blocks_org before insert or update on public.partner_availability_blocks
  for each row execute function public.tg_partner_block_org();

-- ---------- RLS: alleen coördinatoren van de eigen organisatie hebben directe tabeltoegang ----------
alter table public.partners enable row level security;
alter table public.partner_availability_blocks enable row level security;
alter table public.partner_confirmations enable row level security;

revoke all on public.partners, public.partner_availability_blocks, public.partner_confirmations from anon;
grant select, insert, update, delete on public.partners, public.partner_availability_blocks, public.partner_confirmations to authenticated;

create policy partners_coord on public.partners for all to authenticated
  using (public.is_coordinator(organisation_id))
  with check (public.is_coordinator(organisation_id));

create policy partner_blocks_coord on public.partner_availability_blocks for all to authenticated
  using (public.is_coordinator(organisation_id))
  with check (public.is_coordinator(organisation_id));

create policy partner_conf_coord on public.partner_confirmations for all to authenticated
  using (public.is_coordinator(organisation_id))
  with check (public.is_coordinator(organisation_id));

-- ---------- RPC: coördinator maakt een 1-klik-bevestigingslink aan ----------
create or replace function public.create_partner_confirmation(
  p_request uuid,
  p_partner uuid,
  p_proposed_slots jsonb,
  p_job_summary text default null,
  p_duration_min integer default 60
) returns public.partner_confirmations
language plpgsql security definer set search_path = public as $$
declare
  req public.requests;
  hh public.households;
  par public.partners;
  tok text;
  summary text;
  slot_el jsonb;
  slot_ts timestamptz;
  clean_slots jsonb := '[]'::jsonb;
  conf public.partner_confirmations;
begin
  select * into req from public.requests where id = p_request;
  if not found or not public.is_coordinator(req.organisation_id) then
    raise exception 'Geen toegang tot deze aanvraag';
  end if;

  select * into hh from public.households where id = req.household_id;
  if coalesce(req.quote_amount, 0) > coalesce(hh.approval_limit, 40)
     and (req.approved_amount is null or req.approved_amount < req.quote_amount) then
    raise exception 'Boven de limiet van € %: de familie moet eerst goedkeuren voor je een partner kan laten bevestigen', coalesce(hh.approval_limit, 40)
      using errcode = 'P0001';
  end if;

  select * into par from public.partners where id = p_partner and organisation_id = req.organisation_id;
  if not found then
    raise exception 'Onbekende partner binnen deze organisatie';
  end if;

  if p_proposed_slots is null or jsonb_typeof(p_proposed_slots) <> 'array'
     or jsonb_array_length(p_proposed_slots) not between 1 and 2 then
    raise exception 'Kies 1 of 2 voorgestelde momenten';
  end if;

  for slot_el in select value from jsonb_array_elements(p_proposed_slots) loop
    if jsonb_typeof(slot_el) = 'string' then
      slot_ts := (slot_el #>> '{}')::timestamptz;
    elsif jsonb_typeof(slot_el) = 'object' and slot_el ? 'start' then
      slot_ts := (slot_el ->> 'start')::timestamptz;
    else
      raise exception 'Ongeldig tijdstip in voorgestelde momenten';
    end if;
    if slot_ts is null then raise exception 'Ongeldig tijdstip in voorgestelde momenten'; end if;
    clean_slots := clean_slots || jsonb_build_array(jsonb_build_object('start', slot_ts));
  end loop;

  summary := left(coalesce(nullif(trim(p_job_summary), ''), nullif(trim(req.text), ''), public.category_label(req.category)), 400);

  -- trek eventuele vorige openstaande bevestigingslink voor deze aanvraag in
  update public.partner_confirmations
     set status = 'ingetrokken'
   where request_id = req.id and status = 'wacht_op_partner';

  tok := replace(gen_random_uuid()::text, '-', '');

  insert into public.partner_confirmations (
    token, request_id, organisation_id, partner_id, partner_name,
    job_summary, neighbourhood, proposed_slots, duration_min, created_by
  ) values (
    tok, req.id, req.organisation_id, par.id, par.name,
    summary, hh.neighbourhood, clean_slots, coalesce(p_duration_min, 60), auth.uid()
  ) returning * into conf;

  insert into public.events (organisation_id, household_id, request_id, kind, message, audience, created_by)
  values (
    req.organisation_id, req.household_id, req.id, 'partner_bevestiging',
    'Bevestigingslink klaargezet voor partner ' || par.name || ' (' || jsonb_array_length(clean_slots) || ' voorgesteld(e) moment(en)).',
    'team', auth.uid()
  );

  return conf;
end $$;

-- ---------- RPC (publiek via token): toont uitsluitend die ene opdracht met minimale gegevens ----------
create or replace function public.get_partner_confirmation(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  tok text := trim(coalesce(p_token, ''));
  row_data record;
begin
  if char_length(tok) < 24 then return null; end if;

  select c.id, c.status, c.partner_name, c.job_summary, c.neighbourhood,
         c.proposed_slots, c.duration_min, c.accepted_slot, c.alternative_slot,
         c.partner_note, c.responded_at, c.expires_at,
         r.category, o.name as organisation_name
    into row_data
    from public.partner_confirmations c
    join public.requests r on r.id = c.request_id
    join public.organisations o on o.id = c.organisation_id
   where c.token = tok;

  if not found then return null; end if;

  return jsonb_build_object(
    'id', row_data.id,
    'status', row_data.status,
    'expired', (row_data.expires_at < now()),
    'partner_name', row_data.partner_name,
    'category', row_data.category,
    'category_label', public.category_label(row_data.category),
    'job_summary', row_data.job_summary,
    'neighbourhood', row_data.neighbourhood,
    'proposed_slots', row_data.proposed_slots,
    'duration_min', row_data.duration_min,
    'accepted_slot', row_data.accepted_slot,
    'alternative_slot', row_data.alternative_slot,
    'partner_note', row_data.partner_note,
    'responded_at', row_data.responded_at,
    'expires_at', row_data.expires_at,
    'organisation_name', row_data.organisation_name
  );
end $$;

-- ---------- RPC (publiek via token): partner accepteert, weigert of stelt ander moment voor ----------
create or replace function public.respond_partner_confirmation(
  p_token text,
  p_action text,
  p_slot timestamptz default null,
  p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  tok text := trim(coalesce(p_token, ''));
  conf public.partner_confirmations;
  req public.requests;
  hh public.households;
  chosen timestamptz;
  clean_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
  slot_ok boolean := false;
  el jsonb;
begin
  if char_length(tok) < 24 then
    raise exception 'Ongeldige of onbekende bevestigingslink';
  end if;

  select * into conf from public.partner_confirmations where token = tok for update;
  if not found then
    raise exception 'Ongeldige of onbekende bevestigingslink';
  end if;
  if conf.status <> 'wacht_op_partner' then
    raise exception 'Deze bevestigingslink is al beantwoord of ingetrokken';
  end if;
  if conf.expires_at < now() then
    raise exception 'Deze bevestigingslink is verlopen';
  end if;

  select * into req from public.requests where id = conf.request_id for update;
  select * into hh from public.households where id = req.household_id;

  if p_action = 'accepteren' then
    if coalesce(req.quote_amount, 0) > coalesce(hh.approval_limit, 40)
       and (req.approved_amount is null or req.approved_amount < req.quote_amount) then
      raise exception 'Boven de limiet van € %: de familie moet eerst goedkeuren', coalesce(hh.approval_limit, 40)
        using errcode = 'P0001';
    end if;

    if p_slot is null and jsonb_array_length(conf.proposed_slots) = 1 then
      chosen := (conf.proposed_slots -> 0 ->> 'start')::timestamptz;
      slot_ok := true;
    else
      chosen := p_slot;
      for el in select value from jsonb_array_elements(conf.proposed_slots) loop
        if (el ->> 'start')::timestamptz = chosen then slot_ok := true; end if;
      end loop;
    end if;
    if not slot_ok or chosen is null then
      raise exception 'Kies een van de voorgestelde momenten om te accepteren';
    end if;

    update public.requests
       set status = 'ingepland',
           scheduled_at = chosen,
           partner_name = conf.partner_name,
           partner_id = conf.partner_id
     where id = req.id;

    update public.partner_confirmations
       set status = 'geaccepteerd',
           accepted_slot = chosen,
           partner_note = clean_note,
           responded_at = now()
     where id = conf.id;

    insert into public.events (organisation_id, household_id, request_id, kind, message, audience)
    values (
      req.organisation_id, req.household_id, req.id, 'partner_bevestiging',
      'Partner ' || conf.partner_name || ' heeft de opdracht geaccepteerd (' || to_char(chosen at time zone 'Europe/Brussels', 'DD/MM HH24:MI') || ').',
      'all'
    );

  elsif p_action = 'weigeren' then
    update public.partner_confirmations
       set status = 'geweigerd',
           partner_note = clean_note,
           responded_at = now()
     where id = conf.id;

    insert into public.events (organisation_id, household_id, request_id, kind, message, audience)
    values (
      req.organisation_id, req.household_id, req.id, 'partner_bevestiging',
      'Partner ' || conf.partner_name || ' heeft de aanvraag vrijwillig geweigerd' || coalesce(': ' || clean_note, '.'),
      'team'
    );

  elsif p_action = 'ander_moment' then
    if p_slot is null then
      raise exception 'Vul een ander voorgesteld moment in';
    end if;

    update public.partner_confirmations
       set status = 'ander_moment',
           alternative_slot = p_slot,
           partner_note = clean_note,
           responded_at = now()
     where id = conf.id;

    insert into public.events (organisation_id, household_id, request_id, kind, message, audience)
    values (
      req.organisation_id, req.household_id, req.id, 'partner_bevestiging',
      'Partner ' || conf.partner_name || ' stelt een ander moment voor: ' || to_char(p_slot at time zone 'Europe/Brussels', 'DD/MM HH24:MI') || coalesce(' (' || clean_note || ')', ''),
      'team'
    );

  else
    raise exception 'Ongeldige actie (kies accepteren, weigeren of ander_moment)';
  end if;

  return public.get_partner_confirmation(tok);
end $$;

revoke execute on function public.create_partner_confirmation(uuid, uuid, jsonb, text, integer) from public, anon;
grant execute on function public.create_partner_confirmation(uuid, uuid, jsonb, text, integer) to authenticated;

revoke execute on function public.get_partner_confirmation(text) from public;
grant execute on function public.get_partner_confirmation(text) to anon, authenticated;

revoke execute on function public.respond_partner_confirmation(text, text, timestamptz, text) from public;
grant execute on function public.respond_partner_confirmation(text, text, timestamptz, text) to anon, authenticated;

-- ---------- realtime (respecteert RLS) ----------
alter publication supabase_realtime add table
  public.partners, public.partner_availability_blocks, public.partner_confirmations;
