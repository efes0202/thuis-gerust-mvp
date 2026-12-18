// E2E: snelle demo-logins op het GEWONE inlogscherm (zonder ?mock=1).
// Supabase en de CDN worden onderschept, zodat er nooit een echte e-mail of aanvraag naar Supabase gaat.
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
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });

// nep-supabase-js: geen sessie, onthoudt of er een OTP-mail gevraagd werd
const FAKE_SB = `export function createClient() {
  return { auth: {
    getSession: async () => ({ data: { session: null } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithOtp: async ({ email }) => { window.__otpSent = (window.__otpSent || []).concat(email); return { data: {}, error: null }; },
    signOut: async () => ({ error: null })
  } };
}`;
const supaCalls = [];
async function newPage() {
  const ctx = await browser.newContext({ locale: 'nl-BE', timezoneId: 'Europe/Brussels' });
  await ctx.route(/cdn\.jsdelivr\.net/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FAKE_SB }));
  await ctx.route(/supabase\.co/, (r) => { supaCalls.push(r.request().method() + ' ' + r.request().url()); return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }); });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errors.push(e.message));
  await pg.setViewportSize({ width: 1100, height: 800 });
  return pg;
}
const errors = [];
const login = async (pg, email) => { await pg.fill('#email', email); await pg.click('text=Stuur mij een code'); };
const otpSent = (pg) => pg.evaluate(() => window.__otpSent || []);

try {
  // hint op het gewone inlogscherm
  const p = await newPage();
  await p.goto(BASE);
  await p.locator('#emailForm').waitFor();
  const hint = await p.locator('#demoEmails').textContent();
  ok(['team@team.be', 'familie@familie.be', 'klant@klant.be'].every((e) => hint.includes(e)), 'gewone inlogscherm toont de 3 demo-e-mails als hint');
  await p.screenshot({ path: path.join(SHOTS, 'demo-00-inloggen-hint.png') });

  const cases = [
    ['  TEAM@Team.be ', 'coordinator', '.sidebar, .board, #logout'],
    ['familie@familie.be', 'family', '#familyView'],
    ['klant@klant.be', 'senior', '#sosBtn']
  ];
  for (const [email, role, sel] of cases) {
    const pg = await newPage();
    await pg.goto(BASE);
    await pg.locator('#emailForm').waitFor();
    await login(pg, email);
    await pg.locator(sel).first().waitFor({ timeout: 8000 });
    const noCode = (await pg.locator('#codeForm').count()) === 0;
    const banner = await pg.locator('#demoBar').textContent().catch(() => '');
    const sent = await otpSent(pg);
    const body = await pg.locator('body').textContent();
    const roleOk = role === 'coordinator' ? /bord|Huishoudens|Facturatie/i.test(body)
      : role === 'family' ? (await pg.locator('#familyView').count()) === 1 && body.includes('Ingelogd als')
      : body.includes('Dag Maria');
    ok(noCode && sent.length === 0 && roleOk, email.trim() + ' → meteen ingelogd als ' + role + ', zonder code en zonder e-mail');
    ok(/fictieve/.test(banner) && /testmodus|Demo/.test(banner), email.trim() + ': banner “demo/testmodus met fictieve gegevens” zichtbaar');
    if (role === 'senior') {
      await pg.click('#sosBtn');
      const sos = await pg.locator('#sosOverlay').textContent();
      const first = await pg.locator('#sosOverlay a[href="tel:112"]').count();
      ok(first > 0 && /geen erkend personenalarm/i.test(await pg.locator('body').textContent()) , 'noodknop toont “Bel 112” en “geen erkend personenalarm” in demo');
      await pg.keyboard.press('Escape').catch(() => {});
      await pg.reload();
      await pg.locator('#sosBtn').waitFor();
    } else {
      await pg.reload();
      await pg.locator(sel).first().waitFor();
    }
    ok((await pg.locator('#demoBar').count()) === 1, email.trim() + ': demo-sessie blijft na herladen');
    await pg.screenshot({ path: path.join(SHOTS, 'demo-' + role + '.png') });

    // live sync tussen tabbladen in dezelfde context (gedeelde localStorage)
    if (role === 'family') {
      const tab2 = await pg.context().newPage();
      await tab2.goto(BASE);
      await tab2.locator('#emailForm').waitFor();
      await login(tab2, 'klant@klant.be');
      await tab2.locator('#sosBtn').waitFor();
      ok(true, 'tweede tabblad kan apart als oudere inloggen (sessie per tabblad)');
      await tab2.close();
    }

    const out = role === 'coordinator' ? pg.locator('.side-foot #logout') : pg.locator('#logout').first();
    await out.click();
    await pg.locator('#emailForm').waitFor({ timeout: 8000 });
    ok((await pg.locator('#demoBar').count()) === 0 && (await pg.locator('#demoEmails').count()) === 1 && !pg.url().includes('mock'), email.trim() + ': Uitloggen → terug naar het echte inlogscherm');
    await pg.reload();
    await pg.locator('#emailForm').waitFor();
    ok((await pg.locator('#demoBar').count()) === 0, email.trim() + ': na Uitloggen en herladen blijft het echte inlogscherm');

    // echte login vraagt nog steeds een code
    await login(pg, 'enio.finizola@gmail.com');
    await pg.locator('#codeForm').waitFor({ timeout: 8000 });
    ok((await otpSent(pg)).includes('enio.finizola@gmail.com'), 'echt adres blijft de gewone Supabase-codeflow volgen');
    await pg.context().close();
  }
  await p.context().close();

  // ?mock=1 blijft zoals voorheen
  const m = await newPage();
  await m.goto(BASE + '?mock=1&as=none');
  await m.locator('#emailForm').waitFor();
  ok((await m.locator('.demobar').count()) === 1 && (await m.locator('#demoEmails').count()) === 0, '?mock=1 toont nog steeds de testmodus-balk');
  await login(m, 'team@team.be');
  await m.locator('#codeForm').waitFor();
  ok(true, '?mock=1: demo-adres volgt daar de gewone testmodus-flow met code');
  ok(supaCalls.length === 0, 'geen enkele aanvraag naar Supabase tijdens de demo-logins' + (supaCalls.length ? ': ' + supaCalls.join(', ') : ''));
} catch (e) {
  fail++; console.log('  ✗ FOUT: ' + e.message.split('\n')[0]);
} finally {
  ok(errors.length === 0, 'geen JavaScript-fouten' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close(); server.close();
  console.log('\n' + pass + ' geslaagd, ' + fail + ' mislukt');
  process.exit(fail ? 1 : 0);
}
