// Uitgavenoverzicht en kostenstatus voor het klantenscherm van de oudere.
import { seniorCostStatus, seniorCostLines, seniorSpendOverview, billStatusLabel, monthKey, seniorMeetups, isMeetupRequest, meetupIdOf } from '../../js/rules.js';

let fail = 0;
const ok = (c, n) => { console.log((c ? '  ✓ ' : '  ✗ ') + n); if (!c) fail++; };

const hh = 'hh-1';
const key = '2026-12';
const requests = [
  { id: 'a', household_id: hh, status: 'ingepland', quote_amount: 28, scheduled_at: '2026-12-25T10:30:00', created_at: '2026-12-18T10:00:00', approved_amount: null },
  { id: 'b', household_id: hh, status: 'klaar', quote_amount: 12, scheduled_at: '2026-12-20T11:00:00', created_at: '2026-12-16T09:00:00' },
  { id: 'c', household_id: hh, status: 'wacht_op_goedkeuring', quote_amount: 65, created_at: '2026-12-21T14:00:00' },
  { id: 'd', household_id: hh, status: 'ingepland', quote_amount: 50, scheduled_at: '2026-12-28T09:00:00', created_at: '2026-12-19T09:00:00', approved_amount: 50 },
  { id: 'e', household_id: 'hh-2', status: 'klaar', quote_amount: 99, scheduled_at: '2026-12-20T11:00:00', created_at: '2026-12-16T09:00:00' },
  { id: 'f', household_id: hh, status: 'klaar', quote_amount: 10, scheduled_at: '2026-11-02T11:00:00', created_at: '2026-11-01T09:00:00', cancelled_at: '2026-11-03T09:00:00' }
];
const billing = [{ household_id: hh, month: '2026-12-01', total_amount: 90, status: 'open' }];

ok(seniorCostStatus(requests[0]) === 'Ingepland', 'ingepland zonder goedkeuring heet Ingepland');
ok(seniorCostStatus(requests[2]) === 'Wacht op goedkeuring', 'wachtende offerte heet Wacht op goedkeuring');
ok(seniorCostStatus(requests[1]) === 'Afgerond', 'afgewerkte dienst heet Afgerond');
ok(seniorCostStatus(requests[3]) === 'Goedgekeurd', 'ingeplande dienst boven de limiet met goedkeuring heet Goedgekeurd');
ok(billStatusLabel('open') === 'Nog niet betaald' && billStatusLabel('betaald') === 'Betaald', 'factuurstatus in gewone taal');

const lines = seniorCostLines(requests, hh);
ok(lines.length === 4 && lines.every((r) => r.household_id === hh && !r.cancelled_at), 'kostenlijst toont alleen eigen, niet-geannuleerde diensten met een prijs');

const ov = seniorSpendOverview(requests, billing, hh, key);
ok(ov.month.total === 90, 'deze maand telt ingepland en afgerond: 28 + 12 + 50');
ok(ov.total === 90, 'totaal telt dezelfde diensten over alle maanden, zonder geannuleerde');
ok(ov.expected === 65, 'nog verwacht is de prijs die op goedkeuring wacht');
ok(ov.openAmount === 90 && ov.bill.status === 'open', 'openstaande factuur komt uit monthly_billing');
ok(monthKey('2026-12-22') === '2026-12', 'maandsleutel blijft YYYY-MM');

const meets = seniorMeetups(new Date('2026-12-22T09:00:00'));
ok(meets.length >= 3 && meets.every((a) => a.example && /Antwerpen/.test(a.place) && a.what && a.when && a.price), 'voorbeeldactiviteiten zijn gelabeld en liggen in Antwerpen');
ok(meets.some((a) => a.transport) && meets.some((a) => a.title === 'Koffiemoment'), 'activiteiten vermelden of vervoer kan');
ok(isMeetupRequest({ preferred_note: 'bijeenkomst:koffie-borgerhout' }) && meetupIdOf({ preferred_note: 'bijeenkomst:koffie-borgerhout' }) === 'koffie-borgerhout', 'inschrijving is herkenbaar aan de bestaande voorkeursnotitie');
ok(!isMeetupRequest({ text: 'De kraan lekt', preferred_note: null }), 'een gewone vraag is geen bijeenkomst-inschrijving');

console.log(fail ? fail + ' mislukt' : 'alles geslaagd');
process.exit(fail ? 1 : 0);
