-- Thuis Gerust MVP – 2/3: Row Level Security
-- Regel: een familie ziet alleen het eigen huishouden, een coördinator alleen de eigen organisatie,
-- een oudere maakt aanvragen en drukt op de noodknop maar keurt nooit iets goed.

alter table public.organisations    enable row level security;
alter table public.households       enable row level security;
alter table public.profiles         enable row level security;
alter table public.invitations      enable row level security;
alter table public.pairing_codes    enable row level security;
alter table public.pairing_attempts enable row level security;
alter table public.requests         enable row level security;
alter table public.approvals        enable row level security;
alter table public.events           enable row level security;
alter table public.emergency_events enable row level security;
alter table public.monthly_billing  enable row level security;

-- niets voor niet-ingelogde bezoekers
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- organisaties
create policy org_select on public.organisations for select to authenticated
  using (id = public.current_org());
create policy org_update on public.organisations for update to authenticated
  using (public.is_coordinator(id)) with check (public.is_coordinator(id));

-- huishoudens
create policy hh_select on public.households for select to authenticated
  using (public.can_see_household(id));
create policy hh_insert on public.households for insert to authenticated
  with check (public.is_coordinator(organisation_id));
create policy hh_update on public.households for update to authenticated
  using (public.is_coordinator(organisation_id)) with check (public.is_coordinator(organisation_id));
create policy hh_delete on public.households for delete to authenticated
  using (public.is_coordinator(organisation_id));

-- profielen (aanmaken gebeurt alleen via accept_invitations / claim_pairing_code)
create policy prof_select on public.profiles for select to authenticated
  using (id = auth.uid()
         or (household_id is not null and public.is_household_member(household_id))
         or public.is_coordinator(organisation_id));
create policy prof_update on public.profiles for update to authenticated
  using (public.is_coordinator(organisation_id)) with check (public.is_coordinator(organisation_id));
create policy prof_delete on public.profiles for delete to authenticated
  using (public.is_coordinator(organisation_id) and id <> auth.uid());

-- uitnodigingen
create policy inv_select on public.invitations for select to authenticated
  using (public.is_coordinator(organisation_id));
create policy inv_insert on public.invitations for insert to authenticated
  with check (public.is_coordinator(organisation_id) and accepted_at is null);
create policy inv_delete on public.invitations for delete to authenticated
  using (public.is_coordinator(organisation_id));

-- koppelcodes: aanmaken via create_pairing_code(); coördinator kan actieve codes zien en intrekken
create policy pair_select on public.pairing_codes for select to authenticated
  using (public.is_coordinator(organisation_id));
create policy pair_delete on public.pairing_codes for delete to authenticated
  using (public.is_coordinator(organisation_id));
-- pairing_attempts: geen policies = niemand rechtstreeks

-- aanvragen
create policy req_select on public.requests for select to authenticated
  using (public.can_see_household(household_id));
create policy req_insert on public.requests for insert to authenticated
  with check (
    (public.app_role() in ('senior','family') and household_id = public.current_household())
    or public.is_coordinator(public.household_org(household_id))
  );
create policy req_update on public.requests for update to authenticated
  using (public.is_coordinator(organisation_id)) with check (public.is_coordinator(organisation_id));
create policy req_delete on public.requests for delete to authenticated
  using (public.is_coordinator(organisation_id));

-- goedkeuringen: alleen familie van het eigen huishouden, nooit de oudere, nooit wijzigen of wissen
create policy appr_select on public.approvals for select to authenticated
  using (public.can_see_household(household_id));
create policy appr_insert on public.approvals for insert to authenticated
  with check (public.app_role() = 'family'
              and household_id = public.current_household()
              and decided_by = auth.uid());

-- meldingen / activiteit
create policy ev_select on public.events for select to authenticated
  using ((audience = 'all' and household_id is not null and public.is_household_member(household_id))
         or public.is_coordinator(organisation_id));
create policy ev_insert on public.events for insert to authenticated
  with check (public.is_coordinator(organisation_id)
              and (household_id is null or public.household_org(household_id) = organisation_id));

-- noodknop
create policy em_select on public.emergency_events for select to authenticated
  using (public.can_see_household(household_id));
create policy em_insert on public.emergency_events for insert to authenticated
  with check (public.app_role() in ('senior','family') and household_id = public.current_household());
create policy em_update on public.emergency_events for update to authenticated
  using (public.can_see_household(household_id)) with check (public.can_see_household(household_id));

-- maandfacturatie (manueel: bedrag + geplakte Mollie-betaallink)
create policy bill_select on public.monthly_billing for select to authenticated
  using (public.can_see_household(household_id));
create policy bill_write on public.monthly_billing for all to authenticated
  using (public.is_coordinator(organisation_id)) with check (public.is_coordinator(organisation_id));
