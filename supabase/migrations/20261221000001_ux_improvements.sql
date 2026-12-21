-- Thuis Gerust MVP – UX-verbeteringen (goedkeuringslimiet door familie, tablet ontkoppelen, annuleren/verzetten, voorkeursmoment)

alter table public.requests
  add column if not exists preferred_note text check (char_length(preferred_note) <= 200),
  add column if not exists cancelled_at timestamptz;

create or replace function public.status_label(s text) returns text
language sql immutable as $$
  select case s when 'nieuw' then 'Nieuw' when 'offerte_gevraagd' then 'Offerte aangevraagd'
    when 'wacht_op_goedkeuring' then 'Wacht op goedkeuring familie' when 'ingepland' then 'Ingepland'
    when 'klaar' then 'Klaar' when 'doorverwezen' then 'Doorverwezen' else s end
$$;

-- Laat ON DELETE SET NULL op created_by toe wanneer een gekoppelde tablet (profiel) ontkoppeld wordt.
create or replace function public.tg_requests_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim numeric;
begin
  if new.household_id <> old.household_id or new.organisation_id <> old.organisation_id
     or (new.created_by is distinct from old.created_by and new.created_by is not null)
     or new.created_at <> old.created_at then
    raise exception 'Huishouden, maker en aanmaakdatum van een aanvraag kunnen niet wijzigen';
  end if;
  new.updated_at := now();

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

-- Laat ON DELETE SET NULL op triggered_by toe wanneer een gekoppelde tablet ontkoppeld wordt.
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
       or (new.triggered_by is distinct from old.triggered_by and new.triggered_by is not null)
       or new.created_at <> old.created_at then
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

-- Voorkom dubbele generieke statusmelding wanneer cancel_request een eigen annuleringsmelding plaatst.
create or replace function public.tg_requests_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare short text := left(coalesce(nullif(new.text, ''), 'Spraakbericht'), 60);
begin
  if tg_op = 'INSERT' then
    insert into public.events (organisation_id, household_id, request_id, kind, message, created_by)
    values (new.organisation_id, new.household_id, new.id, 'aanvraag',
            'Nieuwe vraag (' || public.category_label(new.category) || '): ' || short, auth.uid());
  elsif new.status is distinct from old.status then
    if new.cancelled_at is not null and old.cancelled_at is null then
      return null;
    end if;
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

-- Familie of coördinator past de goedkeuringslimiet aan (standaard €40).
create or replace function public.set_household_approval_limit(p_household uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare h public.households; who text;
begin
  if p_amount is null or p_amount < 0 or p_amount > 10000 then raise exception 'Ongeldig bedrag'; end if;
  if not (public.is_coordinator(public.household_org(p_household))
          or (public.app_role() = 'family' and public.current_household() = p_household)) then
    raise exception 'Geen toegang tot dit huishouden';
  end if;
  update public.households set approval_limit = p_amount where id = p_household returning * into h;
  select full_name into who from public.profiles where id = auth.uid();
  insert into public.events (organisation_id, household_id, kind, message, created_by)
    values (h.organisation_id, h.id, 'limiet',
            coalesce(who, 'Familie') || ' stelde de goedkeuringslimiet in op € ' || to_char(p_amount, 'FM999990.##') || '.',
            auth.uid());
end $$;

-- Familie of coördinator kan een gekoppelde tablet (senior-profiel) van het eigen huishouden ontkoppelen.
create or replace function public.unpair_tablet(p_profile uuid) returns void
language plpgsql security definer set search_path = public as $$
declare target public.profiles; who text;
begin
  select * into target from public.profiles where id = p_profile;
  if target.id is null or target.role <> 'senior' then
    raise exception 'Gekoppelde tablet niet gevonden';
  end if;
  if not (public.is_coordinator(target.organisation_id)
          or (public.app_role() = 'family' and public.current_household() = target.household_id)) then
    raise exception 'Geen toegang om deze tablet te ontkoppelen';
  end if;
  select full_name into who from public.profiles where id = auth.uid();
  delete from public.profiles where id = target.id;
  insert into public.events (organisation_id, household_id, kind, message, created_by)
    values (target.organisation_id, target.household_id, 'tablet',
            'Tablet van ' || target.full_name || ' ontkoppeld door ' || coalesce(who, 'familie') || '.',
            auth.uid());
end $$;

-- Oudere, familie of coördinator annuleert een openstaande of ingeplande vraag.
create or replace function public.cancel_request(p_request uuid, p_reason text default null) returns public.requests
language plpgsql security definer set search_path = public as $$
declare req public.requests; who text; clean_reason text; short text;
begin
  select * into req from public.requests where id = p_request;
  if req.id is null then raise exception 'Onbekende aanvraag'; end if;
  if not (public.is_coordinator(req.organisation_id)
          or (public.app_role() in ('senior', 'family') and public.current_household() = req.household_id)) then
    raise exception 'Geen toegang tot deze aanvraag';
  end if;
  if req.status in ('klaar', 'doorverwezen') then
    raise exception 'Deze vraag is al afgerond of geannuleerd';
  end if;
  select full_name into who from public.profiles where id = auth.uid();
  clean_reason := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
  short := left(coalesce(nullif(req.text, ''), 'Spraakbericht'), 60);
  update public.requests
    set status = 'doorverwezen', scheduled_at = null, cancelled_at = now()
    where id = req.id
    returning * into req;
  insert into public.events (organisation_id, household_id, request_id, kind, message, created_by)
    values (req.organisation_id, req.household_id, req.id, 'geannuleerd',
            coalesce(who, 'Gebruiker') || ' annuleerde: "' || short || '"' || coalesce(' (' || clean_reason || ')', '.'),
            auth.uid());
  return req;
end $$;

-- Familie vraagt om een ingeplande afspraak te verzetten.
create or replace function public.request_reschedule(p_request uuid, p_note text default null) returns public.requests
language plpgsql security definer set search_path = public as $$
declare req public.requests; who text; clean_note text; short text;
begin
  select * into req from public.requests where id = p_request;
  if req.id is null then raise exception 'Onbekende aanvraag'; end if;
  if not (public.is_coordinator(req.organisation_id)
          or (public.app_role() = 'family' and public.current_household() = req.household_id)) then
    raise exception 'Geen toegang tot deze aanvraag';
  end if;
  if req.status <> 'ingepland' then
    raise exception 'Alleen een ingeplande afspraak kan verzet worden';
  end if;
  select full_name into who from public.profiles where id = auth.uid();
  clean_note := nullif(left(btrim(coalesce(p_note, '')), 200), '');
  short := left(coalesce(nullif(req.text, ''), 'Spraakbericht'), 60);
  update public.requests
    set status = 'nieuw', scheduled_at = null,
        preferred_note = coalesce(clean_note, preferred_note)
    where id = req.id
    returning * into req;
  insert into public.events (organisation_id, household_id, request_id, kind, message, created_by)
    values (req.organisation_id, req.household_id, req.id, 'verzetten',
            coalesce(who, 'Familie') || ' vraagt om "' || short || '" te verzetten' || coalesce(': ' || clean_note, '.'),
            auth.uid());
  return req;
end $$;

revoke execute on function public.set_household_approval_limit(uuid, numeric) from public, anon;
revoke execute on function public.unpair_tablet(uuid) from public, anon;
revoke execute on function public.cancel_request(uuid, text) from public, anon;
revoke execute on function public.request_reschedule(uuid, text) from public, anon;
grant execute on function public.set_household_approval_limit(uuid, numeric) to authenticated;
grant execute on function public.unpair_tablet(uuid) to authenticated;
grant execute on function public.cancel_request(uuid, text) to authenticated;
grant execute on function public.request_reschedule(uuid, text) to authenticated;
