-- FICTIEVE VOORBEELDGEGEVENS – alleen om te testen. Geen echte personen.
-- Uitvoeren in de Supabase SQL-editor (draait als beheerder, dus zonder RLS).
-- Maakt een voorbeeldorganisatie, twee voorbeeldhuishoudens en enkele voorbeeldvragen (is_example = true).
-- Accounts maak je NIET hier: nodig jezelf uit als coördinator (zie README, stap 7).

insert into public.organisations (id, name) values
  ('00000000-0000-4000-8000-000000000001', 'Thuis Gerust Antwerpen (voorbeeld)')
on conflict (id) do nothing;

insert into public.households (id, organisation_id, name, senior_name, neighbourhood, monthly_budget, approval_limit) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'Familie Voorbeeld-Peeters (fictief)', 'Maria', 'Borgerhout', 150, 40),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001', 'Familie Voorbeeld-Janssens (fictief)', 'Jozef', 'Deurne', 120, 40)
on conflict (id) do nothing;

insert into public.requests (household_id, organisation_id, category, text, status, quote_amount, partner_name, scheduled_at, is_example) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'IT', '[VOORBEELD] Mijn printer drukt niet meer af.', 'nieuw', null, null, null, true),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'kapper', '[VOORBEELD] Graag de kapper aan huis volgende week.', 'ingepland', 28, 'Kapper Nadia (voorbeeld)', now() + interval '3 days', true),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'klusjes', '[VOORBEELD] De kraan in de keuken lekt.', 'offerte_gevraagd', null, null, null, true),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001', 'vervoer', '[VOORBEELD] Vervoer naar de dokter op dinsdag.', 'klaar', 12, 'Minder Mobielen Centrale (voorbeeld)', now() - interval '2 days', true);
