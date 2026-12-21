// E2E-test voor alle UX-verbeteringen (oudere, coördinator/team, familie, enkele uitlogknop).
// Draaien: node tests/e2e/ux-improvements.mjs
import { chromium } from 'playwright-core';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = process.env.SHOTS || path.resolve(root, '../thuis-gerust-mvp-shots/ux-v2');
await mkdir(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.join(root, p === '/' ? 'index.html' : p);
  if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
  try { const b = await readFile(f); res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end('nf'); }
}).listen(0);
const BASE = 'http://127.0.0.1:' + server.address().port + '/';

const FAKE_SB = `export function createClient() {
  return { auth: {
    getSession: async () => ({ data: { session: null } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithOtp: async () => ({ data: {}, error: null }),
    signOut: async () => ({ error: null })
  } };
}`;

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-sandbox'] });
const ctx = await browser.newContext({ permissions: ['microphone'], reducedMotion: 'reduce', locale: 'nl-BE', timezoneId: 'Europe/Brussels' });
await ctx.route(/cdn\.jsdelivr\.net/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FAKE_SB }));
await ctx.route(/supabase\.co/, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));

const errors = [];
const attach = (pg, label) => {
  pg.on('pageerror', (e) => errors.push(label + ': ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push(label + ' console: ' + m.text()); });
};
const shot = async (pg, name) => { await pg.bringToFront(); await pg.screenshot({ path: path.join(SHOTS, name + '.png') }); };

try {
  // 1) Inlogscherm: tweeledige duidelijke keuze + enkele Uitloggen-knop in demomodus
  const loginPg = await ctx.newPage();
  attach(loginPg, 'login');
  await loginPg.setViewportSize({ width: 1180, height: 800 });
  await loginPg.goto(BASE);
  await loginPg.evaluate(() => localStorage.clear());
  await loginPg.reload();
  await loginPg.locator('#emailForm').waitFor();
  ok(await loginPg.locator('.login-split .login-pane').count() === 2, 'inlogscherm toont duidelijke tweeledige keuze (Familie & Team vs. Tablet oudere)');
  await shot(loginPg, '01-login-desktop');

  // 2) Oudere (klant@klant.be): enkele uitlogknop, gegroepeerde Mijn vragen, plain-Dutch status, detail + annuleren, spraak fallback
  await loginPg.fill('#email', 'klant@klant.be');
  await loginPg.click('text=Stuur mij een code');
  await loginPg.locator('#sosBtn').waitFor();
  ok((await loginPg.getByRole('button', { name: 'Uitloggen' }).count()) === 1, 'oudere (demo): exact één Uitloggen-knop');
  ok(await loginPg.getByText('1 afspraak').isVisible(), 'oudere starttegel toont nauwkeurige subtitel voor afspraken en open vragen');
  await shot(loginPg, '02-oudere-start-desktop');

  // Spraak -> Liever typen?
  await loginPg.click('text=Spreek je vraag in');
  await loginPg.locator('#voiceToAsk').waitFor();
  ok(await loginPg.locator('#voiceToAsk').isVisible(), 'spraakscherm toont knop "Liever typen?"');
  await loginPg.click('#voiceToAsk');
  await loginPg.locator('#askText').waitFor();
  ok(true, '"Liever typen?" schakelt direct naar "Typ een vraag"');

  // Mijn vragen: Komende afspraken, Open vragen, geen jargon, realistisch daguur (10:30), detail + annuleren
  await loginPg.click('text=Terug');
  await loginPg.click('text=Mijn vragen');
  await loginPg.getByText('Komende afspraken').waitFor();
  const mineText = await loginPg.locator('#phoneScreen').textContent();
  ok(mineText.includes('Komende afspraken') && mineText.includes('Open vragen') && mineText.includes('Afgerond'), 'Mijn vragen groepeert Komende afspraken, Open vragen en Afgerond');
  ok(mineText.includes('10:30') && !mineText.includes('20:57'), 'voorbeeldafspraak staat op realistisch daguur (10:30)');
  ok(!mineText.includes('Offerte gevraagd') && mineText.includes('Prijs aangevraagd'), 'oudere ziet gewone taal ("Prijs aangevraagd") i.p.v. jargon');
  await shot(loginPg, '03-oudere-mijn-vragen');

  // Detail + annuleren van een open vraag
  await loginPg.locator('.req-item-btn', { hasText: 'De kraan in de keuken lekt' }).click();
  await loginPg.locator('#seniorCancelReq').waitFor();
  ok(await loginPg.getByText('Ingediend op').isVisible(), 'detailweergave toont ingediende datum, tekst en status');
  await shot(loginPg, '04-oudere-detail');
  await loginPg.click('#seniorCancelReq');
  await loginPg.locator('#seniorCancelYes').waitFor();
  await loginPg.click('#seniorCancelYes');
  await loginPg.getByText('Geannuleerd').first().waitFor();
  ok(true, 'oudere kan een open vraag annuleren met duidelijke bevestigingsstap');

  // 3) Coördinator (team@team.be): enkele Uitloggen, bericht naar familie & oudere, directe goedkeuringsstatus, Bewaar & plan in, facturatie details
  const coord = await ctx.newPage();
  attach(coord, 'coord');
  await coord.setViewportSize({ width: 1440, height: 900 });
  await coord.goto(BASE);
  await coord.fill('#email', 'team@team.be');
  await coord.click('text=Stuur mij een code');
  await coord.locator('.board').waitFor();
  ok((await coord.getByRole('button', { name: 'Uitloggen' }).count()) === 1, 'coördinator (demo): exact één Uitloggen-knop');
  ok(await coord.locator('.kcol[data-col="offerte_gevraagd"]').getByText('Offerte aangevraagd').isVisible(), 'kolomtitel gebruikt "Offerte aangevraagd"');

  // Open nieuwe vraag van Jozef -> test "Vraag offerte aan", bericht, en directe goedkeuringsstatus
  await coord.locator('.kcard', { hasText: 'televisie' }).locator('[data-open]').click();
  await coord.locator('.drawer').waitFor();
  ok(await coord.locator('.dr-actions').getByText('Vraag offerte aan').isVisible(), 'actieknop heet duidelijk "Vraag offerte aan"');
  // Test combined Bewaar & plan in (< €40)
  await coord.fill('#drForm [name="quote_amount"]', '35');
  await coord.fill('#drForm [name="partner_name"]', 'Zeer Lange Partnernaam Voor Wrapping Test BV Antwerpen');
  await coord.fill('#drForm [name="scheduled_at"]', '2026-12-23T14:00');
  await coord.click('.dr-actions [data-to="ingepland"]');
  await coord.waitForTimeout(300);
  ok((await coord.locator('.drawer').count()) === 0, '"Bewaar & plan in" bewaart, plant in en sluit de drawer');
  ok(await coord.locator('.kcol[data-col="ingepland"]').getByText('Zeer Lange Partnernaam').isVisible(), 'bewerkte partner en status staan meteen op het planbord');

  // Test directe goedkeuringsstatus + bericht naar familie & oudere op een kaart van Maria
  await coord.locator('.kcard', { hasText: 'Lekkende sifon' }).locator('[data-open]').click();
  await coord.locator('.drawer').waitFor();
  const apprText = await coord.locator('#drApprovals').textContent();
  ok(apprText.includes('Wacht op familie') && apprText.includes('verstuurd op') && !apprText.includes('Nog geen'), 'Goedkeuringen-sectie toont meteen "Wacht op familie (verstuurd op …)"');
  await coord.fill('#drMsgText', 'Kapper Nadia komt woensdag om 10:30 langs.');
  await coord.click('#drMsgSend');
  await coord.waitForTimeout(300);
  ok(await coord.locator('#drMsgBox').getByText('Kapper Nadia komt woensdag om 10:30 langs.').isVisible(), 'coördinator kan bericht naar familie & oudere sturen vanuit aanvraag');
  await shot(coord, '05-coordinator-drawer');
  await coord.click('#drClose');
  await shot(coord, '06-coordinator-bord');

  // Facturatie: details per dienst zichtbaar
  await coord.click('[data-page="facturatie"]');
  await coord.locator('.bill-items').first().waitFor();
  ok(await coord.locator('.bill-items').first().getByText('Kapper Nadia').isVisible(), 'Facturatie toont detailoverzicht van de losse diensten per huishouden');
  await shot(coord, '07-coordinator-facturatie');

  // Controleer dat bericht van team ook bij de oudere onder Berichten staat
  await loginPg.bringToFront();
  await loginPg.click('text=Terug');
  await loginPg.click('text=Berichten');
  await loginPg.getByText('Kapper Nadia komt woensdag om 10:30 langs.').waitFor();
  ok(true, 'oudere ontvangt bericht van het team onder Berichten');

  // 4) Familie (familie@familie.be): enkele Uitloggen, >€40 goedkeuringsvoorbeeld, bewerkbare limiet, budgetwaarschuwing, categorie placeholder + voorkeursmoment, partner trust + verzetten, dienstencheques, zelf tablet ontkoppelen
  const fam = await ctx.newPage();
  attach(fam, 'fam');
  await fam.setViewportSize({ width: 1280, height: 900 });
  await fam.goto(BASE);
  await fam.fill('#email', 'familie@familie.be');
  await fam.click('text=Stuur mij een code');
  await fam.locator('#familyView').waitFor();
  ok((await fam.getByRole('button', { name: 'Uitloggen' }).count()) === 1, 'familie (demo): exact één Uitloggen-knop');
  ok(await fam.locator('#approvals').getByText('Lekkende sifon').isVisible(), 'familie ziet meteen voorbeeld boven €40 wachtend op goedkeuring');
  ok(await fam.getByText('Gekende partner · door team bevestigd').first().isVisible(), 'geplande afspraak toont partner-vertrouwensbadge');
  ok((await fam.locator('#famCat').inputValue()) === '', 'nieuwe vraag bij familie heeft geen vooraf geselecteerde categorie');
  ok(await fam.getByText('Vlaamse dienstencheques').first().isVisible(), 'dienstencheques-uitleg zichtbaar in familieoverzicht');

  // Nieuwe vraag met categorie Poetsen + Voorkeursmoment -> dienstencheques badge
  await fam.selectOption('#famCat', 'poetsen');
  await fam.fill('#famPref', 'woensdagvoormiddag');
  await fam.fill('#famText', 'Ramen en keuken poetsen');
  await fam.click('#famSend');
  await fam.waitForTimeout(300);
  ok(await fam.getByText('Dienstencheques mogelijk').first().isVisible(), 'poetstaak toont badge "Dienstencheques mogelijk"');
  ok(await fam.getByText('Voorkeursmoment: woensdagvoormiddag').isVisible(), 'voorkeursmoment wordt bewaard en getoond');

  // Budget verlagen -> waarschuwingsbanner
  await fam.fill('#budgetIn', '20');
  await fam.click('#budgetSave');
  await fam.locator('#budgetAlert').waitFor();
  ok(await fam.locator('#budgetAlert').isVisible(), 'duidelijke waarschuwingsbanner bij overschrijding van het maandbudget');

  // Goedkeuringslimiet aanpassen
  await fam.fill('#limitIn', '55');
  await fam.click('#limitSave');
  await fam.waitForTimeout(300);
  ok(await fam.locator('#budget').getByText('€ 55').first().isVisible(), 'familie kan de goedkeuringslimiet aanpassen');
  await shot(fam, '08-familie-overzicht');

  // Geplande afspraak verzetten
  await fam.locator('[data-fam-reschedule]').first().click();
  await fam.fill('#famRescheduleNote', 'Liever vrijdag om 10:00');
  await fam.click('#famRescheduleForm button[type="submit"]');
  await fam.waitForTimeout(300);
  ok(await fam.getByText('Voorkeursmoment: Liever vrijdag om 10:00').isVisible(), 'familie kan verzoek sturen om geplande afspraak te verzetten');

  // Zelf tablet ontkoppelen
  await fam.click('[data-tab="tablet"]');
  await fam.locator('[data-unpair]').first().waitFor();
  await shot(fam, '09-familie-tablet');
  await fam.locator('[data-unpair]').first().click();
  await fam.click('#unpairYes');
  await fam.waitForTimeout(300);
  ok(await fam.getByText('Er is momenteel geen tablet gekoppeld').isVisible(), 'familie kan zelf een gekoppelde tablet ontkoppelen');

  // 5) Mobiel controle (oudere + familie)
  await loginPg.setViewportSize({ width: 390, height: 844 });
  await loginPg.click('text=Terug').catch(() => {});
  await shot(loginPg, '10-oudere-mobiel');
  await fam.setViewportSize({ width: 390, height: 844 });
  await fam.click('[data-tab="overzicht"]');
  await shot(fam, '11-familie-mobiel');
} catch (e) {
  fail++; console.log('  ✗ FOUT: ' + e.message.split('\n')[0]);
} finally {
  ok(errors.length === 0, 'geen JavaScript-fouten' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close(); server.close();
  console.log('\n' + pass + ' geslaagd, ' + fail + ' mislukt · screenshots: ' + SHOTS);
  process.exit(fail ? 1 : 0);
}
