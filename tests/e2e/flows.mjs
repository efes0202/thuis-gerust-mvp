// End-to-end test in testmodus (?mock=1) met Playwright + Chrome. Geen echte Supabase nodig.
// Draaien: npm run test:e2e   (screenshots naar ../thuis-gerust-mvp-shots of SHOTS=...)
import { chromium } from 'playwright-core';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = process.env.SHOTS || path.resolve(root, '../thuis-gerust-mvp-shots');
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

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-sandbox'] });
const ctx = await browser.newContext({ permissions: ['microphone'], reducedMotion: 'reduce', locale: 'nl-BE', timezoneId: 'Europe/Brussels' });
const errors = [];
const open = async (as, size) => {
  const pg = await ctx.newPage();
  if (size) await pg.setViewportSize(size);
  pg.on('pageerror', (e) => errors.push(as + ': ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push(as + ' console: ' + m.text()); });
  await pg.goto(BASE + '?mock=1&as=' + as);
  return pg;
};
const shot = async (pg, name) => { await pg.bringToFront(); await pg.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const toastText = async (pg) => (await pg.locator('#toast').textContent()) || '';

try {
  // 0) zonder config → instructies; inlogscherm in testmodus
  const p0 = await ctx.newPage(); await p0.setViewportSize({ width: 1100, height: 760 });
  await p0.goto(BASE);
  await p0.locator('#emailForm, :text("Nog niet gekoppeld aan Supabase"), :text("Kan Supabase niet laden")').first().waitFor({ timeout: 8000 });
  ok(true, 'root opent het inlogscherm of setup-uitleg');
  await p0.goto(BASE + '?mock=1&as=none');
  await p0.evaluate(() => localStorage.clear()); await p0.reload();
  await p0.getByText('Tablet van een oudere koppelen').waitFor();
  await shot(p0, '01-inloggen');
  await p0.fill('#email', 'an@voorbeeld.test'); await p0.click('text=Stuur mij een code');
  await p0.fill('#otp', '123456'); await p0.click('button:has-text("Inloggen")');
  await p0.locator('#familyView').waitFor();
  ok(true, 'familie logt in met e-mail + code (testmodus)');
  await p0.close();

  // 1) oudere: tablet koppelen met code
  const pPair = await ctx.newPage(); await pPair.setViewportSize({ width: 820, height: 1180 });
  await pPair.goto(BASE + '?mock=1&as=none');
  await pPair.fill('#pairCode', 'koppel-23'); await pPair.click('text=Koppel deze tablet');
  await pPair.getByText('Dag Jozef').waitFor();
  ok(true, 'tablet koppelt met koppelcode en toont “Dag Jozef” zonder wachtwoord');
  await pPair.close();

  // 2) oudere Maria op tablet
  const senior = await open('senior', { width: 820, height: 1180 });
  await senior.getByText('Dag Maria').waitFor();
  await shot(senior, '02-oudere-start');
  await senior.click('text=Typ een vraag');
  await senior.click('[data-cat="IT"]');
  await senior.fill('#askText', 'Mijn printer drukt niet meer af');
  await shot(senior, '03-oudere-vraag-typen');
  await senior.click('#askSend');
  await senior.getByText('Je vraag is verstuurd').waitFor();
  ok(true, 'oudere verstuurt getypte vraag');
  await senior.click('text=Terug naar start');
  await senior.click('text=Spreek je vraag in');
  await senior.click('#recStart');
  await senior.waitForSelector('#recStop');
  await shot(senior, '04-oudere-spraak-opnemen');
  await senior.waitForTimeout(1500);
  await senior.click('#recStop');
  await senior.waitForSelector('#recSend');
  await senior.click('#recSend');
  await senior.getByText('Je vraag is verstuurd').waitFor();
  ok(true, 'oudere neemt spraakbericht op (MediaRecorder, nep-microfoon) en verstuurt het');
  await senior.click('text=Terug naar start');

  // 3) noodknop
  await senior.click('#sosBtn');
  await senior.waitForSelector('#sosOverlay');
  const first = await senior.locator('#sosOverlay a, #sosOverlay button').first();
  ok((await first.getAttribute('href')) === 'tel:112', 'eerste knop in het noodscherm is “Bel 112” (tel:112)');
  ok(await senior.locator('#sosOverlay').getByText('geen erkend personenalarm').isVisible(), 'noodscherm zegt “geen erkend personenalarm”');
  await shot(senior, '05-noodknop-bel-112');
  await senior.click('#sosNow');
  await senior.getByText('zijn verwittigd in de app').waitFor();
  await shot(senior, '06-noodknop-verwittigd');
  ok(true, 'familie en coördinator worden in de app verwittigd');
  await senior.click('#sosClose');

  // 4) coördinator: live bord
  const coord = await open('coordinator', { width: 1500, height: 950 });
  await coord.locator('.board').waitFor();
  ok(await coord.locator('.em-banner').isVisible(), 'coördinator ziet de noodmelding-banner (ter info, met Bel 112)');
  const newCol = coord.locator('.kcol[data-col="nieuw"]');
  ok(await newCol.getByText('Mijn printer drukt niet meer af').isVisible(), 'nieuwe vraag van de oudere staat in kolom “Nieuw”');
  ok(await newCol.getByText('Spraakbericht – nog te beluisteren').isVisible(), 'spraakbericht staat op het bord');
  await shot(coord, '07-coordinator-bord');
  // live: oudere stelt nog een vraag terwijl het bord open staat
  await senior.click('text=Typ een vraag'); await senior.click('[data-cat="klusjes"]');
  await senior.fill('#askText', 'De lamp in de gang is stuk'); await senior.click('#askSend');
  await coord.locator('.kcol[data-col="nieuw"]').getByText('De lamp in de gang is stuk').waitFor({ timeout: 5000 });
  ok(true, 'realtime: nieuwe vraag verschijnt zonder herladen op het bord (tweede tabblad)');
  // open spraakbericht → intake-voorstel
  await coord.locator('.kcard', { hasText: 'Spraakbericht' }).locator('[data-open]').click();
  await coord.locator('.drawer').waitFor();
  ok(await coord.locator('.sug-box').getByText('audio te beluisteren').isVisible(), 'intake zonder sleutel: “audio te beluisteren”');
  ok(await coord.locator('.drawer audio').count() === 1, 'coördinator kan het spraakbericht beluisteren');
  await coord.click('#drClose');
  // printer-kaart: bedrag boven limiet → niet inplannen
  await coord.locator('.kcard', { hasText: 'Mijn printer' }).locator('[data-open]').click();
  await coord.locator('.drawer').waitFor();
  ok(await coord.locator('.sug-box').getByText('IT-hulp').isVisible(), 'intake stelt categorie IT-hulp voor (trefwoorden)');
  await coord.fill('[name="quote_amount"]', '65');
  await coord.fill('[name="quote_note"]', '1 uur hulp aan huis + nieuwe inktpatroon (fictief)');
  await coord.fill('[name="partner_name"]', 'Yassin, IT-student (fictief)');
  await coord.fill('[name="scheduled_at"]', '2026-12-21T14:00');
  await coord.click('#drForm button[type=submit]');
  await coord.waitForTimeout(300);
  await shot(coord, '08-coordinator-offerte');
  await coord.click('.dr-actions [data-to="ingepland"]');
  await coord.waitForTimeout(200);
  ok(/familie moet eerst goedkeuren/.test(await toastText(coord)), 'inplannen boven €40 zonder goedkeuring wordt geblokkeerd: “' + (await toastText(coord)) + '”');
  await shot(coord, '09-coordinator-geblokkeerd');
  await coord.click('.dr-actions [data-to="wacht_op_goedkeuring"]');
  await coord.waitForTimeout(300);
  await coord.click('#drClose');
  ok(await coord.locator('.kcol[data-col="wacht_op_goedkeuring"]').getByText('Mijn printer').isVisible(), 'kaart staat in “Wacht op goedkeuring familie”');
  // drag & drop naar Ingepland (moet nog steeds geblokkeerd zijn)
  await coord.locator('.kcard', { hasText: 'Mijn printer' }).dragTo(coord.locator('.kcol[data-col="ingepland"]'));
  await coord.waitForTimeout(200);
  ok(await coord.locator('.kcol[data-col="wacht_op_goedkeuring"]').getByText('Mijn printer').isVisible(), 'slepen naar “Ingepland” vóór goedkeuring lukt niet');

  // 5) familie: goedkeuren
  const fam = await open('family', { width: 1280, height: 900 });
  await fam.locator('#approvals').waitFor();
  ok(await fam.locator('.em-banner').isVisible(), 'familie ziet de noodmelding met “Bel 112”');
  ok(await fam.locator('#approvals').getByText('Mijn printer').isVisible(), 'familie ziet de goedkeuringsvraag van € 65');
  await shot(fam, '10-familie-goedkeuren');
  await fam.locator('.appr', { hasText: 'Mijn printer' }).locator('[data-approve]').click();
  await fam.waitForTimeout(300);
  ok((await fam.locator('#approvals .appr', { hasText: 'Mijn printer' }).count()) === 0, 'familie keurt goed met één tik');
  await fam.click('.em-done');
  await fam.waitForTimeout(300);
  ok(!(await fam.locator('.em-banner').count()), 'familie markeert de noodmelding als afgehandeld');

  // 6) coördinator plant nu in (live update), facturatie
  await coord.waitForTimeout(500);
  ok(await coord.locator('.kcard', { hasText: 'Mijn printer' }).getByText('Goedgekeurd').isVisible(), 'coördinator ziet live “Goedgekeurd”');
  ok(!(await coord.locator('.em-banner').count()), 'noodmelding-banner verdwijnt ook bij de coördinator');
  await coord.locator('.kcard', { hasText: 'Mijn printer' }).dragTo(coord.locator('.kcol[data-col="ingepland"]'));
  await coord.locator('.kcol[data-col="ingepland"]').getByText('Mijn printer').waitFor({ timeout: 3000 });
  ok(true, 'na goedkeuring kan de kaart naar “Ingepland” (slepen)');
  await shot(coord, '11-coordinator-ingepland');
  await coord.click('[data-page="facturatie"]');
  const row = coord.locator('tr', { hasText: 'Maria' });
  await row.locator('[data-f="payment_link"]').fill('https://payment-links.mollie.com/voorbeeld-123');
  await row.locator('[data-f="status"]').selectOption('verstuurd');
  await row.locator('[data-savebill]').click();
  await coord.waitForTimeout(300);
  await shot(coord, '12-coordinator-facturatie');
  await coord.click('[data-page="huishoudens"]');
  await coord.locator('[data-code]').first().click();
  await coord.locator('#codeBox').waitFor();
  ok(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test((await coord.locator('#codeBox').textContent()).trim()), 'coördinator maakt een koppelcode voor een tablet');
  await shot(coord, '13-coordinator-huishoudens');

  // 7) familie: uitgaven + betaallink
  await fam.click('[data-tab="uitgaven"]');
  await fam.locator('#payLink').waitFor({ timeout: 3000 });
  ok((await fam.locator('#payLink').getAttribute('href')) === 'https://payment-links.mollie.com/voorbeeld-123', 'familie ziet de maandfactuur met “Betaal via Mollie”');
  ok(await fam.getByText('van € 150 budget').first().isVisible(), 'familie ziet uitgaven t.o.v. budget');
  await shot(fam, '14-familie-uitgaven');
  await fam.click('[data-tab="meldingen"]');
  await shot(fam, '15-familie-meldingen');
  ok(await fam.getByText('NOODKNOP ingedrukt bij Maria').first().isVisible(), 'meldingen bevatten de noodmelding');

  // 8) oudere ziet status
  await senior.click('text=Terug naar start').catch(() => {});
  await senior.click('text=Mijn vragen');
  ok(await senior.getByText('Afspraak staat vast').first().isVisible(), 'oudere ziet dat de vraag is ingepland');
  await shot(senior, '16-oudere-mijn-vragen');

  // 9) andere familie (Bert) ziet niets van Maria (mock-RLS)
  const famB = await open('familyB', { width: 1100, height: 800 });
  await famB.locator('#familyView').waitFor();
  ok(!(await famB.getByText('Mijn printer').count()), 'andere familie ziet de vragen van Maria niet');
  ok((await famB.locator('.page-head').textContent()).includes('Jozef') && !(await famB.getByText('Maria').count()), 'andere familie ziet alleen het eigen huishouden (Jozef), niets over Maria');

  // 10) mobiel familie
  const famM = await open('family', { width: 390, height: 844 });
  await famM.locator('#familyView').waitFor();
  await shot(famM, '17-familie-mobiel');
} catch (e) {
  fail++; console.log('  ✗ FOUT: ' + e.message.split('\n')[0]);
} finally {
  ok(errors.length === 0, 'geen JavaScript-fouten in de console' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close(); server.close();
  console.log('\n' + pass + ' geslaagd, ' + fail + ' mislukt · screenshots: ' + SHOTS);
  process.exit(fail ? 1 : 0);
}
