// E2E: aanklikbare afspraken en facturenoverzicht op het klantenscherm (demo klant@klant.be).
// Draaien: node tests/e2e/senior-klant.mjs
import { chromium } from 'playwright-core';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = process.env.SHOTS || path.resolve(root, '../thuis-gerust-mvp-shots/senior-klant');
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
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ reducedMotion: 'reduce', locale: 'nl-BE', timezoneId: 'Europe/Brussels' });
await ctx.route(/cdn\.jsdelivr\.net/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FAKE_SB }));
await ctx.route(/supabase\.co/, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));

const errors = [];
const shot = async (pg, name) => { await pg.bringToFront(); await pg.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); };

try {
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errors.push(e.message));
  await pg.setViewportSize({ width: 1180, height: 860 });
  await pg.goto(BASE);
  await pg.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await pg.reload();
  await pg.locator('#emailForm').waitFor();
  await pg.fill('#email', 'klant@klant.be');
  await pg.click('text=Stuur mij een code');
  await pg.locator('#sosBtn').waitFor();

  const homeAppt = pg.locator('.s-home-appt');
  await homeAppt.waitFor();
  const homeText = await homeAppt.textContent();
  ok(await homeAppt.count() === 1, 'startscherm toont de komende afspraak als kaart');
  ok(/10:30/.test(homeText) && /Kapper/.test(homeText) && /Tik om de afspraak te bekijken/.test(homeText), 'afspraakkaart toont uur, dienst en een duidelijke tik-hint');
  const box = await homeAppt.boundingBox();
  ok(box && box.height >= 88, 'afspraakkaart is een ruim tikvlak');
  await shot(pg, '01-start-afspraak');

  await homeAppt.click();
  await pg.locator('.s-detail').waitFor();
  const detail = await pg.locator('#phoneScreen').textContent();
  ok(detail.includes('Wat is afgesproken') && detail.includes('10:30') && detail.includes('Kapper Nadia') && detail.includes('€ 28'), 'detail toont afspraak, uur, partner en prijs');
  ok(detail.includes('Bericht van team') && detail.includes('Berichten van team en familie'), 'detail toont het bericht van het team bij deze afspraak');
  ok(await pg.locator('#seniorCancelReq').isVisible(), 'detail houdt de bestaande annuleerknop');
  await shot(pg, '02-afspraak-detail');
  await pg.click('#seniorCancelReq');
  await pg.locator('#seniorCancelYes').waitFor();
  ok(await pg.locator('#seniorCancelNo').isVisible(), 'annuleren vraagt eerst een tweede bevestiging');
  await pg.click('#seniorCancelNo');
  await pg.click('button.back');
  await pg.locator('.s-home-appt').waitFor();
  ok(true, 'terug vanaf de startkaart keert terug naar het startscherm');

  await pg.click('text=Mijn vragen');
  const apptBtn = pg.locator('.req-item-btn.req-appt');
  await apptBtn.waitFor();
  ok((await apptBtn.textContent()).includes('Tik om de afspraak te bekijken'), 'afspraak in Mijn vragen is een knop met tik-hint');
  await apptBtn.click();
  await pg.locator('.s-appt-box').waitFor();
  ok((await pg.locator('button.back').textContent()).includes('Mijn vragen'), 'detail vanuit Mijn vragen gaat terug naar Mijn vragen');
  await pg.click('button.back');

  await pg.click('button.back');
  await pg.locator('[data-go="bills"]').waitFor();
  ok(await pg.getByText('Facturen', { exact: true }).isVisible(), 'startscherm heeft een tegel Facturen');
  await pg.click('[data-go="bills"]');
  await pg.locator('#seniorBillSum').waitFor();
  const bills = await pg.locator('#phoneScreen').textContent();
  ok(bills.includes('Facturen & uitgaven') && bills.includes('Deze maand') && bills.includes('Totaal') && bills.includes('Nog verwacht') && bills.includes('Openstaande factuur'), 'facturenoverzicht toont de vier totalen');
  ok(bills.includes('Voorbeeldgegevens (demo)'), 'facturenoverzicht labelt voorbeeldgegevens als demo');
  ok(bills.includes('Wacht op goedkeuring') && bills.includes('€ 65'), 'lijst toont de dienst die op goedkeuring wacht');
  ok(bills.includes('Afgerond') && bills.includes('Dienstencheques mogelijk'), 'afgeronde poetsbeurt toont status en dienstencheques');
  ok(bills.includes('Nog niet betaald'), 'open maandfactuur staat in gewone taal');
  await shot(pg, '03-facturen');

  await pg.locator('.s-bill-row', { hasText: 'Lekkende sifon' }).click();
  await pg.locator('.s-detail').waitFor();
  const billDetail = await pg.locator('#phoneScreen').textContent();
  ok(billDetail.includes('€ 65') && billDetail.includes('Familie kijkt mee'), 'klik op een kostregel opent het detail van die aanvraag');
  ok((await pg.locator('button.back').textContent()).includes('Facturen'), 'detail vanuit facturen gaat terug naar Facturen');
  await shot(pg, '04-factuur-detail');

  await pg.setViewportSize({ width: 390, height: 844 });
  await pg.click('button.back');
  await pg.locator('#seniorBillSum').waitFor();
  const mobileSum = await pg.locator('#seniorBillSum').boundingBox();
  ok(mobileSum && mobileSum.width <= 390, 'facturenoverzicht past op een smal scherm');
  await shot(pg, '05-facturen-mobiel');

  await pg.setViewportSize({ width: 1180, height: 860 });
  await pg.click('button.back');
  await pg.locator('[data-go="meets"]').waitFor();
  const meetCards = pg.locator('.s-home-meets .s-meet-card');
  await meetCards.first().scrollIntoViewIfNeeded();
  ok(await meetCards.count() >= 2, 'startscherm toont aanklikbare bijeenkomsten');
  ok(/Voorbeeld \(demo\)/.test(await meetCards.first().textContent()) && /Antwerpen/.test(await pg.locator('.s-home-meets').textContent()), 'bijeenkomsten op het startscherm zijn gelabeld als voorbeeld in Antwerpen');
  await shot(pg, '06-start-bijeenkomsten');
  await pg.click('[data-go="meets"]');
  await pg.locator('#seniorMeetList').waitFor();
  ok(await pg.locator('#seniorMeetList .s-meet-card').count() >= 4, 'tegel Bijeenkomst opent de lijst met activiteiten');
  await shot(pg, '07-bijeenkomsten-lijst');
  await pg.locator('#seniorMeetList .s-meet-card', { hasText: 'Koffiemoment' }).click();
  await pg.locator('#seniorMeetDetail').waitFor();
  const meetDetail = await pg.locator('#seniorMeetDetail').textContent();
  ok(meetDetail.includes('Samen koffie') && meetDetail.includes('Borgerhout') && meetDetail.includes('Gratis') && meetDetail.includes('Vervoer kan geregeld worden'), 'detail toont wat, locatie, prijs en vervoer');
  ok(await pg.locator('#meetJoin').isVisible(), 'detail heeft een grote knop om in te schrijven');
  await shot(pg, '08-bijeenkomst-detail');
  await pg.click('#meetJoin');
  await pg.locator('#meetLeave').waitFor();
  ok((await pg.locator('#seniorMeetDetail').textContent()).includes('Je bent ingeschreven'), 'na inschrijven kan de oudere zich afmelden');
  await pg.click('button.back');
  await pg.click('button.back');
  await pg.click('text=Mijn vragen');
  const mineAfter = await pg.locator('#phoneScreen').textContent();
  ok(!mineAfter.includes('Inschrijving bijeenkomst'), 'een inschrijving verschijnt niet als gewone vraag in Mijn vragen');
  ok(await pg.locator('.req-item-btn.req-appt').count() === 1, 'de afspraak in Mijn vragen blijft aanklikbaar');
  await pg.click('button.back');
  await pg.locator('.s-home-meets .s-meet-card', { hasText: 'Koffiemoment' }).click();
  await pg.click('#meetLeave');
  await pg.locator('#meetLeaveYes').waitFor();
  await pg.click('#meetLeaveYes');
  await pg.locator('#meetJoin').waitFor();
  ok(true, 'afmelden zet de inschrijfknop terug');

  await pg.click('#sosBtn');
  const sos = await pg.locator('#sosOverlay').textContent();
  ok(sos.includes('Bel 112') && /geen erkend personenalarm/i.test(sos), 'noodknop blijft eerst Bel 112 en geen erkend personenalarm');
} catch (e) {
  fail++; console.log('  ✗ FOUT: ' + e.message.split('\n')[0]);
} finally {
  ok(errors.length === 0, 'geen JavaScript-fouten' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close(); server.close();
  console.log('\n' + pass + ' geslaagd, ' + fail + ' mislukt · screenshots: ' + SHOTS);
  process.exit(fail ? 1 : 0);
}
