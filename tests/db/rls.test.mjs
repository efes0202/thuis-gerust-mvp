// Lokale test van de migraties + Row Level Security met PGlite (Postgres in WebAssembly).
// Draaien: npm run test:db
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const db = new PGlite();
let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };

await db.exec(readFileSync(path.join(here, 'supabase-stubs.sql'), 'utf8'));
const migDir = path.join(root, 'supabase/migrations');
for (const f of readdirSync(migDir).sort()) await db.exec(readFileSync(path.join(migDir, f), 'utf8'));
await db.exec(readFileSync(path.join(root, 'supabase/seed.sql'), 'utf8'));
console.log('Migraties + seed geladen');

const ORG1 = '00000000-0000-4000-8000-000000000001';
const HA = '00000000-0000-4000-8000-0000000000a1';
const HB = '00000000-0000-4000-8000-0000000000a2';
const ORG2 = '00000000-0000-4000-8000-000000000002';
const HC = '00000000-0000-4000-8000-0000000000c1';
const U = {
  coord: '10000000-0000-4000-8000-000000000001', famA: '10000000-0000-4000-8000-000000000002',
  famB: '10000000-0000-4000-8000-000000000003', seniorA: '10000000-0000-4000-8000-000000000004',
  coord2: '10000000-0000-4000-8000-000000000005', newFam: '10000000-0000-4000-8000-000000000006',
  stranger: '10000000-0000-4000-8000-000000000007', tablet: '10000000-0000-4000-8000-000000000008',
  tablet2: '10000000-0000-4000-8000-000000000009', famC: '10000000-0000-4000-8000-00000000000a',
};
const EMAIL = { coord: 'coord@voorbeeld.test', famA: 'an@voorbeeld.test', famB: 'bert@voorbeeld.test', coord2: 'c2@voorbeeld.test', newFam: 'nieuw@voorbeeld.test', stranger: 'vreemd@voorbeeld.test', famC: 'carl@voorbeeld.test' };

// beheerder: gebruikers + profielen (in productie via uitnodiging/koppelcode)
const SETUP = [
 "insert into organisations (id, name) values ('{ORG2}', 'Andere organisatie (voorbeeld)');",
 "insert into households (id, organisation_id, name, senior_name) values ('{HC}', '{ORG2}', 'Familie C (fictief)', 'Clara');",
 "insert into auth.users (id, email, is_anonymous) values ('{coord}','{e_coord}',false),('{famA}','{e_famA}',false),('{famB}','{e_famB}',false),('{seniorA}',null,true),('{coord2}','{e_coord2}',false),('{newFam}','{e_newFam}',false),('{stranger}','{e_stranger}',false),('{tablet}',null,true),('{tablet2}',null,true),('{famC}','{e_famC}',false);",
 "insert into profiles (id, organisation_id, household_id, role, full_name, email) values ('{coord}','{ORG1}',null,'coordinator','Coördinator (fictief)','{e_coord}'),('{famA}','{ORG1}','{HA}','family','An (fictief)','{e_famA}'),('{famB}','{ORG1}','{HB}','family','Bert (fictief)','{e_famB}'),('{seniorA}','{ORG1}','{HA}','senior','Maria',null),('{coord2}','{ORG2}',null,'coordinator','Coördinator 2 (fictief)','{e_coord2}'),('{famC}','{ORG2}','{HC}','family','Carl (fictief)','{e_famC}');"
].join('\n');
const TOK = { ORG1, ORG2, HA, HB, HC };
for (const k in U) TOK[k] = U[k];
for (const k in EMAIL) TOK['e_' + k] = EMAIL[k];
await db.exec(SETUP.replace(/\{(\w+)\}/g, (m, k) => TOK[k]));

async function as(who, fn) {
  const claims = who === 'anon' ? { role: 'anon' } : { sub: U[who], email: EMAIL[who] ?? null, role: 'authenticated', is_anonymous: !EMAIL[who] };
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
  await db.exec(who === 'anon' ? 'set role anon' : 'set role authenticated');
  try { return await fn(); } finally { await db.exec('reset role'); await db.query("select set_config('request.jwt.claims', '', false)"); }
}
const q = async (sql, params) => (await db.query(sql, params)).rows;
async function fails(fn) { try { await fn(); return null; } catch (e) { return e.message || String(e); } }
const APPR = "insert into approvals (request_id, decision, decided_by, household_id, amount) values ($1,$2,$3,$4,$5) returning *";

console.log('\nZichtbaarheid');
const famAReq = await as('famA', () => q('select household_id from requests'));
ok(famAReq.length > 0 && famAReq.every(r => r.household_id === HA), 'familie A ziet alleen aanvragen van huishouden A');
const famBReq = await as('famB', () => q('select household_id from requests'));
ok(famBReq.every(r => r.household_id === HB), 'familie B ziet geen aanvragen van huishouden A');
const famAhh = await as('famA', () => q('select id from households'));
ok(famAhh.length === 1 && famAhh[0].id === HA, 'familie A ziet alleen het eigen huishouden');
const coordHh = await as('coord', () => q('select id from households order by id'));
ok(coordHh.length === 2 && !coordHh.some(h => h.id === HC), 'coördinator ziet alle huishoudens van de eigen organisatie, niet van een andere');
const coord2Req = await as('coord2', () => q('select id from requests'));
ok(coord2Req.length === 0, 'coördinator van organisatie 2 ziet geen aanvragen van organisatie 1');
const anonErr = await as('anon', () => fails(() => q('select * from requests')));
ok(!!anonErr, 'niet-ingelogde bezoeker (anon) heeft geen toegang (' + (anonErr || '').slice(0, 40) + ')');
const famAProfiles = await as('famA', () => q('select id from profiles'));
ok(famAProfiles.length === 2 && famAProfiles.every(p => [U.famA, U.seniorA].includes(p.id)), 'familie A ziet alleen profielen van het eigen huishouden');
const strangerSees = await as('stranger', () => q('select (select count(*) from requests) r, (select count(*) from households) h, (select count(*) from profiles) p'));
ok(Number(strangerSees[0].r) === 0 && Number(strangerSees[0].h) === 0 && Number(strangerSees[0].p) === 0, 'ingelogd account zonder uitnodiging ziet niets');

console.log('\nOudere (tablet)');
const sr = await as('seniorA', () => q("insert into requests (household_id, category, text, status, quote_amount, partner_name) values ($1,'IT','Mijn tablet doet raar','ingepland',5,'X') returning *", [HA]));
ok(sr[0].status === 'nieuw' && sr[0].quote_amount === null && sr[0].partner_name === null && sr[0].created_by === U.seniorA, 'oudere maakt vraag; status wordt altijd "nieuw", geen bedrag/partner');
const srOther = await as('seniorA', () => fails(() => q("insert into requests (household_id, text) values ($1,'x')", [HB])));
ok(!!srOther, 'oudere kan geen vraag maken voor een ander huishouden');
const srUpd = await as('seniorA', () => q("update requests set status='klaar' where id=$1 returning id", [sr[0].id]));
ok(srUpd.length === 0, 'oudere kan een vraag niet wijzigen (0 rijen)');
const voiceReq = await as('seniorA', () => q("insert into requests (household_id, audio_path) values ($1, $2) returning id, text", [HA, HA + '/test.webm']));
ok(voiceReq.length === 1, 'oudere kan een spraakbericht-vraag maken (alleen audio)');

console.log('\nOfferte, goedkeuring en de regel "pas inplannen na goedkeuring"');
await as('coord', () => q("update requests set quote_amount = 65, partner_name='Klusjesman (fictief)', status='offerte_gevraagd' where id=$1", [sr[0].id]));
const noQuote = await as('coord', () => fails(() => q("update requests set status='wacht_op_goedkeuring' where id=$1", [voiceReq[0].id])));
ok(!!noQuote, 'goedkeuring vragen zonder bedrag wordt geweigerd');
const blocked = await as('coord', () => fails(() => q("update requests set status='ingepland' where id=$1", [sr[0].id])));
ok(!!blocked && /goedkeuren/.test(blocked), 'coördinator kan €65 (> €40) niet inplannen zonder goedkeuring: "' + (blocked || '').slice(0, 70) + '"');
await as('coord', () => q("update requests set status='wacht_op_goedkeuring' where id=$1", [sr[0].id]));
const evNeed = await as('famA', () => q("select kind from events where request_id=$1 and kind='goedkeuring_nodig'", [sr[0].id]));
ok(evNeed.length === 1, 'familie krijgt melding "goedkeuring nodig"');
const seniorAppr = await as('seniorA', () => fails(() => q(APPR, [sr[0].id, 'goedgekeurd', U.seniorA, HA, 65])));
ok(!!seniorAppr, 'oudere kan NIETS goedkeuren');
const famBAppr = await as('famB', () => fails(() => q(APPR, [sr[0].id, 'goedgekeurd', U.famB, HB, 65])));
ok(!!famBAppr, 'familie B kan een vraag van huishouden A niet goedkeuren');
const coordAppr = await as('coord', () => fails(() => q(APPR, [sr[0].id, 'goedgekeurd', U.coord, HA, 65])));
ok(!!coordAppr, 'coördinator kan niet in de plaats van de familie goedkeuren');
const famUpd = await as('famA', () => q("update requests set status='ingepland' where id=$1 returning id", [sr[0].id]));
ok(famUpd.length === 0, 'familie kan de status niet rechtstreeks wijzigen');
const appr = await as('famA', () => q(APPR, [sr[0].id, 'goedgekeurd', U.famA, HA, 1]));
ok(Number(appr[0].amount) === 65, 'familie A keurt goed met één tik; bedrag komt uit de offerte (niet uit de client)');
ok(!!appr[0].created_at && appr[0].decided_by === U.famA, 'goedkeuring bewaart tijdstip en wie');
const apprUpd = await as('famA', () => q("update approvals set decision='geweigerd' returning id"));
ok(apprUpd.length === 0, 'goedkeuring kan achteraf niet gewijzigd worden');
const inpl = await as('coord', () => q("update requests set status='ingepland', scheduled_at = now() + interval '1 day' where id=$1 returning status", [sr[0].id]));
ok(inpl[0] && inpl[0].status === 'ingepland', 'na goedkeuring kan de coördinator inplannen');
await as('coord', () => q("update requests set status='offerte_gevraagd' where id=$1", [sr[0].id]));
const raised = await as('coord', () => q("update requests set quote_amount = 90 where id=$1 returning approved_amount", [sr[0].id]));
ok(raised[0].approved_amount === null, 'als het bedrag stijgt na goedkeuring, vervalt de goedkeuring');
const blocked2 = await as('coord', () => fails(() => q("update requests set status='ingepland' where id=$1", [sr[0].id])));
ok(!!blocked2, 'en dan kan er opnieuw niet ingepland worden zonder nieuwe goedkeuring');
const small = await as('coord', () => q("update requests set quote_amount = 25, status='ingepland' where id=$1 returning status", [voiceReq[0].id]));
ok(small[0] && small[0].status === 'ingepland', 'onder de limiet (€25 ≤ €40) mag meteen ingepland worden');
const otherOrg = await as('coord2', () => q("update requests set status='klaar' where household_id=$1 returning id", [HA]));
ok(otherOrg.length === 0, 'coördinator van een andere organisatie kan niets wijzigen');
const r3 = await as('coord', () => q("insert into requests (household_id, text, quote_amount, status) values ($1,'Nieuwe kast ophangen',80,'wacht_op_goedkeuring') returning id", [HA]));
await as('famA', () => q(APPR, [r3[0].id, 'geweigerd', U.famA, HA, 0]));
const afterRefuse = await as('coord', () => q("select status from requests where id=$1", [r3[0].id]));
ok(afterRefuse[0].status === 'offerte_gevraagd', 'bij weigeren gaat de kaart terug naar "offerte gevraagd"');

console.log('\nNoodknop');
const em = await as('seniorA', () => q("insert into emergency_events (household_id) values ($1) returning *", [HA]));
ok(em[0].status === 'actief' && em[0].triggered_by === U.seniorA, 'oudere kan op de noodknop drukken');
const famAem = await as('famA', () => q("select message from events where kind='noodknop'"));
ok(famAem.length === 1 && /112/.test(famAem[0].message) && /geen erkend personenalarm/.test(famAem[0].message), 'familie A krijgt in-app melding met "112" en "geen erkend personenalarm"');
const coordEm = await as('coord', () => q("select id from emergency_events where household_id=$1", [HA]));
ok(coordEm.length === 1, 'coördinator ziet de noodmelding');
const famBem = await as('famB', () => q("select id from emergency_events"));
const famBev = await as('famB', () => q("select id from events where kind='noodknop'"));
ok(famBem.length === 0 && famBev.length === 0, 'familie B ziet de noodmelding van A niet');
const seniorResolve = await as('seniorA', () => fails(() => q("update emergency_events set status='afgehandeld' where id=$1", [em[0].id])));
ok(!!seniorResolve, 'oudere kan alleen "vals alarm" melden, niet afhandelen');
const famResolve = await as('famA', () => q("update emergency_events set status='afgehandeld' where id=$1 returning resolved_by", [em[0].id]));
ok(famResolve[0] && famResolve[0].resolved_by === U.famA, 'familie kan de melding als afgehandeld markeren');

console.log('\nUitnodigingen en koppelcode voor de tablet');
await as('coord', () => q("insert into invitations (household_id, email, role, full_name, organisation_id) values ($1,$2,'family','Nieuw familielid (fictief)',$3)", [HA, EMAIL.newFam, ORG2]));
const inv = await db.query('select organisation_id from invitations where email=$1', [EMAIL.newFam]);
ok(inv.rows[0].organisation_id === ORG1, 'organisatie van een uitnodiging volgt altijd het huishouden (geen andere org injecteren)');
const famInv = await as('famA', () => fails(() => q("insert into invitations (household_id, email, role, full_name) values ($1,'x@y.be','coordinator','X')", [HA])));
ok(!!famInv, 'familie kan zichzelf of anderen niet als coördinator uitnodigen');
const acc = await as('newFam', () => q('select * from accept_invitations()'));
ok(acc[0] && acc[0].role === 'family' && acc[0].household_id === HA, 'uitgenodigd familielid krijgt na inloggen een profiel in het juiste huishouden');
const accStr = await as('stranger', () => q('select (accept_invitations()).id'));
ok(accStr[0].id === null, 'niet-uitgenodigd e-mailadres krijgt geen profiel');
const code = (await as('coord', () => q('select create_pairing_code($1) c', [HA])))[0].c;
ok(/^[A-Z2-9]{8}$/.test(code), 'coördinator maakt koppelcode (' + code + ')');
const codeB = await as('famB', () => fails(() => q('select create_pairing_code($1)', [HA])));
ok(!!codeB, 'familie B kan geen koppelcode maken voor huishouden A');
const tab = await as('tablet', () => q('select * from claim_pairing_code($1)', [code.slice(0, 4) + '-' + code.slice(4).toLowerCase()]));
ok(tab[0] && tab[0].role === 'senior' && tab[0].household_id === HA && tab[0].full_name === 'Maria', 'tablet (anoniem account) koppelt met de code en wordt "oudere" van huishouden A');
const reuse = await as('tablet2', () => q('select (claim_pairing_code($1)).id', [code]));
ok(reuse[0].id === null, 'een gebruikte code werkt geen tweede keer');
const code2 = (await as('famA', () => q('select create_pairing_code($1) c', [HA])))[0].c;
await db.query("update pairing_codes set expires_at = now() - interval '1 minute' where code = $1", [code2]);
const expired = await as('tablet2', () => q('select (claim_pairing_code($1)).id', [code2]));
ok(expired[0].id === null, 'een verlopen code werkt niet (familie kan ook codes maken)');
let lastErr = '';
for (let i = 0; i < 11; i++) lastErr = (await as('tablet2', () => fails(() => q("select (claim_pairing_code('ZZZZZZZZ')).id")))) || '';
ok(/Te veel pogingen/.test(lastErr), 'na 10 foute pogingen per uur wordt het toestel geblokkeerd');
const tabAppr = await as('tablet', () => fails(() => q(APPR, [r3[0].id, 'goedgekeurd', U.tablet, HA, 0])));
ok(!!tabAppr, 'ook de gekoppelde tablet kan niets goedkeuren');
const delTab = await as('coord', () => q('delete from profiles where id=$1 returning id', [U.tablet]));
ok(delTab.length === 1, 'coördinator kan een tablet ontkoppelen (profiel wissen)');
const famDel = await as('famA', () => q('delete from profiles where id=$1 returning id', [U.seniorA]));
ok(famDel.length === 0, 'familie kan geen profielen wissen');

console.log('\nBudget en facturatie');
await as('famA', () => q('select set_household_budget($1, 200)', [HA]));
const bud = await db.query('select monthly_budget from households where id=$1', [HA]);
ok(Number(bud.rows[0].monthly_budget) === 200, 'familie past het maandbudget aan');
const famLimit = await as('famA', () => q('update households set approval_limit = 1000 where id=$1 returning id', [HA]));
ok(famLimit.length === 0, 'familie kan de goedkeuringslimiet niet zelf ophogen');
const famBbud = await as('famB', () => fails(() => q('select set_household_budget($1, 1)', [HA])));
ok(!!famBbud, 'familie B kan het budget van A niet wijzigen');
await as('coord', () => q("insert into monthly_billing (household_id, month, total_amount, payment_link) values ($1, date_trunc('month', now())::date, 93, 'https://payment-links.mollie.com/voorbeeld')", [HA]));
const famBill = await as('famA', () => q('select payment_link from monthly_billing'));
ok(famBill.length === 1, 'familie A ziet de eigen maandfactuur met betaallink');
const famBBill = await as('famB', () => q('select id from monthly_billing'));
ok(famBBill.length === 0, 'familie B ziet de factuur van A niet');
const seniorBill = await as('seniorA', () => q('select total_amount, status from monthly_billing'));
ok(seniorBill.length === 1 && Number(seniorBill[0].total_amount) === 93, 'oudere ziet de maandfactuur van het eigen huishouden');
const seniorBillW = await as('seniorA', () => q("update monthly_billing set status='betaald' where household_id=$1 returning id", [HA]));
const billStill = await as('coord', () => q('select status from monthly_billing where household_id=$1', [HA]));
ok(seniorBillW.length === 0 && billStill[0].status !== 'betaald', 'oudere kan een factuur niet wijzigen');
const famBillW = await as('famA', () => fails(() => q("insert into monthly_billing (household_id, month, total_amount) values ($1, '2026-01-01', 1)", [HA])));
ok(!!famBillW, 'familie kan geen facturen aanmaken');
const badLink = await as('coord', () => fails(() => q("insert into monthly_billing (household_id, month, payment_link) values ($1, '2026-02-01', 'javascript:alert(1)')", [HA])));
ok(!!badLink, 'betaallink moet met https:// beginnen');

console.log('\nOpslag spraakberichten');
const up = await as('seniorA', () => fails(() => q("insert into storage.objects (bucket_id, name) values ('voice', $1)", [HA + '/a.webm'])));
ok(up === null, 'oudere kan audio opladen in de eigen map');
const upOther = await as('seniorA', () => fails(() => q("insert into storage.objects (bucket_id, name) values ('voice', $1)", [HB + '/b.webm'])));
ok(!!upOther, 'oudere kan geen audio opladen in de map van een ander huishouden');
const famBaudio = await as('famB', () => q('select name from storage.objects'));
ok(famBaudio.length === 0, 'familie B kan de audio van A niet lezen');
const coordAudio = await as('coord', () => q('select name from storage.objects'));
ok(coordAudio.length === 1, 'coördinator kan de audio beluisteren');
const coordUp = await as('coord', () => fails(() => q("insert into storage.objects (bucket_id, name) values ('voice', $1)", [HA + '/c.webm'])));
ok(!!coordUp, 'coördinator laadt geen audio op namens de oudere');

console.log('\nMeldingen');
await as('coord', () => q("insert into events (organisation_id, household_id, kind, message, audience) values ($1,$2,'notitie','Interne notitie (team)','team')", [ORG1, HA]));
const famTeam = await as('famA', () => q("select id from events where audience='team'"));
ok(famTeam.length === 0, 'interne teamnotities zijn onzichtbaar voor de familie');
const famEv = await as('famA', () => fails(() => q("insert into events (organisation_id, household_id, kind, message) values ($1,$2,'x','vals')", [ORG1, HA])));
ok(!!famEv, 'familie kan geen valse meldingen aanmaken');
const pub = await db.query("select tablename from pg_publication_tables where pubname='supabase_realtime' order by 1");
ok(pub.rows.length === 9, 'realtime staat aan voor: ' + pub.rows.map(r => r.tablename).join(', '));

console.log('\nZelfstandige partners & 1-klik-bevestigingslinks');
const [partner] = await as('coord', () => q("insert into partners (organisation_id, name, category, contact_note) values ($1, 'Kapper Nadia (test)', 'kapper', 'WhatsApp') returning id", [ORG1]));
ok(!!partner?.id, 'coördinator kan een zelfstandige partner toevoegen');
const [blk] = await as('coord', () => q("insert into partner_availability_blocks (partner_id, organisation_id, day_of_week, start_time, end_time, neighbourhood) values ($1, $2, 2, '09:00', '12:00', 'Borgerhout') returning id, organisation_id", [partner.id, ORG2]));
ok(blk.organisation_id === ORG1, 'beschikbaarheidsblok erft altijd de organisatie van de partner (geen andere org injecteren)');
const pCoord2 = await as('coord2', () => q('select id from partners'));
ok(pCoord2.length === 0, 'coördinator van andere organisatie ziet partners niet');
const pFam = await as('famA', () => q('select id from partners'));
ok(pFam.length === 0, 'familie ziet de partnerlijst niet rechtstreeks');
const pAnon = await as('anon', () => fails(() => q('select id from partner_confirmations')));
ok(!!pAnon, 'anoniem heeft geen rechtstreekse tabeltoegang tot partner_confirmations');

// Over-limiet zonder goedkeuring: mag geen bevestigingslink aanmaken
const [overReq] = await as('coord', () => q("insert into requests (household_id, category, text, status, quote_amount) values ($1, 'klusjes', 'Grote klus', 'offerte_gevraagd', 95) returning id", [HA]));
const overErr = await as('coord', () => fails(() => q("select * from create_partner_confirmation($1, $2, $3::jsonb, 'Grote klus', 60)", [overReq.id, partner.id, JSON.stringify([{ start: '2026-12-23T09:00:00Z' }])])));
ok(!!overErr && /goedkeuren/.test(overErr), 'bevestigingslink aanmaken boven limiet zonder goedkeuring wordt geblokkeerd');

// Onder limiet: wel bevestigingslink aanmaken + publieke token-isolatie
const [okReq] = await as('coord', () => q("insert into requests (household_id, category, text, status, quote_amount) values ($1, 'kapper', 'Haren knippen thuis', 'offerte_gevraagd', 28) returning id", [HA]));
const slot1 = '2026-12-23T09:00:00.000Z';
const slot2 = '2026-12-24T10:00:00.000Z';
const [conf1] = await as('coord', () => q("select * from create_partner_confirmation($1, $2, $3::jsonb, 'Haren knippen aan huis', 60)", [okReq.id, partner.id, JSON.stringify([{ start: slot1 }, { start: slot2 }])]));
ok(!!conf1?.token && conf1.token.length >= 24, 'coördinator maakt een onvoorspelbare bevestigingslink aan');

const [pubBad] = await as('anon', () => q("select get_partner_confirmation('ongeldig-token-1234567890123456') as d"));
ok(pubBad.d === null, 'onbekend token geeft niets terug');
const [pubOk] = await as('anon', () => q("select get_partner_confirmation($1) as d", [conf1.token]));
ok(pubOk.d && pubOk.d.neighbourhood === 'Borgerhout' && pubOk.d.job_summary === 'Haren knippen aan huis', 'publieke link toont die ene opdracht met alleen de wijk');
ok(!('household_id' in pubOk.d) && !('senior_name' in pubOk.d) && !JSON.stringify(pubOk.d).includes('Maria') && !JSON.stringify(pubOk.d).includes('Peeters'), 'publieke link lekt geen klantnaam, huishouden of adres');

// Partner weigert (vrijwillig, zonder sanctie) -> opdracht blijft niet ingepland
const [refRes] = await as('anon', () => q("select respond_partner_confirmation($1, 'weigeren', null, 'Deze week volzet') as d", [conf1.token]));
ok(refRes.d.status === 'geweigerd', 'partner kan vrijwillig weigeren zonder inloggen');
const reqAfterRef = await db.query('select status from requests where id=$1', [okReq.id]);
ok(reqAfterRef.rows[0].status === 'offerte_gevraagd', 'na weigering blijft de aanvraag niet ingepland');
const reuseErr = await as('anon', () => fails(() => q("select respond_partner_confirmation($1, 'accepteren', $2::timestamptz, null)", [conf1.token, slot1])));
ok(!!reuseErr, 'een al beantwoorde bevestigingslink kan niet opnieuw gebruikt worden');

// Partner stelt ander moment voor -> opdracht blijft niet ingepland
const [conf2] = await as('coord', () => q("select * from create_partner_confirmation($1, $2, $3::jsonb, 'Haren knippen aan huis', 60)", [okReq.id, partner.id, JSON.stringify([{ start: slot1 }])]));
const altSlot = '2026-12-26T14:00:00.000Z';
const [altRes] = await as('anon', () => q("select respond_partner_confirmation($1, 'ander_moment', $2::timestamptz, 'Past beter vrijdagnamiddag') as d", [conf2.token, altSlot]));
ok(altRes.d.status === 'ander_moment' && !!altRes.d.alternative_slot, 'partner kan een ander moment voorstellen');
const reqAfterAlt = await db.query('select status from requests where id=$1', [okReq.id]);
ok(reqAfterAlt.rows[0].status === 'offerte_gevraagd', 'na voorstel ander moment blijft de aanvraag wachten op coördinator');

// Partner accepteert voorgesteld moment -> opdracht springt naar ingepland
const [conf3] = await as('coord', () => q("select * from create_partner_confirmation($1, $2, $3::jsonb, 'Haren knippen aan huis', 60)", [okReq.id, partner.id, JSON.stringify([{ start: slot1 }, { start: slot2 }])]));
const badSlotErr = await as('anon', () => fails(() => q("select respond_partner_confirmation($1, 'accepteren', '2026-12-30T10:00:00Z'::timestamptz, null)", [conf3.token])));
ok(!!badSlotErr, 'partner kan geen niet-voorgesteld moment accepteren');
const [accRes] = await as('anon', () => q("select respond_partner_confirmation($1, 'accepteren', $2::timestamptz, null) as d", [conf3.token, slot2]));
ok(accRes.d.status === 'geaccepteerd' && new Date(accRes.d.accepted_slot).toISOString() === slot2, 'partner accepteert een voorgesteld moment');
const reqAfterAcc = await db.query('select status, partner_name, scheduled_at from requests where id=$1', [okReq.id]);
ok(reqAfterAcc.rows[0].status === 'ingepland' && reqAfterAcc.rows[0].partner_name === 'Kapper Nadia (test)', 'na acceptatie staat de opdracht automatisch op Ingepland met partner en tijdstip');

console.log('\nUX-verbeteringen (limiet, ontkoppelen, annuleren, verzetten, teambericht)');
await as('famA', () => q('select set_household_approval_limit($1, 75)', [HA]));
const limAfter = await db.query('select approval_limit from households where id=$1', [HA]);
ok(Number(limAfter.rows[0].approval_limit) === 75, 'familie A kan eigen goedkeuringslimiet aanpassen via RPC');
ok(!!(await as('famB', () => fails(() => q('select set_household_approval_limit($1, 200)', [HA])))), 'familie B kan de limiet van huishouden A niet aanpassen');
ok(!!(await as('seniorA', () => fails(() => q('select set_household_approval_limit($1, 200)', [HA])))), 'oudere kan de goedkeuringslimiet niet aanpassen');
await as('famA', () => q('select set_household_approval_limit($1, 40)', [HA]));

// Oudere kan eigen open vraag annuleren, maar niet die van een ander huishouden
const [sReq] = await as('seniorA', () => q("insert into requests (household_id, category, text) values ($1, 'kapper', 'Toch niet nodig') returning id", [HA]));
const [sCan] = await as('seniorA', () => q("select * from cancel_request($1, 'Zelf opgelost')", [sReq.id]));
ok(sCan.status === 'doorverwezen' && !!sCan.cancelled_at, 'oudere kan eigen open vraag annuleren via RPC');
ok(!!(await as('famB', () => fails(() => q("select * from cancel_request($1, null)", [okReq.id])))), 'familie B kan geen vraag van huishouden A annuleren');

// Familie kan ingeplande afspraak verzetten
const [resched] = await as('famA', () => q("select * from request_reschedule($1, 'Liever donderdagvoormiddag')", [okReq.id]));
ok(resched.status === 'nieuw' && resched.scheduled_at === null && resched.preferred_note === 'Liever donderdagvoormiddag', 'familie A kan een ingeplande afspraak vragen te verzetten');

// Coördinator kan bericht naar familie en oudere sturen (audience = 'all')
await as('coord', () => q("insert into events (organisation_id, household_id, request_id, kind, message, audience) values ($1, $2, $3, 'bericht', 'Bericht van team: Kapper komt donderdag om 10:30.', 'all')", [ORG1, HA, okReq.id]));
const famMsgs = await as('famA', () => q("select message from events where kind = 'bericht' and request_id = $1", [okReq.id]));
ok(famMsgs.length === 1 && famMsgs[0].message.includes('10:30'), 'familie ziet teambericht bij aanvraag');

// Familie kan gekoppelde tablet van eigen huishouden ontkoppelen (niet die van een ander huishouden of familie-profiel)
ok(!!(await as('famA', () => fails(() => q('select unpair_tablet($1)', [U.famA])))), 'unpair_tablet weigert niet-senior profielen');
ok(!!(await as('famB', () => fails(() => q('select unpair_tablet($1)', [U.seniorA])))), 'familie B kan tablet van huishouden A niet ontkoppelen');
await as('famA', () => q('select unpair_tablet($1)', [U.seniorA]));
const seniorGone = await db.query('select id from profiles where id=$1', [U.seniorA]);
ok(seniorGone.rows.length === 0, 'familie A kan gekoppelde tablet van het eigen huishouden ontkoppelen');

console.log('\n' + pass + ' geslaagd, ' + fail + ' mislukt');
process.exit(fail ? 1 : 0);
