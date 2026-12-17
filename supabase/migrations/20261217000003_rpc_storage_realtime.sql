-- Thuis Gerust MVP – 3/3: RPC-functies, opslag voor spraakberichten en realtime

-- Na inloggen met e-mail: open uitnodiging omzetten in een profiel.
create or replace function public.accept_invitations() returns public.profiles
language plpgsql security definer set search_path = public as $$
declare p public.profiles; inv public.invitations; em text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null then raise exception 'Niet ingelogd'; end if;
  select * into p from public.profiles where id = auth.uid();
  if p.id is not null then return p; end if;
  if em = '' or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then return null; end if;
  select * into inv from public.invitations
    where lower(email) = em and accepted_at is null order by created_at desc limit 1;
  if inv.id is null then return null; end if;
  insert into public.profiles (id, organisation_id, household_id, role, full_name, email)
    values (auth.uid(), inv.organisation_id, inv.household_id, inv.role, inv.full_name, em)
    returning * into p;
  update public.invitations set accepted_at = now(), accepted_by = auth.uid() where id = inv.id;
  return p;
end $$;

-- Koppelcode voor de tablet van de oudere (coördinator of familie van dat huishouden).
create or replace function public.create_pairing_code(p_household uuid) returns text
language plpgsql security definer set search_path = public as $$
declare alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text; b bytea; i int;
begin
  if not (public.is_coordinator(public.household_org(p_household))
          or (public.app_role() = 'family' and public.current_household() = p_household)) then
    raise exception 'Geen toegang tot dit huishouden';
  end if;
  loop
    b := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
    c := '';
    for i in 0..7 loop
      c := c || substr(alphabet, 1 + (get_byte(b, i) % length(alphabet)), 1);
    end loop;
    exit when not exists (select 1 from public.pairing_codes where code = c);
  end loop;
  insert into public.pairing_codes (code, household_id, organisation_id, created_by)
    values (c, p_household, public.household_org(p_household), auth.uid());
  return c;
end $$;

-- Tablet: anoniem ingelogd toestel claimt de code en wordt het "oudere"-account van het huishouden.
-- Geeft null terug bij een ongeldige of verlopen code.
create or replace function public.claim_pairing_code(p_code text) returns public.profiles
language plpgsql security definer set search_path = public as $$
declare p public.profiles; pc public.pairing_codes; norm text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if auth.uid() is null then raise exception 'Niet ingelogd'; end if;
  if exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'Dit toestel is al gekoppeld';
  end if;
  if (select count(*) from public.pairing_attempts
      where user_id = auth.uid() and attempted_at > now() - interval '1 hour') >= 10 then
    raise exception 'Te veel pogingen. Probeer over een uur opnieuw.';
  end if;
  insert into public.pairing_attempts (user_id) values (auth.uid());
  select * into pc from public.pairing_codes
    where code = norm and used_at is null and expires_at > now() for update;
  if pc.code is null then
    return null; -- geen exception: anders wordt de poging teruggedraaid en werkt de limiet niet
  end if;
  insert into public.profiles (id, organisation_id, household_id, role, full_name)
    select auth.uid(), h.organisation_id, h.id, 'senior', h.senior_name from public.households h where h.id = pc.household_id
    returning * into p;
  update public.pairing_codes set used_at = now(), used_by = auth.uid() where code = pc.code;
  insert into public.events (organisation_id, household_id, kind, message, created_by)
    values (pc.organisation_id, pc.household_id, 'tablet', 'Tablet gekoppeld voor ' || p.full_name || '.', auth.uid());
  return p;
end $$;

-- Familie of coördinator past het maandbudget aan (familie mag verder niets aan het huishouden wijzigen).
create or replace function public.set_household_budget(p_household uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_amount is null or p_amount < 0 or p_amount > 100000 then raise exception 'Ongeldig bedrag'; end if;
  if not (public.is_coordinator(public.household_org(p_household))
          or (public.app_role() = 'family' and public.current_household() = p_household)) then
    raise exception 'Geen toegang tot dit huishouden';
  end if;
  update public.households set monthly_budget = p_amount where id = p_household;
end $$;

revoke execute on function public.accept_invitations() from public, anon;
revoke execute on function public.create_pairing_code(uuid) from public, anon;
revoke execute on function public.claim_pairing_code(text) from public, anon;
revoke execute on function public.set_household_budget(uuid, numeric) from public, anon;
grant execute on function public.accept_invitations() to authenticated;
grant execute on function public.create_pairing_code(uuid) to authenticated;
grant execute on function public.claim_pairing_code(text) to authenticated;
grant execute on function public.set_household_budget(uuid, numeric) to authenticated;

-- ---------- opslag: privé bucket voor spraakberichten, pad = <household_id>/<bestand> ----------
create or replace function public.voice_path_household(p_name text) returns uuid
language plpgsql immutable as $$
declare first text := split_part(p_name, '/', 1);
begin
  if first ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return first::uuid; end if;
  return null;
end $$;

insert into storage.buckets (id, name, public) values ('voice', 'voice', false)
  on conflict (id) do nothing;

create policy voice_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'voice'
              and public.app_role() in ('senior','family')
              and public.voice_path_household(name) = public.current_household());
create policy voice_select on storage.objects for select to authenticated
  using (bucket_id = 'voice'
         and public.voice_path_household(name) is not null
         and public.can_see_household(public.voice_path_household(name)));
create policy voice_delete on storage.objects for delete to authenticated
  using (bucket_id = 'voice'
         and public.is_coordinator(public.household_org(public.voice_path_household(name))));

-- ---------- realtime (respecteert RLS) ----------
alter publication supabase_realtime add table
  public.requests, public.approvals, public.events, public.emergency_events, public.monthly_billing, public.households;
