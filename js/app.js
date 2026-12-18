// Thuis Gerust MVP – frontend zonder build-stap. Werkt met Supabase (config.js) of in testmodus (?mock=1).
import { STATUSES, STATUS_LABEL, STATUS_COLOR, CATEGORIES, CAT_LABEL, canMoveTo, needsApproval, isApproved,
  limitOf, eur, monthKey, monthStart, monthSpend, num } from './rules.js';

const cfg = window.THUIS_GERUST_CONFIG || {};
const params = new URLSearchParams(location.search);
const MOCK = params.has('mock');
const app = document.getElementById('app');
let api = null;
let stopLive = null;

// ---------- snelle demo-logins (om te tonen, zonder code) ----------
// Deze 3 adressen loggen op het gewone inlogscherm meteen in op de testmodus in deze browser (api-mock.js),
// met fictieve gegevens. Er gaat geen e-mail naar Supabase. De sessie staat per tabblad in sessionStorage tot "Uitloggen".
const DEMO_EMAILS = { 'team@team.be': 'coordinator', 'familie@familie.be': 'family', 'klant@klant.be': 'senior' };
const DEMO_KEY = 'thuis-gerust-demo-login';
let DEMO = null; // rol van de actieve demo-login ('coordinator' | 'family' | 'senior') of null
let realApi = null; // de echte Supabase-api, om na "Uitloggen" uit de demo terug te keren
const demoRoleFor = (email) => DEMO_EMAILS[String(email || '').trim().toLowerCase()] || null;
function readDemo() { try { const r = sessionStorage.getItem(DEMO_KEY); return ['coordinator', 'family', 'senior'].includes(r) ? r : null; } catch (e) { return null; } }
function writeDemo(role) { try { if (role) sessionStorage.setItem(DEMO_KEY, role); else sessionStorage.removeItem(DEMO_KEY); } catch (e) {} }
const S = { user: null, profile: null, data: null };
const ui = {
  senior: 'home', askCat: null, sent: null, famTab: 'overzicht', page: 'bord', drawer: null, month: monthKey(new Date()),
  loginStep: 'email', loginEmail: '', hhFilter: '', q: '', lastCode: null, sos: null, rec: null
};

// ---------- iconen (zelfde lijnstijl als de demo) ----------
const I = (d) => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
const SVG = {
  mic: I('<rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21M8.5 21h7"/>'),
  chat: I('<path d="M4 5h16v11H9l-5 4V5z"/>'),
  cal: I('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  bell: I('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
  phone: I('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'),
  back: I('<path d="M15 18l-6-6 6-6"/>'),
  check: I('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  alert: I('<path d="M12 3.5L21 19.5H3L12 3.5z"/><path d="M12 9.5v4.5M12 17h.01"/>'),
  home: I('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>'),
  laptop: I('<rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 19h20"/>'),
  scissors: I('<circle cx="6" cy="7" r="2.5"/><circle cx="6" cy="17" r="2.5"/><path d="M8 8.5L20 17M8 15.5L20 7"/>'),
  car: I('<path d="M4 16v-4l2-5h12l2 5v4"/><path d="M3 16h18v3H3z"/><circle cx="7" cy="19" r="1.2"/><circle cx="17" cy="19" r="1.2"/>'),
  sparkle: I('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/>'),
  bowl: I('<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M8 21h8"/>'),
  tool: I('<path d="M14.5 6.5a4 4 0 0 0-5 5L4 17v3h3l5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-2.5 2.5-2.5z"/>'),
  doc: I('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>'),
  chart: I('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  users: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>'),
  euro: I('<path d="M17 6.5A7 7 0 1 0 17 17.5"/><path d="M4 10.5h9M4 13.5h9"/>'),
  board: I('<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>'),
  play: I('<path d="M7 4.5v15l12-7.5z"/>'),
  stop: I('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  tablet: I('<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  out: I('<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/>')
};
const CAT_ICON = { IT: SVG.laptop, kapper: SVG.scissors, klusjes: SVG.tool, vervoer: SVG.car, poetsen: SVG.sparkle, maaltijd: SVG.bowl, administratie: SVG.doc, anders: SVG.chat };

// ---------- hulpjes ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAYS = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
function fmtDT(iso) { if (!iso) return ''; const d = new Date(iso); return DAYS[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function fmtMonth(key) { const [y, m] = key.split('-'); return MONTHS[Number(m) - 1] + ' ' + y; }
function shiftMonth(key, n) { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return monthKey(d); }
function toLocalInput(iso) { if (!iso) return ''; const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }
const initials = (n) => String(n || '?').trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
const hhById = (id) => (S.data?.households || []).find((h) => h.id === id);
const profName = (id) => (S.data?.profiles || []).find((p) => p.id === id)?.full_name || '';
let toastTimer;
function toast(msg, ms = 3200) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms); }
async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); await reload(); render(); return r ?? true; }
  catch (e) { console.error(e); toast(e.message || String(e), 5000); return null; }
}
const pill = (s) => '<span class="pill st-' + s + '">' + esc(STATUS_LABEL[s] || s) + '</span>';

// ---------- opstart ----------
async function boot() {
  if (MOCK) {
    const m = await import('./api-mock.js');
    api = m.createMockApi();
    const as = params.get('as');
    if (as) api.loginAs(as === 'none' ? null : (m.MOCK_USERS[as] || as));
    renderMockBar(m.MOCK_USERS);
  } else if (readDemo()) {
    await startDemo(readDemo(), false);
    return;
  } else if (!cfg.SUPABASE_URL || /JOUW-PROJECT/.test(cfg.SUPABASE_URL) || !cfg.SUPABASE_ANON_KEY || /JOUW-ANON-KEY/.test(cfg.SUPABASE_ANON_KEY)) {
    app.innerHTML = '<div class="center-card"><div class="login-card"><div class="login-brand"><span class="logo-dot"></span> Thuis Gerust</div>' +
      '<h1>Nog niet gekoppeld aan Supabase</h1><p>Vul <code>SUPABASE_URL</code> en <code>SUPABASE_ANON_KEY</code> in <code>config.js</code> in (zie README).</p>' +
      '<p><a class="dbtn" href="?mock=1">Open de testmodus met fictieve gegevens</a></p></div></div>';
    return;
  } else {
    try { const m = await import('./api-supabase.js'); api = realApi = await m.createSupabaseApi(cfg); }
    catch (e) { app.innerHTML = '<div class="center-card"><div class="login-card"><h1>Kan Supabase niet laden</h1><p>' + esc(e.message) + '</p></div></div>'; return; }
  }
  api.onAuth(() => { if (api === realApi || MOCK) refreshSession(); });
  await refreshSession();
}

// start de demo-backend voor een demo-login; fresh = net ingelogd (dan de rol kiezen), anders na herladen (sessie behouden)
async function startDemo(role, fresh) {
  const m = await import('./api-mock.js');
  api = m.createMockApi();
  DEMO = role;
  writeDemo(role);
  if (fresh || !api.getUser()) api.loginAs(m.MOCK_USERS[role]);
  Object.assign(ui, { senior: 'home', page: 'bord', famTab: 'overzicht', drawer: null, loginStep: 'email', loginEmail: '' });
  renderDemoBar();
  await refreshSession();
}

// "Uitloggen" in een demo-login: terug naar het echte inlogscherm (Supabase)
async function leaveDemo() {
  try { await api.signOut(); } catch (e) {}
  DEMO = null;
  writeDemo(null);
  document.getElementById('demoBar')?.remove();
  Object.assign(ui, { senior: 'home', page: 'bord', famTab: 'overzicht', drawer: null, loginStep: 'email', loginEmail: '', sos: null });
  if (realApi) { api = realApi; await refreshSession(); return; }
  if (!cfg.SUPABASE_URL || /JOUW-PROJECT/.test(cfg.SUPABASE_URL) || !cfg.SUPABASE_ANON_KEY || /JOUW-ANON-KEY/.test(cfg.SUPABASE_ANON_KEY)) { location.reload(); return; }
  try { const m = await import('./api-supabase.js'); api = realApi = await m.createSupabaseApi(cfg); }
  catch (e) { app.innerHTML = '<div class="center-card"><div class="login-card"><h1>Kan Supabase niet laden</h1><p>' + esc(e.message) + '</p></div></div>'; return; }
  api.onAuth(() => { if (api === realApi) refreshSession(); });
  await refreshSession();
}
async function logout() {
  if (DEMO) return leaveDemo();
  await api.signOut();
  await refreshSession();
}
function renderDemoBar() {
  if (document.getElementById('demoBar')) return;
  const bar = document.createElement('div');
  bar.id = 'demoBar';
  bar.innerHTML = '<div class="fictionbar demobar-demo">ⓘ Demo met fictieve voorbeeldgegevens in deze browser (testmodus). Er wordt niets echt verstuurd, behalve als je zelf op “Bel 112” drukt.' +
    ' <button type="button" class="linkbtn" id="demoLogout">Uitloggen</button></div>';
  document.body.insertBefore(bar, document.body.firstChild);
  bar.querySelector('#demoLogout').onclick = () => logout();
}

async function refreshSession() {
  S.user = api.getUser();
  S.profile = null; S.data = null; ui.lastCode = null;
  if (stopLive) { stopLive(); stopLive = null; }
  if (S.user) {
    try { S.profile = await api.loadProfile(); } catch (e) { toast(e.message, 5000); }
    if (S.profile) { await reload(); stopLive = api.subscribe(onLive); seenInit(); }
  }
  render();
}
async function reload() { if (S.profile) { try { S.data = await api.loadAll(S.profile); } catch (e) { toast(e.message, 5000); } } }

let liveTimer = null, pendingRender = false;
function onLive() {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(async () => { await reload(); announce(); safeRender(); }, 150);
}
function safeRender() {
  const a = document.activeElement;
  const typing = a && app.contains(a) && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['button', 'checkbox', 'radio'].includes(a.type)) || a.tagName === 'SELECT');
  renderBanner();
  if (typing || ui.rec?.state === 'recording' || ui.sos) {
    if (!pendingRender) { pendingRender = true; a?.addEventListener('blur', () => { pendingRender = false; setTimeout(render, 50); }, { once: true }); }
    return;
  }
  render();
}

// nieuwe meldingen tonen als toast (familie en coördinator)
const seenKey = () => 'tg-seen-' + (S.profile?.id || '');
function seenInit() { if (!localStorage.getItem(seenKey())) localStorage.setItem(seenKey(), new Date().toISOString()); ui.announced = new Set((S.data?.events || []).map((e) => e.id)); }
function announce() {
  if (!S.profile || S.profile.role === 'senior') return;
  const fresh = (S.data?.events || []).filter((e) => !ui.announced.has(e.id));
  fresh.forEach((e) => ui.announced.add(e.id));
  const mine = fresh.filter((e) => e.created_by !== S.profile.id);
  if (mine.length) toast(mine[0].message, 5000);
}
function unseenCount() { const since = localStorage.getItem(seenKey()) || ''; return (S.data?.events || []).filter((e) => e.created_at > since && e.created_by !== S.profile.id).length; }
function markSeen() { localStorage.setItem(seenKey(), new Date().toISOString()); }

// ---------- testmodus-balk ----------
function renderMockBar(U) {
  const bar = document.createElement('div');
  bar.innerHTML = '<div class="demobar" role="navigation" aria-label="Testgebruiker kiezen"><div class="demobar-brand"><span class="logo-dot" aria-hidden="true"></span><span>Thuis Gerust</span><span class="vtag">MVP · testmodus</span></div>' +
    '<div class="segmented" role="group" aria-label="Testgebruiker">' +
    [['senior', 'Oudere (tablet)'], ['family', 'Familie'], ['coordinator', 'Coördinator'], ['none', 'Uitgelogd']].map(([k, l]) => '<button class="viewbtn" data-as="' + k + '">' + l + '</button>').join('') +
    '</div><button class="resetbtn" id="mockReset" title="Testgegevens opnieuw instellen">↺ Reset</button></div>' +
    '<div class="fictionbar">ⓘ Testmodus met fictieve voorbeeldgegevens in deze browser. Er wordt niets echt verstuurd, behalve als je zelf op “Bel 112” drukt.</div>';
  document.body.insertBefore(bar, document.body.firstChild);
  bar.querySelectorAll('[data-as]').forEach((b) => b.onclick = async () => { api.loginAs(b.dataset.as === 'none' ? null : U[b.dataset.as]); Object.assign(ui, { senior: 'home', page: 'bord', famTab: 'overzicht', drawer: null }); await refreshSession(); });
  bar.querySelector('#mockReset').onclick = async () => { if (confirm('Alle testgegevens terugzetten?')) { api.resetMock(); await refreshSession(); toast('Testgegevens teruggezet'); } };
}
function syncMockBar() {
  if (!MOCK) return;
  const role = S.profile?.role || (S.user ? '' : 'none');
  document.querySelectorAll('[data-as]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.as === role)));
}

// ---------- weergave ----------
function render() {
  syncMockBar();
  document.body.classList.toggle('team-mode', S.profile?.role === 'coordinator');
  renderBanner();
  if (!S.user) return renderLogin();
  if (!S.profile) return renderNoProfile();
  if (S.profile.role === 'senior') return renderSenior();
  if (S.profile.role === 'family') return renderFamily();
  if (S.profile.role === 'coordinator') return renderCoord();
  return renderNoProfile('Voor partners is er in deze MVP nog geen eigen scherm. Je krijgt opdrachten via de coördinator.');
}

// noodmelding-banner voor familie en coördinator (los van de rest, zodat hij altijd meteen verschijnt)
function renderBanner() {
  const el = document.getElementById('liveBanner');
  const role = S.profile?.role;
  const active = (S.data?.emergencies || []).filter((e) => e.status === 'actief');
  if (!role || role === 'senior' || !active.length) { el.innerHTML = ''; el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = active.map((e) => {
    const h = hhById(e.household_id);
    return '<div class="em-banner" role="alert"><span class="em-ico">' + SVG.alert + '</span><div class="em-txt"><b>Noodknop ingedrukt bij ' + esc(h?.senior_name || '') + '</b> · ' + esc(fmtDT(e.created_at)) +
      (role === 'coordinator' ? ' · ' + esc(h?.name || '') + '<br><span>Ter info: de familie is verwittigd. Thuis Gerust is geen hulpdienst en geen erkend personenalarm. Bij twijfel: bel 112.</span>'
        : '<br><span>Bel ' + esc(h?.senior_name || 'je naaste') + ' of ga langs. Bij gevaar: bel meteen 112. Thuis Gerust is geen erkend personenalarm.</span>') +
      '</div><a class="em-112" href="tel:112">' + SVG.phone + ' Bel 112</a><button class="em-done" data-emdone="' + e.id + '">Afgehandeld</button></div>';
  }).join('');
  el.querySelectorAll('[data-emdone]').forEach((b) => b.onclick = () => act(() => api.setEmergencyStatus(b.dataset.emdone, 'afgehandeld'), 'Noodmelding afgehandeld'));
}

// ---------- inloggen ----------
function renderLogin() {
  const demoHint = MOCK ? '' : '<p class="fine mockhint demohint" id="demoEmails">Om te tonen, zonder code: <b>team@team.be</b> (team) · <b>familie@familie.be</b> (familie) · <b>klant@klant.be</b> (oudere).</p>';
  const hint = MOCK ? '<p class="fine mockhint">Testmodus: e-mail <b>an@voorbeeld.test</b> (familie) of <b>sara@voorbeeld.test</b> (coördinator), code <b>' + api.MOCK_OTP + '</b>. Koppelcode tablet: <b>' + api.MOCK_PAIR_CODE + '</b>.</p>' : '';
  app.innerHTML = '<div class="center-card"><div class="login-card">' +
    '<div class="login-brand"><span class="logo-dot" aria-hidden="true"></span> Thuis Gerust</div>' +
    '<h1>Welkom</h1><p class="muted">Voor familie en het team: log in met je e-mailadres. Je krijgt een code of link, geen wachtwoord.</p>' +
    (ui.loginStep === 'email'
      ? '<form id="emailForm" class="stack"><label class="fld"><span>E-mailadres</span><input id="email" type="email" autocomplete="email" required value="' + esc(ui.loginEmail) + '" placeholder="naam@voorbeeld.be"></label><button class="dbtn" type="submit">Stuur mij een code</button></form>' + demoHint
      : '<form id="codeForm" class="stack"><p>We stuurden een e-mail naar <b>' + esc(ui.loginEmail) + '</b>. Klik op de link in de mail, of typ hier de code.</p><label class="fld"><span>Code uit de e-mail</span><input id="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required placeholder="123456"></label><button class="dbtn" type="submit">Inloggen</button><button class="dbtn ghost" type="button" id="otherEmail">Ander e-mailadres</button></form>') +
    '<div class="or"><span>of</span></div>' +
    '<h2 class="h-tab">' + SVG.tablet + ' Tablet van een oudere koppelen</h2><p class="muted">Typ de koppelcode die de coördinator of familie aanmaakte. De tablet blijft daarna ingelogd: de oudere typt nooit een wachtwoord.</p>' +
    '<form id="pairForm" class="stack"><label class="fld"><span>Koppelcode</span><input id="pairCode" autocapitalize="characters" autocomplete="off" required placeholder="ABCD-EFGH"></label><button class="dbtn secondary" type="submit">Koppel deze tablet</button></form>' +
    hint + '</div></div>';
  const ef = document.getElementById('emailForm');
  if (ef) ef.onsubmit = async (e) => { e.preventDefault(); ui.loginEmail = document.getElementById('email').value.trim(); const demoRole = MOCK ? null : demoRoleFor(ui.loginEmail); if (demoRole) { await startDemo(demoRole, true); return; } try { await api.sendOtp(ui.loginEmail); ui.loginStep = 'code'; renderLogin(); toast('E-mail verstuurd'); } catch (err) { toast(err.message, 5000); } };
  const cf = document.getElementById('codeForm');
  if (cf) {
    cf.onsubmit = async (e) => { e.preventDefault(); try { await api.verifyOtp(ui.loginEmail, document.getElementById('otp').value.trim()); ui.loginStep = 'email'; await refreshSession(); } catch (err) { toast(err.message, 5000); } };
    document.getElementById('otherEmail').onclick = () => { ui.loginStep = 'email'; renderLogin(); };
  }
  document.getElementById('pairForm').onsubmit = async (e) => { e.preventDefault(); try { await api.pairTablet(document.getElementById('pairCode').value); await refreshSession(); toast('Tablet gekoppeld'); } catch (err) { toast(err.message, 5000); } };
}

function renderNoProfile(msg) {
  app.innerHTML = '<div class="center-card"><div class="login-card"><div class="login-brand"><span class="logo-dot"></span> Thuis Gerust</div><h1>Je account is nog niet gekoppeld</h1>' +
    '<p>' + esc(msg || 'Je bent ingelogd als ' + (S.user?.email || 'onbekend') + ', maar er is (nog) geen uitnodiging voor dit adres. Vraag de coördinator om je uit te nodigen met dit e-mailadres en log daarna opnieuw in.') + '</p>' +
    '<button class="dbtn ghost" id="logout">Uitloggen</button></div></div>';
  document.getElementById('logout').onclick = () => logout();
}

// ================= OUDERE =================
function renderSenior() {
  const p = S.profile, d = S.data || {};
  const mine = (d.requests || []);
  const open = mine.filter((r) => !['klaar', 'doorverwezen'].includes(r.status));
  let inner = '';
  if (ui.senior === 'ask') inner = seniorAsk();
  else if (ui.senior === 'voice') inner = seniorVoice();
  else if (ui.senior === 'mine') inner = subHead('Mijn vragen') + (mine.length ? '<div class="s-card">' + mine.map((r) => '<div class="req-item"><div class="req-text">' + esc(r.text || 'Spraakbericht') + '</div><div class="req-meta">' + pill(r.status) + ' ' + esc(CAT_LABEL[r.category]) + (r.scheduled_at && r.status === 'ingepland' ? ' · ' + esc(fmtDT(r.scheduled_at)) : '') + (r.partner_name && r.status === 'ingepland' ? ' · ' + esc(r.partner_name) : '') + '</div></div>').join('') + '</div>' : '<p class="s-lead">Je hebt nog geen vragen gesteld.</p>');
  else if (ui.senior === 'msgs') inner = subHead('Berichten') + '<div class="s-card">' + ((d.events || []).slice(0, 30).map((e) => '<div class="req-item"><div class="req-text">' + esc(e.message) + '</div><div class="req-meta">' + esc(fmtDT(e.created_at)) + '</div></div>').join('') || '<p>Nog geen berichten.</p>') + '</div>';
  else if (ui.senior === 'sent') inner = '<div class="sent-box anim"><div class="sent-ico">' + SVG.check + '</div><h1 class="s-title">Je vraag is verstuurd</h1><p class="s-lead">We nemen contact met je op. Je familie ziet je vraag ook.</p><button class="big-btn primary" data-go="home">Terug naar start</button></div>';
  else inner = '<div class="s-top"><span class="s-brand"><span class="logo-dot"></span> Thuis Gerust</span>' + (DEMO ? '<button class="linkbtn" id="logout">Uitloggen</button>' : '') + '<span class="avatar">' + esc(initials(p.full_name)) + '</span></div>' +
    '<div class="greet anim"><p class="hello">Dag ' + esc(p.full_name) + '</p><p class="ask">Waarmee kunnen we helpen?</p></div>' +
    '<div class="tiles anim">' +
    '<button class="tile primary" data-go="voice"><span class="ico">' + SVG.mic + '</span><span><span class="t-title">Spreek je vraag in</span><span class="t-sub">Druk en praat</span></span></button>' +
    '<button class="tile" data-go="ask"><span class="ico">' + SVG.chat + '</span><span><span class="t-title">Typ een vraag</span><span class="t-sub">Kies wat je nodig hebt</span></span></button>' +
    '<button class="tile" data-go="mine"><span class="ico">' + SVG.cal + '</span>' + (open.length ? '<span class="badge">' + open.length + '</span>' : '') + '<span><span class="t-title">Mijn vragen</span><span class="t-sub">Wat is gepland?</span></span></button>' +
    '<button class="tile" data-go="msgs"><span class="ico">' + SVG.bell + '</span><span><span class="t-title">Berichten</span><span class="t-sub">Nieuws van familie en team</span></span></button>' +
    '</div>';
  app.innerHTML = '<div class="senior-stage"><div class="phone"><div class="phone-screen senior" id="phoneScreen">' + inner + '</div>' +
    '<div class="sos-bar"><button class="sos-btn" id="sosBtn" aria-label="Noodknop: hulp nodig"><span class="sos-ico" aria-hidden="true">' + SVG.bell + '</span><span class="sos-txt"><b>HULP / Noodknop</b><span>Tik hier als je hulp nodig hebt</span></span></button>' +
    '<p class="sos-note">Geen erkend personenalarm · bij gevaar: bel 112</p></div></div></div>' + (ui.sos ? sosOverlay() : '');
  app.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { stopRec(); ui.senior = b.dataset.go; ui.askCat = null; render(); });
  const slo = document.getElementById('logout'); if (slo) slo.onclick = () => logout();
  document.getElementById('sosBtn').onclick = () => { ui.sos = { phase: 'count', left: 5 }; render(); startSosCountdown(); };
  if (ui.sos) bindSos();
  if (ui.senior === 'ask') bindAsk();
  if (ui.senior === 'voice') bindVoice();
}
const subHead = (t) => '<div class="s-head"><button class="back" data-go="home">' + SVG.back + ' Terug</button></div><h1 class="s-title">' + esc(t) + '</h1>';

function seniorAsk() {
  const cats = ['IT', 'kapper', 'klusjes', 'vervoer', 'poetsen', 'anders'];
  return subHead('Wat heb je nodig?') + '<div class="cat-grid">' + cats.map((c) => '<button class="cat-btn' + (ui.askCat === c ? ' on' : '') + '" data-cat="' + c + '" aria-pressed="' + (ui.askCat === c) + '"><span class="ico">' + CAT_ICON[c] + '</span>' + esc(CAT_LABEL[c]) + '</button>').join('') + '</div>' +
    '<label class="big-fld"><span>Vertel kort wat er is</span><textarea id="askText" rows="3" maxlength="2000" placeholder="Bijvoorbeeld: mijn printer drukt niet meer af"></textarea></label>' +
    '<button class="big-btn primary" id="askSend">Verstuur mijn vraag</button>';
}
function bindAsk() {
  app.querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => { ui.askCat = b.dataset.cat; app.querySelectorAll('[data-cat]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); });
  document.getElementById('askSend').onclick = async (e) => {
    const text = document.getElementById('askText').value.trim();
    if (!text && !ui.askCat) return toast('Kies wat je nodig hebt of typ je vraag');
    e.target.disabled = true;
    const r = await act(() => api.createRequest({ household_id: S.profile.household_id, category: ui.askCat || 'anders', text: text || ('Vraag: ' + CAT_LABEL[ui.askCat]) }));
    if (r) { ui.senior = 'sent'; render(); } else e.target.disabled = false;
  };
}

// spraakbericht opnemen (MediaRecorder) en opladen
function seniorVoice() {
  const r = ui.rec || { state: 'idle' };
  const supported = !!(navigator.mediaDevices && window.MediaRecorder);
  if (!supported) return subHead('Spreek je vraag in') + '<p class="s-lead">Opnemen werkt niet op dit toestel. Gebruik “Typ een vraag”.</p>';
  return subHead('Spreek je vraag in') + '<div class="rec-box">' +
    (r.state === 'recording'
      ? '<button class="rec-btn on" id="recStop" aria-label="Stop opname">' + SVG.stop + '</button><p class="rec-lbl">Ik luister… <b id="recTime">0:00</b></p><p class="s-lead">Druk op het vierkant als je klaar bent.</p>'
      : r.state === 'done'
        ? '<audio controls src="' + r.url + '" class="rec-audio"></audio><button class="big-btn primary" id="recSend">Verstuur bericht</button><button class="big-btn ghost" id="recAgain">Opnieuw opnemen</button>'
        : '<button class="rec-btn" id="recStart" aria-label="Start opname">' + SVG.mic + '</button><p class="rec-lbl">Druk op de microfoon en vertel je vraag</p>') +
    '</div>';
}
function bindVoice() {
  const s = document.getElementById('recStart'), st = document.getElementById('recStop'), send = document.getElementById('recSend'), again = document.getElementById('recAgain');
  if (s) s.onclick = startRec;
  if (st) st.onclick = () => ui.rec?.mr?.stop();
  if (again) again.onclick = () => { ui.rec = null; render(); };
  if (send) send.onclick = async () => {
    send.disabled = true;
    const r = await act(() => api.createRequest({ household_id: S.profile.household_id, category: 'anders', text: null, audio: ui.rec.blob }));
    if (r) { ui.rec = null; ui.senior = 'sent'; render(); } else send.disabled = false;
  };
}
async function startRec() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    ui.rec = { state: 'recording', mr, started: Date.now() };
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = () => {
      stream.getTracks().forEach((t) => t.stop()); clearInterval(ui.rec?.timer);
      const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
      ui.rec = { state: 'done', blob, url: URL.createObjectURL(blob) }; render();
    };
    mr.start();
    render();
    ui.rec.timer = setInterval(() => {
      const sec = Math.floor((Date.now() - ui.rec.started) / 1000); const el = document.getElementById('recTime');
      if (el) el.textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      if (sec >= 120) mr.stop();
    }, 250);
  } catch (e) { toast('Geen toegang tot de microfoon. Typ je vraag of vraag hulp aan je familie.', 5000); }
}
function stopRec() { if (ui.rec?.state === 'recording') { ui.rec.mr.onstop = null; ui.rec.mr.stop(); clearInterval(ui.rec.timer); } ui.rec = null; }

// noodknop: altijd eerst "Bel 112", daarna in-app melding aan familie + coördinator
function sosOverlay() {
  const s = ui.sos;
  return '<div class="overlay-screen" id="sosOverlay" role="dialog" aria-modal="true" aria-label="Noodknop"><div class="overlay-inner">' +
    '<h1>Hulp nodig?</h1><p>Is het dringend of gevaarlijk? Bel dan meteen 112.</p>' +
    '<a class="big-112" id="call112" href="tel:112"><span class="row">' + SVG.phone + ' Bel 112</span><small>dringende medische hulp, brandweer of politie</small></a>' +
    '<p class="no-call">Kan deze tablet niet bellen? Bel 112 met je gsm of vaste telefoon.</p>' +
    (s.phase === 'count'
      ? '<div class="sos-count"><p>Je familie en de coördinator krijgen over <b id="sosLeft">' + s.left + '</b> seconden een melding in de app.</p><button class="big-btn primary" id="sosNow">Verwittig nu mijn familie</button><button class="big-btn ghost" id="sosCancel">Annuleer, per ongeluk gedrukt</button></div>'
      : s.phase === 'sending' ? '<div class="sos-count"><p>Bezig met verwittigen…</p></div>'
        : s.phase === 'error' ? '<div class="sos-count err"><p><b>De melding kon niet verstuurd worden.</b> Bel zelf je familie of 112.</p><button class="big-btn primary" id="sosNow">Probeer opnieuw</button><button class="big-btn ghost" id="sosClose">Sluiten</button></div>'
          : '<div class="notified"><p><b>' + SVG.check + ' Je familie en de coördinator zijn verwittigd in de app.</b></p><p>Blijf rustig. Bel 112 als het dringend is.</p><button class="big-btn ghost" id="sosFalse">Het was per ongeluk (vals alarm)</button><button class="big-btn soft" id="sosClose">Sluiten</button></div>') +
    '<p class="disclaimer"><span class="d-ico">' + SVG.alert + '</span> Thuis Gerust is <strong>geen erkend personenalarm</strong> en geen hulpdienst. Wij komen niet ter plaatse. Bij gevaar: bel altijd 112.</p>' +
    '</div></div>';
}
function startSosCountdown() {
  clearInterval(ui.sosTimer);
  ui.sosTimer = setInterval(() => {
    if (!ui.sos || ui.sos.phase !== 'count') return clearInterval(ui.sosTimer);
    ui.sos.left -= 1; const el = document.getElementById('sosLeft'); if (el) el.textContent = ui.sos.left;
    if (ui.sos.left <= 0) { clearInterval(ui.sosTimer); sendSos(); }
  }, 1000);
}
async function sendSos() {
  clearInterval(ui.sosTimer);
  ui.sos = { phase: 'sending' }; render();
  try { const e = await api.triggerEmergency(S.profile.household_id); ui.sos = { phase: 'sent', id: e.id }; }
  catch (err) { console.error(err); ui.sos = { phase: 'error' }; }
  render();
}
function bindSos() {
  const $ = (id) => document.getElementById(id);
  if ($('sosNow')) $('sosNow').onclick = sendSos;
  if ($('sosCancel')) $('sosCancel').onclick = () => { clearInterval(ui.sosTimer); ui.sos = null; render(); toast('Geannuleerd. Er werd niemand verwittigd.'); };
  if ($('sosClose')) $('sosClose').onclick = async () => { ui.sos = null; await reload(); render(); };
  if ($('sosFalse')) $('sosFalse').onclick = async () => { const id = ui.sos.id; ui.sos = null; await act(() => api.setEmergencyStatus(id, 'vals_alarm'), 'Gemeld als vals alarm. Je familie ziet dit ook.'); };
}

// ================= FAMILIE =================
function renderFamily() {
  const p = S.profile, d = S.data, h = hhById(p.household_id) || {};
  const reqs = d.requests;
  const pending = reqs.filter((r) => r.status === 'wacht_op_goedkeuring' && !isApproved(r));
  const unseen = unseenCount();
  const tabs = [['overzicht', 'Overzicht'], ['uitgaven', 'Uitgaven'], ['meldingen', 'Meldingen' + (unseen ? ' (' + unseen + ')' : '')], ['tablet', 'Tablet']];
  let body = '';
  if (ui.famTab === 'uitgaven') body = famSpend(h);
  else if (ui.famTab === 'meldingen') body = '<section class="f-card"><h2><span class="h-ico">' + SVG.bell + '</span> Meldingen</h2>' + eventList(d.events) + '</section>';
  else if (ui.famTab === 'tablet') body = famTablet(h);
  else {
    const sp = monthSpend(reqs, h.id, monthKey(new Date()));
    body = '<div class="f-grid"><div class="f-col">' +
      '<section class="f-card" id="approvals"><h2><span class="h-ico">' + SVG.check + '</span> Wacht op jouw goedkeuring <span class="cnt">' + pending.length + '</span></h2>' +
      (pending.length ? pending.map((r) => '<div class="appr" data-req="' + r.id + '"><div><b>' + esc(r.text || 'Spraakbericht') + '</b><br><span class="muted">' + esc(CAT_LABEL[r.category]) + (r.partner_name ? ' · ' + esc(r.partner_name) : '') + ' · <b>' + eur(r.quote_amount) + '</b> (boven je limiet van ' + eur(limitOf(h)) + ')' + (r.quote_note ? '<br>' + esc(r.quote_note) : '') + '</span></div>' +
        '<div class="appr-btns"><button class="dbtn small" data-approve="' + r.id + '">Goedkeuren</button><button class="dbtn small ghost" data-refuse="' + r.id + '">Weigeren</button></div></div>').join('')
        : '<p class="muted">Niets te keuren. Diensten tot ' + eur(limitOf(h)) + ' worden zonder goedkeuring ingepland.</p>') + '</section>' +
      '<section class="f-card"><h2><span class="h-ico">' + SVG.cal + '</span> Vragen van ' + esc(h.senior_name) + ' <span class="cnt">' + reqs.length + '</span></h2>' +
      (reqs.map((r) => '<div class="req-row"><span class="ri c-' + esc(r.category) + '" aria-hidden="true">' + CAT_ICON[r.category] + '</span><span class="rt"><b>' + esc(r.text || 'Spraakbericht') + '</b><span>' + esc(CAT_LABEL[r.category]) + ' · ' + esc(fmtDT(r.created_at)) +
        (r.partner_name ? ' · ' + esc(r.partner_name) : '') + (r.scheduled_at ? ' · gepland ' + esc(fmtDT(r.scheduled_at)) : '') + (num(r.quote_amount) !== null ? ' · ' + eur(r.quote_amount) : '') +
        (r.status === 'wacht_op_goedkeuring' && isApproved(r) ? ' · goedgekeurd, wordt ingepland' : '') + '</span></span>' + pill(r.status) + '</div>').join('') || '<p class="muted">Nog geen vragen.</p>') + '</section>' +
      '<section class="f-card"><h2><span class="h-ico">' + SVG.chat + '</span> Nieuwe vraag namens ' + esc(h.senior_name) + '</h2><div class="stack"><select id="famCat" aria-label="Categorie">' + CATEGORIES.map((c) => '<option value="' + c + '">' + esc(CAT_LABEL[c]) + '</option>').join('') + '</select><textarea id="famText" rows="2" maxlength="2000" placeholder="Bijvoorbeeld: de kraan in de badkamer lekt"></textarea><button class="dbtn" id="famSend">Verstuur vraag</button></div></section>' +
      '</div><div class="f-col">' + budgetCard(h, sp, monthKey(new Date())) +
      '<section class="f-card"><h2><span class="h-ico">' + SVG.bell + '</span> Laatste meldingen</h2>' + eventList(d.events.slice(0, 6)) + '</section></div></div>';
  }
  app.innerHTML = '<div class="fam" id="familyView"><div class="page-head"><div><h1>' + esc(h.senior_name ? 'Thuis Gerust · ' + h.senior_name : 'Thuis Gerust') + '</h1><p>Ingelogd als <strong>' + esc(p.full_name) + '</strong> · ' + esc(h.name || '') + (h.neighbourhood ? ' · ' + esc(h.neighbourhood) : '') + '</p></div><button class="dbtn ghost small" id="logout">' + SVG.out + ' Uitloggen</button></div>' +
    '<div class="fam-tabs" role="tablist">' + tabs.map(([k, l]) => '<button role="tab" aria-selected="' + (ui.famTab === k) + '" data-tab="' + k + '">' + esc(l) + '</button>').join('') + '</div>' + body + '</div>';
  app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { ui.famTab = b.dataset.tab; if (ui.famTab === 'meldingen') markSeen(); render(); });
  document.getElementById('logout').onclick = () => logout();
  app.querySelectorAll('[data-approve]').forEach((b) => b.onclick = () => { b.disabled = true; act(() => api.decide(b.dataset.approve, 'goedgekeurd'), 'Goedgekeurd. Het team kan dit nu inplannen.'); });
  app.querySelectorAll('[data-refuse]').forEach((b) => b.onclick = () => { const c = prompt('Waarom niet? (optioneel)') ?? null; if (c === null) return; act(() => api.decide(b.dataset.refuse, 'geweigerd', c), 'Geweigerd. Het team zoekt een ander voorstel.'); });
  const fs = document.getElementById('famSend');
  if (fs) fs.onclick = async () => { const t = document.getElementById('famText').value.trim(); if (!t) return toast('Typ eerst de vraag'); fs.disabled = true; await act(() => api.createRequest({ household_id: h.id, category: document.getElementById('famCat').value, text: t }), 'Vraag verstuurd naar het team'); };
  bindBudget(h); bindTablet(h);
  if (ui.famTab === 'uitgaven') { document.getElementById('mPrev').onclick = () => { ui.month = shiftMonth(ui.month, -1); render(); }; document.getElementById('mNext').onclick = () => { ui.month = shiftMonth(ui.month, 1); render(); }; }
}
function budgetCard(h, sp, key) {
  const b = num(h.monthly_budget) || 0, pct = b ? Math.min(100, Math.round(sp.total / b * 100)) : 0;
  const level = sp.total > b ? 'over' : sp.total > b * 0.8 ? 'near' : '';
  return '<section class="f-card budget ' + level + '" id="budget"><div class="b-top"><div><div class="lbl">Uitgaven ' + esc(fmtMonth(key)) + '</div><div class="b-amt"><b>' + eur(sp.total) + '</b> <span>van ' + eur(b) + ' budget</span></div></div></div>' +
    '<div class="b-bar"><span style="width:' + pct + '%"></span></div>' +
    '<p class="b-msg">' + (level === 'over' ? 'Boven het maandbudget.' : level === 'near' ? 'Bijna aan het maandbudget.' : 'Binnen het budget.') + ' Ingeplande en afgewerkte diensten tellen mee.</p>' +
    '<div class="b-edit"><label class="num-in">Maandbudget € <input id="budgetIn" type="number" min="0" step="5" value="' + esc(b) + '"></label><button class="dbtn small secondary" id="budgetSave">Bewaar</button></div></section>';
}
function bindBudget(h) { const s = document.getElementById('budgetSave'); if (s) s.onclick = () => act(() => api.setBudget(h.id, Number(document.getElementById('budgetIn').value)), 'Budget bewaard'); }
function famSpend(h) {
  const sp = monthSpend(S.data.requests, h.id, ui.month);
  const bill = S.data.billing.find((x) => x.household_id === h.id && String(x.month).slice(0, 7) === ui.month);
  return '<div class="month-nav"><button class="dbtn ghost small" id="mPrev">‹</button><b>' + esc(fmtMonth(ui.month)) + '</b><button class="dbtn ghost small" id="mNext">›</button></div>' +
    '<div class="f-grid"><div class="f-col"><section class="f-card"><h2><span class="h-ico">' + SVG.chart + '</span> Per dienst</h2>' +
    (sp.items.length ? '<table class="tbl"><thead><tr><th>Datum</th><th>Dienst · partner</th><th class="r">Prijs</th></tr></thead><tbody>' + sp.items.map((r) => '<tr><td>' + esc(fmtDT(r.scheduled_at || r.created_at)) + '</td><td>' + esc(CAT_LABEL[r.category]) + (r.partner_name ? ' · ' + esc(r.partner_name) : '') + '<br><span class="muted">' + esc(r.text || 'Spraakbericht') + '</span></td><td class="r">' + eur(r.quote_amount) + '</td></tr>').join('') + '</tbody><tfoot><tr><td colspan="2">Totaal</td><td class="r">' + eur(sp.total) + '</td></tr></tfoot></table>' : '<p class="muted">Geen diensten in deze maand.</p>') +
    '</section></div><div class="f-col">' + budgetCard(h, sp, ui.month) +
    '<section class="f-card" id="bill"><h2><span class="h-ico">' + SVG.euro + '</span> Maandfactuur</h2>' +
    (bill ? '<p>Bedrag: <b>' + eur(bill.total_amount) + '</b> · status: <b>' + esc(bill.status) + '</b></p>' + (bill.payment_link && bill.status !== 'betaald' ? '<a class="dbtn" id="payLink" href="' + esc(bill.payment_link) + '" target="_blank" rel="noopener">Betaal via Mollie</a>' : '') + (bill.note ? '<p class="muted">' + esc(bill.note) + '</p>' : '')
      : '<p class="muted">Nog geen factuur voor deze maand. Je krijgt één factuur per maand met een betaallink.</p>') + '</section></div></div>';
}
function famTablet(h) {
  const seniors = S.data.profiles.filter((x) => x.role === 'senior');
  return '<section class="f-card"><h2><span class="h-ico">' + SVG.tablet + '</span> Tablet van ' + esc(h.senior_name) + ' koppelen</h2>' +
    '<p>Maak een koppelcode en typ die op de tablet bij “Tablet van een oudere koppelen”. De code werkt één keer en is 48 uur geldig. Daarna blijft de tablet ingelogd.</p>' +
    (ui.lastCode ? '<div class="code-box" id="codeBox">' + esc(ui.lastCode.slice(0, 4) + '-' + ui.lastCode.slice(4)) + '</div>' : '') +
    '<button class="dbtn" id="mkCode">Maak koppelcode</button><p class="muted">Gekoppelde toestellen: ' + seniors.length + '. Een toestel ontkoppelen kan de coördinator.</p></section>';
}
function bindTablet(h) { const b = document.getElementById('mkCode'); if (b) b.onclick = async () => { const c = await act(() => api.createPairingCode(h.id)); if (c) { ui.lastCode = c; render(); } }; }
function eventList(evs) {
  return (evs || []).length ? '<ul class="ev-list">' + evs.map((e) => '<li class="ev k-' + esc(e.kind) + '"><span class="ev-msg">' + esc(e.message) + '</span><span class="ev-t">' + esc(fmtDT(e.created_at)) + (S.profile.role === 'coordinator' && e.household_id ? ' · ' + esc(hhById(e.household_id)?.senior_name || '') : '') + (e.audience === 'team' ? ' · intern' : '') + '</span></li>').join('') + '</ul>' : '<p class="muted">Nog geen meldingen.</p>';
}

// ================= COÖRDINATOR =================
function renderCoord() {
  const p = S.profile, d = S.data;
  const open = d.requests.filter((r) => r.status === 'nieuw').length;
  const nav = [['bord', SVG.board, 'Planbord', open], ['huishoudens', SVG.users, 'Huishoudens', d.households.length], ['facturatie', SVG.euro, 'Facturatie', ''], ['meldingen', SVG.bell, 'Meldingen', unseenCount() || '']];
  let main = '';
  if (ui.page === 'huishoudens') main = coordHouseholds();
  else if (ui.page === 'facturatie') main = coordBilling();
  else if (ui.page === 'meldingen') main = '<div class="topbar"><h1>Meldingen</h1></div><div class="tcontent"><section class="f-card"><div class="stack row"><select id="noteHh" aria-label="Huishouden">' + d.households.map((h) => '<option value="' + h.id + '">' + esc(h.senior_name + ' · ' + h.name) + '</option>').join('') + '</select><input id="noteTxt" maxlength="500" placeholder="Interne notitie (alleen zichtbaar voor het team)"><button class="dbtn small" id="noteAdd">Notitie</button></div>' + eventList(d.events) + '</section></div>';
  else main = coordBoard();
  app.innerHTML = '<div class="team" id="teamView"><aside class="side" aria-label="Navigatie"><div class="s-logo"><span class="logo-dot"></span><span>Thuis Gerust<small>' + esc(d.org?.name || 'Coördinatie') + '</small></span></div><div class="nav-lbl">Werk</div>' +
    nav.map(([k, ic, l, n]) => '<button class="nav-item' + (ui.page === k ? ' active' : '') + '" data-page="' + k + '">' + ic + ' ' + l + (n !== '' ? ' <span class="n">' + n + '</span>' : '') + '</button>').join('') +
    '<div class="spacer"></div><div class="side-foot">' + esc(p.full_name) + '<br><button class="linkbtn" id="logout">Uitloggen</button></div></aside>' +
    '<div class="tmain">' + main + '</div></div>' + (ui.drawer ? drawer() : '');
  app.querySelectorAll('[data-page]').forEach((b) => b.onclick = () => { ui.page = b.dataset.page; ui.drawer = null; if (ui.page === 'meldingen') markSeen(); render(); });
  document.getElementById('logout').onclick = () => logout();
  if (ui.page === 'bord') bindBoard();
  if (ui.page === 'huishoudens') bindHouseholds();
  if (ui.page === 'facturatie') bindBilling();
  if (ui.page === 'meldingen') document.getElementById('noteAdd').onclick = () => { const t = document.getElementById('noteTxt').value.trim(); if (t) act(() => api.addNote(S.profile.organisation_id, document.getElementById('noteHh').value, t), 'Notitie bewaard'); };
  if (ui.drawer) bindDrawer();
}

function filteredReqs() {
  const q = ui.q.toLowerCase();
  return S.data.requests.filter((r) => (!ui.hhFilter || r.household_id === ui.hhFilter) &&
    (!q || ((r.text || '') + ' ' + (hhById(r.household_id)?.senior_name || '') + ' ' + (r.partner_name || '')).toLowerCase().includes(q)));
}
function coordBoard() {
  const d = S.data, list = filteredReqs();
  const cnt = (s) => d.requests.filter((r) => r.status === s).length;
  const weekEnd = Date.now() + 7 * 864e5;
  const thisWeek = d.requests.filter((r) => r.status === 'ingepland' && r.scheduled_at && new Date(r.scheduled_at).getTime() < weekEnd).length;
  return '<div class="topbar"><h1>Planbord</h1><label class="search"><input id="q" type="search" placeholder="Zoek op naam, vraag of partner…" value="' + esc(ui.q) + '" aria-label="Zoeken"></label>' +
    '<select class="flt' + (ui.hhFilter ? ' active' : '') + '" id="hhFilter" aria-label="Filter op huishouden"><option value="">Alle huishoudens</option>' + d.households.map((h) => '<option value="' + h.id + '"' + (ui.hhFilter === h.id ? ' selected' : '') + '>' + esc(h.senior_name + ' · ' + (h.neighbourhood || h.name)) + '</option>').join('') + '</select></div>' +
    '<div class="tcontent"><div class="stats">' +
    '<div class="stat"><span class="lbl"><span class="dot" style="background:' + STATUS_COLOR.nieuw + '"></span>Nieuwe vragen</span><span class="val" id="statNew">' + cnt('nieuw') + '</span><span class="hint">nog te bekijken</span></div>' +
    '<div class="stat"><span class="lbl"><span class="dot" style="background:' + STATUS_COLOR.wacht_op_goedkeuring + '"></span>Wacht op familie</span><span class="val">' + cnt('wacht_op_goedkeuring') + '</span><span class="hint">goedkeuring boven de limiet</span></div>' +
    '<div class="stat"><span class="lbl"><span class="dot" style="background:' + STATUS_COLOR.ingepland + '"></span>Ingepland (7 dagen)</span><span class="val">' + thisWeek + '</span><span class="hint">' + cnt('ingepland') + ' ingepland in totaal</span></div>' +
    '<div class="stat"><span class="lbl"><span class="dot" style="background:#c4161c"></span>Noodmeldingen actief</span><span class="val">' + d.emergencies.filter((e) => e.status === 'actief').length + '</span><span class="hint">familie wordt altijd verwittigd</span></div></div>' +
    '<div class="board-wrap"><div class="board cols6">' + STATUSES.map((c) => {
      const cards = list.filter((r) => r.status === c);
      return '<section class="kcol" data-col="' + c + '" aria-label="' + esc(STATUS_LABEL[c]) + '"><div class="kcol-head"><span class="kd" style="background:' + STATUS_COLOR[c] + '"></span>' + esc(STATUS_LABEL[c]) + ' <span class="n">' + cards.length + '</span></div>' +
        (cards.length ? cards.map(card).join('') : '<div class="kempty">Sleep een kaart hierheen</div>') + '</section>';
    }).join('') + '</div></div></div>';
}
function card(r) {
  const h = hhById(r.household_id) || {};
  const sug = r.ai_suggestion;
  const showSug = sug && sug.category && sug.category !== r.category;
  let badge = '';
  if (needsApproval(r, h)) badge = isApproved(r) ? '<span class="tag ok">Goedgekeurd ' + eur(r.approved_amount) + '</span>' : '<span class="tag wait">Boven limiet: goedkeuring nodig</span>';
  return '<article class="kcard" draggable="true" data-id="' + r.id + '" tabindex="0">' +
    '<div class="kc-top"><span class="chip c-' + esc(r.category) + '">' + CAT_ICON[r.category] + ' ' + esc(CAT_LABEL[r.category]) + '</span>' + (r.audio_path ? '<span class="chip-src">' + SVG.mic + ' spraak</span>' : '') + (r.is_example ? '<span class="chip-src">voorbeeld</span>' : '') + '</div>' +
    '<div class="kc-text">' + esc(r.text || 'Spraakbericht – nog te beluisteren') + '</div>' +
    (showSug ? '<div class="chip-src sug">' + SVG.sparkle + ' Voorstel: ' + esc(CAT_LABEL[sug.category]) + ' (' + esc(sug.method) + ')</div>' : '') +
    (sug?.urgent ? '<div class="tag urgent">mogelijk dringend</div>' : '') +
    '<div class="kc-foot"><span class="kc-who"><b>' + esc(h.senior_name || '') + '</b><span>· ' + esc(h.neighbourhood || '') + '</span></span>' + (num(r.quote_amount) !== null ? '<b class="amt">' + eur(r.quote_amount) + '</b>' : '') + '</div>' +
    (r.partner_name || r.scheduled_at ? '<div class="kc-due">' + SVG.cal + ' ' + esc([r.partner_name, r.scheduled_at ? fmtDT(r.scheduled_at) : ''].filter(Boolean).join(' · ')) + '</div>' : '') + badge +
    '<div class="kc-actions"><select data-move="' + r.id + '" aria-label="Verplaats naar"><option value="">Verplaats naar…</option>' + STATUSES.filter((s) => s !== r.status).map((s) => '<option value="' + s + '">' + esc(STATUS_LABEL[s]) + '</option>').join('') + '</select><button class="mv next" data-open="' + r.id + '">Open</button></div></article>';
}
async function tryMove(id, to) {
  const r = S.data.requests.find((x) => x.id === id); if (!r || r.status === to) return;
  const chk = canMoveTo(r, to, hhById(r.household_id));
  if (!chk.ok) { toast(chk.reason, 5000); render(); return; }
  await act(() => api.updateRequest(id, { status: to }), 'Verplaatst naar “' + STATUS_LABEL[to] + '”');
}
function bindBoard() {
  const q = document.getElementById('q');
  q.oninput = () => { ui.q = q.value; const pos = q.selectionStart; render(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(pos, pos); };
  document.getElementById('hhFilter').onchange = (e) => { ui.hhFilter = e.target.value; render(); };
  app.querySelectorAll('[data-open]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); ui.drawer = b.dataset.open; render(); });
  app.querySelectorAll('.kcard').forEach((c) => {
    c.ondblclick = () => { ui.drawer = c.dataset.id; render(); };
    c.onkeydown = (e) => { if (e.key === 'Enter' && e.target === c) { ui.drawer = c.dataset.id; render(); } };
    c.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', c.dataset.id); c.classList.add('dragging'); });
    c.addEventListener('dragend', () => { c.classList.remove('dragging'); app.querySelectorAll('.kcol.dragover').forEach((x) => x.classList.remove('dragover')); });
  });
  app.querySelectorAll('[data-move]').forEach((s) => s.onchange = () => { if (s.value) tryMove(s.dataset.move, s.value); });
  app.querySelectorAll('.kcol').forEach((col) => {
    col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('dragover'); });
    col.addEventListener('dragleave', () => col.classList.remove('dragover'));
    col.addEventListener('drop', (e) => { e.preventDefault(); col.classList.remove('dragover'); tryMove(e.dataTransfer.getData('text/plain'), col.dataset.col); });
  });
}

function drawer() {
  const r = S.data.requests.find((x) => x.id === ui.drawer);
  if (!r) { ui.drawer = null; return ''; }
  const h = hhById(r.household_id) || {};
  const sug = r.ai_suggestion;
  const appr = S.data.approvals.filter((a) => a.request_id === r.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const need = needsApproval(r, h);
  return '<div class="drawer-bg" id="drawerBg"></div><aside class="drawer" role="dialog" aria-label="Aanvraag"><div class="dr-head"><div><b>' + esc(h.senior_name) + '</b> · ' + esc(h.name) + '<br><span class="muted">Gevraagd ' + esc(fmtDT(r.created_at)) + (r.created_by ? ' door ' + esc(profName(r.created_by) || 'onbekend') : '') + '</span></div><button class="dbtn ghost small" id="drClose" aria-label="Sluiten">✕</button></div>' +
    '<div class="dr-body">' + pill(r.status) +
    '<p class="dr-text">' + esc(r.text || '(geen tekst – spraakbericht)') + '</p>' +
    (r.audio_path ? '<div class="dr-audio" id="drAudio"><span class="muted">Spraakbericht laden…</span></div>' : '') +
    '<div class="sug-box"><div class="sug-h">' + SVG.sparkle + ' Intake-voorstel</div>' +
    (sug ? '<p><b>' + esc(CAT_LABEL[sug.category] || sug.category) + '</b> · ' + esc(sug.method === 'ai' ? 'AI' : sug.method) + (sug.summary ? '<br><span class="muted">' + esc(sug.summary) + '</span>' : '') + (sug.transcript ? '<br><i>“' + esc(sug.transcript) + '”</i>' : '') + (sug.notes?.length ? '<br><span class="tag wait">' + esc(sug.notes.join(' · ')) + '</span>' : '') + '</p>' +
      (sug.category !== r.category ? '<button class="dbtn small" id="sugTake">Neem categorie over</button> ' : '<span class="tag ok">Categorie bevestigd</span> ')
      : '<p class="muted">Nog geen voorstel.</p>') + '<button class="dbtn small ghost" id="sugRun">Opnieuw analyseren</button></div>' +
    '<form id="drForm" class="dr-form">' +
    '<label class="fld"><span>Categorie</span><select name="category">' + CATEGORIES.map((c) => '<option value="' + c + '"' + (c === r.category ? ' selected' : '') + '>' + esc(CAT_LABEL[c]) + '</option>').join('') + '</select></label>' +
    '<label class="fld"><span>Offertebedrag (€)</span><input name="quote_amount" type="number" min="0" step="0.01" value="' + esc(r.quote_amount ?? '') + '" placeholder="bv. 65"></label>' +
    '<label class="fld"><span>Toelichting offerte</span><input name="quote_note" maxlength="500" value="' + esc(r.quote_note ?? '') + '" placeholder="bv. 1 uur werk + onderdelen"></label>' +
    '<label class="fld"><span>Partner</span><input name="partner_name" maxlength="80" value="' + esc(r.partner_name ?? '') + '" placeholder="Naam van de partner"></label>' +
    '<label class="fld"><span>Datum en uur</span><input name="scheduled_at" type="datetime-local" value="' + esc(toLocalInput(r.scheduled_at)) + '"></label>' +
    '<p class="muted">Limiet voor goedkeuring door de familie: ' + eur(limitOf(h)) + '. ' + (need ? (isApproved(r) ? '<b class="okc">Goedgekeurd door familie.</b>' : '<b class="warnc">Dit bedrag vraagt goedkeuring van de familie.</b>') : 'Onder de limiet: meteen inplanbaar.') + '</p>' +
    '<button class="dbtn" type="submit">Bewaar</button></form>' +
    '<div class="dr-actions">' +
    (need && !isApproved(r) && r.status !== 'wacht_op_goedkeuring' ? '<button class="dbtn secondary" data-to="wacht_op_goedkeuring">Vraag goedkeuring familie</button>' : '') +
    (r.status === 'nieuw' ? '<button class="dbtn ghost" data-to="offerte_gevraagd">Offerte vragen</button>' : '') +
    (r.status !== 'ingepland' ? '<button class="dbtn secondary" data-to="ingepland">Inplannen</button>' : '') +
    (r.status === 'ingepland' ? '<button class="dbtn secondary" data-to="klaar">Klaar</button>' : '') +
    (r.status !== 'doorverwezen' ? '<button class="dbtn ghost" data-to="doorverwezen">Doorverwijzen</button>' : '') + '</div>' +
    '<h3>Goedkeuringen</h3>' + (appr.length ? '<ul class="ev-list">' + appr.map((a) => '<li class="ev"><span class="ev-msg">' + esc(profName(a.decided_by) || 'Familie') + ': ' + esc(a.decision) + ' (' + eur(a.amount) + ')' + (a.comment ? ' – ' + esc(a.comment) : '') + '</span><span class="ev-t">' + esc(fmtDT(a.created_at)) + '</span></li>').join('') + '</ul>' : '<p class="muted">Nog geen.</p>') +
    '</div></aside>';
}
function bindDrawer() {
  const r = S.data.requests.find((x) => x.id === ui.drawer); if (!r) return;
  const close = () => { ui.drawer = null; render(); };
  document.getElementById('drClose').onclick = close; document.getElementById('drawerBg').onclick = close;
  const f = document.getElementById('drForm');
  f.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const patch = { category: fd.get('category'), quote_amount: fd.get('quote_amount') === '' ? null : Number(fd.get('quote_amount')), quote_note: fd.get('quote_note') || null, partner_name: fd.get('partner_name') || null, scheduled_at: fd.get('scheduled_at') ? new Date(fd.get('scheduled_at')).toISOString() : null };
    act(() => api.updateRequest(r.id, patch), 'Bewaard');
  };
  app.querySelectorAll('.dr-actions [data-to]').forEach((b) => b.onclick = () => tryMove(r.id, b.dataset.to));
  const take = document.getElementById('sugTake'); if (take) take.onclick = () => act(() => api.updateRequest(r.id, { category: r.ai_suggestion.category }), 'Categorie bevestigd');
  document.getElementById('sugRun').onclick = () => act(() => api.runIntake(r.id), 'Opnieuw geanalyseerd');
  if (r.audio_path) api.audioUrl(r.audio_path).then((u) => { const el = document.getElementById('drAudio'); if (el) el.innerHTML = u ? '<audio controls src="' + esc(u) + '"></audio>' : '<span class="muted">Audio niet beschikbaar</span>'; }).catch(() => {});
}

function coordHouseholds() {
  const d = S.data;
  return '<div class="topbar"><h1>Huishoudens</h1></div><div class="tcontent">' +
    '<section class="f-card"><h2>Nieuw huishouden</h2><form id="newHh" class="grid-form"><input name="name" required maxlength="120" placeholder="Naam, bv. Familie Peeters"><input name="senior_name" required maxlength="80" placeholder="Voornaam oudere"><input name="neighbourhood" maxlength="80" placeholder="Wijk (geen adres)"><input name="monthly_budget" type="number" min="0" value="150" aria-label="Maandbudget"><input name="approval_limit" type="number" min="0" value="40" aria-label="Goedkeuringslimiet"><button class="dbtn" type="submit">Toevoegen</button></form><p class="fine">Bewaar zo weinig mogelijk: geen adres, geen medische info. Alleen wat nodig is om te plannen.</p></section>' +
    (ui.lastCode ? '<section class="f-card"><h2>Koppelcode voor ' + esc(hhById(ui.lastCode.hh)?.senior_name || '') + '</h2><div class="code-box" id="codeBox">' + esc(ui.lastCode.code.slice(0, 4) + '-' + ui.lastCode.code.slice(4)) + '</div><p class="muted">Typ deze code op de tablet bij “Tablet van een oudere koppelen”. Eén keer bruikbaar, 48 uur geldig.</p></section>' : '') +
    d.households.map((h) => {
      const members = d.profiles.filter((p) => p.household_id === h.id);
      const invs = d.invitations.filter((i) => i.household_id === h.id && !i.accepted_at);
      const codes = d.codes.filter((c) => c.household_id === h.id && !c.used_at && new Date(c.expires_at) > new Date());
      return '<section class="f-card hh" data-hh="' + h.id + '"><h2>' + esc(h.senior_name) + ' · ' + esc(h.name) + ' <span class="cnt">' + esc(h.neighbourhood || '') + '</span></h2>' +
        '<div class="hh-grid"><div><h3>Leden</h3><ul class="plain">' + (members.map((m) => '<li>' + esc(m.full_name) + ' <span class="muted">· ' + esc({ senior: 'oudere (tablet)', family: 'familie', coordinator: 'coördinator', partner: 'partner' }[m.role]) + (m.email ? ' · ' + esc(m.email) : '') + '</span>' + (m.role === 'senior' ? ' <button class="linkbtn" data-unpair="' + m.id + '">Ontkoppel</button>' : '') + '</li>').join('') || '<li class="muted">Nog niemand</li>') + '</ul>' +
        (invs.length ? '<h3>Open uitnodigingen</h3><ul class="plain">' + invs.map((i) => '<li>' + esc(i.full_name) + ' · ' + esc(i.email) + ' <button class="linkbtn" data-delinv="' + i.id + '">Intrekken</button></li>').join('') + '</ul>' : '') +
        (codes.length ? '<p class="muted">Actieve koppelcodes: ' + codes.map((c) => esc(c.code)).join(', ') + '</p>' : '') + '</div>' +
        '<div><h3>Familielid uitnodigen</h3><form class="stack inv-form" data-invhh="' + h.id + '"><input name="full_name" required maxlength="80" placeholder="Naam"><input name="email" type="email" required placeholder="e-mailadres"><button class="dbtn small" type="submit">Uitnodigen</button></form><p class="fine">Daarna logt die persoon in met dat e-mailadres (code of link). Er wordt geen aparte uitnodigingsmail gestuurd: laat het zelf weten.</p>' +
        '<button class="dbtn small secondary" data-code="' + h.id + '">' + SVG.tablet + ' Maak koppelcode tablet</button>' +
        '<h3>Instellingen</h3><div class="stack row"><label class="num-in">Budget € <input type="number" min="0" data-budget="' + h.id + '" value="' + esc(h.monthly_budget) + '"></label><label class="num-in">Limiet € <input type="number" min="0" data-limit="' + h.id + '" value="' + esc(h.approval_limit) + '"></label><button class="dbtn small ghost" data-savehh="' + h.id + '">Bewaar</button></div></div></div></section>';
    }).join('') +
    '<section class="f-card"><h2>Coördinator uitnodigen</h2><form id="invCoord" class="grid-form"><input name="full_name" required maxlength="80" placeholder="Naam"><input name="email" type="email" required placeholder="e-mailadres"><button class="dbtn small" type="submit">Uitnodigen</button></form></section></div>';
}
function bindHouseholds() {
  document.getElementById('newHh').onsubmit = (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); fd.monthly_budget = Number(fd.monthly_budget); fd.approval_limit = Number(fd.approval_limit); if (!fd.neighbourhood) delete fd.neighbourhood; fd.organisation_id = S.profile.organisation_id; act(() => api.createHousehold(fd), 'Huishouden toegevoegd'); };
  app.querySelectorAll('.inv-form').forEach((f) => f.onsubmit = (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(f)); act(() => api.invite({ household_id: f.dataset.invhh, organisation_id: S.profile.organisation_id, role: 'family', full_name: fd.full_name, email: fd.email.trim().toLowerCase() }), 'Uitnodiging klaar. Laat ' + fd.full_name + ' inloggen met ' + fd.email + '.'); });
  document.getElementById('invCoord').onsubmit = (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); act(() => api.invite({ household_id: null, organisation_id: S.profile.organisation_id, role: 'coordinator', full_name: fd.full_name, email: fd.email.trim().toLowerCase() }), 'Coördinator uitgenodigd'); };
  app.querySelectorAll('[data-code]').forEach((b) => b.onclick = async () => { const c = await act(() => api.createPairingCode(b.dataset.code)); if (c) { ui.lastCode = { hh: b.dataset.code, code: c }; render(); } });
  app.querySelectorAll('[data-unpair]').forEach((b) => b.onclick = () => { if (confirm('Dit toestel ontkoppelen? Het moet daarna opnieuw gekoppeld worden.')) act(() => api.removeProfile(b.dataset.unpair), 'Tablet ontkoppeld'); });
  app.querySelectorAll('[data-delinv]').forEach((b) => b.onclick = () => act(() => api.deleteInvitation(b.dataset.delinv), 'Uitnodiging ingetrokken'));
  app.querySelectorAll('[data-savehh]').forEach((b) => b.onclick = () => { const id = b.dataset.savehh; act(() => api.updateHousehold(id, { monthly_budget: Number(app.querySelector('[data-budget="' + id + '"]').value), approval_limit: Number(app.querySelector('[data-limit="' + id + '"]').value) }), 'Bewaard'); });
}

function coordBilling() {
  const d = S.data;
  return '<div class="topbar"><h1>Facturatie</h1><div class="month-nav"><button class="dbtn ghost small" id="mPrev">‹</button><b>' + esc(fmtMonth(ui.month)) + '</b><button class="dbtn ghost small" id="mNext">›</button></div></div><div class="tcontent">' +
    '<section class="f-card"><p class="fine">Manueel: maak per huishouden een betaallink in je Mollie-dashboard en plak die hier. Er is geen koppeling met de Mollie-API. De familie ziet het bedrag en de knop “Betaal via Mollie”.</p>' +
    '<table class="tbl bill-tbl"><thead><tr><th>Huishouden</th><th class="r">Diensten</th><th>Factuurbedrag €</th><th>Mollie-betaallink</th><th>Status</th><th></th></tr></thead><tbody>' +
    d.households.map((h) => {
      const sp = monthSpend(d.requests, h.id, ui.month);
      const b = d.billing.find((x) => x.household_id === h.id && String(x.month).slice(0, 7) === ui.month) || {};
      return '<tr data-billhh="' + h.id + '"><td><b>' + esc(h.senior_name) + '</b><br><span class="muted">' + esc(h.name) + '</span></td><td class="r">' + eur(sp.total) + '<br><span class="muted">' + sp.items.length + ' diensten</span></td>' +
        '<td><input type="number" min="0" step="0.01" data-f="total_amount" value="' + esc(b.total_amount ?? sp.total) + '"></td><td><input type="url" data-f="payment_link" placeholder="https://payment-links.mollie.com/…" value="' + esc(b.payment_link ?? '') + '"></td>' +
        '<td><select data-f="status">' + ['open', 'verstuurd', 'betaald'].map((s) => '<option' + ((b.status || 'open') === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></td><td><button class="dbtn small" data-savebill="' + h.id + '">Bewaar</button></td></tr>';
    }).join('') + '</tbody></table></section></div>';
}
function bindBilling() {
  document.getElementById('mPrev').onclick = () => { ui.month = shiftMonth(ui.month, -1); render(); };
  document.getElementById('mNext').onclick = () => { ui.month = shiftMonth(ui.month, 1); render(); };
  app.querySelectorAll('[data-savebill]').forEach((b) => b.onclick = () => {
    const tr = b.closest('tr'); const v = (f) => tr.querySelector('[data-f="' + f + '"]').value.trim();
    act(() => api.saveBilling({ household_id: b.dataset.savebill, organisation_id: S.profile.organisation_id, month: monthStart(ui.month), total_amount: v('total_amount') === '' ? null : Number(v('total_amount')), payment_link: v('payment_link') || null, status: v('status') }), 'Factuur bewaard');
  });
}

boot();
