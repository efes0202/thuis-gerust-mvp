// End-to-end test voor zelfstandige partners, aangeboden beschikbaarheid en 1-klik-bevestigingslinks (Playwright + Chrome).
// Draaien: node tests/e2e/partners.mjs
import { chromium } from 'playwright-core';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = process.env.SHOTS || path.resolve(root, '../thuis-gerust-mvp-shots/partners');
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
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox']
});
const ctx = await browser.newContext({ reducedMotion: 'reduce', locale: 'nl-BE', timezoneId: 'Europe/Brussels', acceptDownloads: true });
const errors = [];
const shot = async (pg, name) => { await pg.bringToFront(); await pg.screenshot({ path: path.join(SHOTS, name + '.png') }); };

try {
  // 1) Coördinator logt in via snelle demo-login (team@team.be) zonder code
  const coord = await ctx.newPage();
  await coord.setViewportSize({ width: 1440, height: 900 });
  coord.on('pageerror', (e) => errors.push('coord: ' + e.message));
  coord.on('console', (m) => { if (m.type() === 'error') errors.push('coord console: ' + m.text()); });

  // Zorg voor een schone mock-opslag en test met een geconfigureerde demo-login (net als op GitHub Pages)
  await coord.route('**/config.js', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: 'window.THUIS_GERUST_CONFIG = { SUPABASE_URL: "https://voorbeeld.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_test" };'
  }));
  await coord.goto(BASE);
  await coord.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await coord.reload();
  await coord.locator('#emailForm').waitFor();
  await coord.fill('#email', 'team@team.be');
  await coord.click('text=Stuur mij een code');
  await coord.locator('.board').waitFor({ timeout: 8000 });
  ok(true, 'demo-login team@team.be opent direct het coördinatorbord');

  // 2) Partners-tab: vrijwillige aangeboden beschikbaarheid + partner & blok toevoegen/bewerken
  await coord.click('[data-page="partners"]');
  await coord.locator('#partnersList').waitFor();
  const partnersIntro = await coord.locator('.tcontent').textContent();
  ok(/aangeboden beschikbaarheid/i.test(partnersIntro) && /zonder sanctie/i.test(partnersIntro), 'Partners-pagina vermeldt vrijwillige aangeboden beschikbaarheid en weigeren zonder sanctie');

  await coord.fill('#addPartnerForm [name="name"]', 'Elektricien Tom (voorbeeld)');
  await coord.selectOption('#addPartnerForm [name="category"]', 'klusjes');
  await coord.fill('#addPartnerForm [name="contact_note"]', 'WhatsApp (fictief)');
  await coord.click('#addPartnerForm button[type="submit"], #addPartnerForm button');
  await coord.locator('.partner-card', { hasText: 'Elektricien Tom (voorbeeld)' }).waitFor();
  ok(true, 'coördinator voegt een nieuwe partner toe');

  // Blok toevoegen bij Elektricien Tom
  const tomCard = coord.locator('.partner-card', { hasText: 'Elektricien Tom (voorbeeld)' });
  await tomCard.locator('.add-block-form [name="day_of_week"]').selectOption('4');
  await tomCard.locator('.add-block-form [name="start_time"]').fill('13:00');
  await tomCard.locator('.add-block-form [name="end_time"]').fill('17:00');
  await tomCard.locator('.add-block-form [name="neighbourhood"]').fill('Berchem');
  await tomCard.locator('.add-block-form button').click();
  await tomCard.getByText('Donderdag 13:00–17:00').waitFor();
  ok(true, 'coördinator voegt een vrijwillig beschikbaarheidsblok toe (dag, uur, wijk)');

  // Partner bewerken
  await tomCard.locator('[data-editpartner]').click();
  await coord.locator('[data-savepartner] [name="name"]').fill('Elektricien Tom V. (voorbeeld)');
  await coord.locator('[data-savepartner] button:has-text("Bewaar")').click();
  await coord.locator('.partner-card', { hasText: 'Elektricien Tom V. (voorbeeld)' }).waitFor();
  ok(true, 'coördinator kan een partner bewerken');
  await shot(coord, '01-coordinator-partners');

  // 3) Planbord: controleer dat goedkeuringslimiet blijft gelden vóór bevestigingslink
  await coord.click('[data-page="bord"]');
  await coord.locator('.board').waitFor();
  await coord.locator('.kcard', { hasText: 'Mijn televisie' }).locator('[data-open]').click();
  await coord.locator('.drawer').waitFor();
  await coord.fill('#drForm [name="quote_amount"]', '85');
  await coord.click('#drForm button[type="submit"]');
  await coord.locator('#confApprovalWarn').waitFor();
  ok(await coord.locator('#mkConfBtn').isDisabled(), 'boven goedkeuringslimiet (€40) zonder familiegoedkeuring is bevestigingslink geblokkeerd');
  await shot(coord, '02-drawer-geblokkeerd-boven-limiet');
  await coord.click('#drClose');

  // 4) Bevestigingslink aanmaken voor "De kraan in de keuken lekt" (heeft 2 voorkeursmomenten)
  await coord.locator('.kcard', { hasText: 'De kraan in de keuken lekt' }).locator('[data-open]').click();
  await coord.locator('.drawer').waitFor();
  ok(await coord.locator('.pref-box').isVisible(), 'drawer toont de voorkeursmomenten van familie/oudere');
  await coord.selectOption('#confPartner', { label: 'Klusjesdienst Karel (voorbeeld) (Klusjes)' });
  ok(/Woensdag 09:00–13:00/.test(await coord.locator('#confPartnerBlocks').textContent()), 'drawer toont aangeboden beschikbaarheidsblok van de gekozen partner');
  await coord.fill('#confForm [name="slot1"]', '2026-12-23T09:30');
  await coord.fill('#confForm [name="slot2"]', '2026-12-24T10:00');
  await coord.click('#mkConfBtn');
  await coord.locator('#confLinkVal').waitFor();
  const link1 = await coord.locator('#confLinkVal').inputValue();
  ok(link1.includes('confirm='), 'bevestigingslink aangemaakt: ' + link1);
  await shot(coord, '03-drawer-bevestigingslink');
  await coord.click('#drClose');

  await coord.locator('.kcard', { hasText: 'De kraan in de keuken lekt' }).getByText('Wacht op partner: Klusjesdienst Karel').waitFor({ timeout: 5000 });
  ok(true, 'planbord toont badge “Wacht op partner”');
  await shot(coord, '04-bord-wacht-op-partner');

  // 5) Publieke bevestigingspagina openen ZONDER inloggen -> controleer minimale persoonsgegevens + weigeren
  const pub = await ctx.newPage();
  await pub.setViewportSize({ width: 520, height: 820 });
  pub.on('pageerror', (e) => errors.push('pub: ' + e.message));
  await pub.goto(link1);
  await pub.locator('#publicConfirmCard').waitFor();
  const pubText = await pub.locator('#publicConfirmCard').textContent();
  ok(pubText.includes('Borgerhout') && pubText.includes('kraan in de keuken'), 'publieke link toont wijk en korte opdrachtomschrijving zonder inloggen');
  ok(!pubText.includes('Maria') && !pubText.includes('Peeters'), 'publieke link toont geen naam van oudere/familie of adres');
  ok(/zonder sanctie/i.test(pubText), 'publieke link vermeldt vrijwilligheid en weigeren zonder sanctie');
  await shot(pub, '05-publieke-bevestigingspagina');

  // Weigeren
  await pub.click('#confRefuseToggle');
  await pub.fill('#confRefuseNote', 'Deze week volzet in Borgerhout');
  await pub.click('#confRefuseSend');
  await pub.locator('#confResult').waitFor();
  ok(/geweigerd/i.test(await pub.locator('#confResult').textContent()), 'partner kan vrijwillig weigeren');
  await shot(pub, '06-partner-geweigerd');

  // Coördinator ziet weigering op het bord (kaart blijft niet ingepland)
  await coord.locator('.kcol[data-col="offerte_gevraagd"] .kcard', { hasText: 'Partner geweigerd' }).waitFor({ timeout: 5000 });
  ok(true, 'planbord toont “Partner geweigerd” en houdt de kaart buiten Ingepland');

  // 6) Nieuwe link -> partner stelt ander moment voor
  await coord.locator('.kcard', { hasText: 'De kraan in de keuken lekt' }).locator('[data-open]').click();
  await coord.locator('#confForm').waitFor();
  await coord.fill('#confForm [name="slot1"]', '2026-12-23T09:30');
  await coord.click('#mkConfBtn');
  await coord.waitForTimeout(250);
  const link2 = await coord.locator('#confLinkVal').inputValue();
  await coord.click('#drClose');

  await pub.goto(link2);
  await pub.locator('#confAltToggle').click();
  await pub.fill('#confAltSlot', '2026-12-26T11:00');
  await pub.fill('#confAltNote', 'Vrijdag 11u past wel');
  await pub.click('#confAltSend');
  await pub.locator('#confResult').waitFor();
  ok(/Ander moment voorgesteld/i.test(await pub.locator('#confResult').textContent()), 'partner kan een ander moment voorstellen');
  await shot(pub, '07-partner-ander-moment');

  await coord.locator('.kcol[data-col="offerte_gevraagd"] .kcard', { hasText: 'Ander moment:' }).waitFor({ timeout: 5000 });
  ok(true, 'planbord toont “Ander moment” en wacht op coördinator');

  // 7) Nieuwe link -> partner accepteert + downloadt .ics-bestand -> bord verplaatst naar Ingepland
  await coord.locator('.kcard', { hasText: 'De kraan in de keuken lekt' }).locator('[data-open]').click();
  await coord.locator('#confForm').waitFor();
  await coord.fill('#confForm [name="slot1"]', '2026-12-23T09:30');
  await coord.fill('#confForm [name="slot2"]', '2026-12-26T11:00');
  await coord.click('#mkConfBtn');
  await coord.waitForTimeout(250);
  const link3 = await coord.locator('#confLinkVal').inputValue();
  await coord.click('#drClose');

  await pub.goto(link3);
  await pub.locator('input[name="confSlot"]').nth(1).check();
  await pub.click('#confAccept');
  await pub.locator('#confIcsBtn').waitFor();
  ok(/Opdracht geaccepteerd/i.test(await pub.locator('#confResult').textContent()), 'partner accepteert een voorgesteld moment');
  await shot(pub, '08-partner-geaccepteerd-ics');

  const [download] = await Promise.all([
    pub.waitForEvent('download'),
    pub.click('#confIcsBtn')
  ]);
  const icsPath = await download.path();
  const icsContent = await readFile(icsPath, 'utf8');
  ok(
    download.suggestedFilename().endsWith('.ics') &&
    icsContent.includes('BEGIN:VCALENDAR') &&
    icsContent.includes('BEGIN:VEVENT') &&
    icsContent.includes('DTSTART:') &&
    icsContent.includes('LOCATION:Borgerhout') &&
    icsContent.includes('END:VCALENDAR'),
    'na acceptatie genereert de knop een geldig .ics-agendabestand met wijk'
  );

  // Planbord toont kaart nu in Ingepland met badge Partner bevestigd
  await coord.locator('.kcol[data-col="ingepland"] .kcard', { hasText: 'De kraan in de keuken lekt' }).waitFor({ timeout: 5000 });
  ok(await coord.locator('.kcol[data-col="ingepland"] .kcard', { hasText: 'Partner bevestigd' }).isVisible(), 'na acceptatie springt de kaart op het planbord naar Ingepland met badge “Partner bevestigd”');
  await shot(coord, '09-bord-partner-bevestigd');

  ok(errors.length === 0, 'geen console/JS-fouten' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await pub.close();
  await coord.close();
} finally {
  await browser.close();
  server.close();
}

console.log('\n' + pass + ' geslaagd, ' + fail + ' mislukt (screenshots in ' + SHOTS + ')');
process.exit(fail ? 1 : 0);
