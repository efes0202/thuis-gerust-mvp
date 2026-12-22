// Testmodus (?mock=1): alles in deze browser (localStorage), met FICTIEVE voorbeeldgegevens.
// Bootst dezelfde regels na als de database-triggers en RLS, zodat je de flows kan doorklikken zonder Supabase.
// Meerdere tabbladen zien elkaars wijzigingen "live" via het storage-event.
import { categorize, canMoveTo, canRequestPartnerConfirmation, STATUS_LABEL, CAT_LABEL, eur, num, monthKey } from './rules.js';

const KEY = 'thuis-gerust-mvp-mock-v2';
const SESSION = 'thuis-gerust-mvp-mock-user';
export const MOCK_OTP = '123456';
export const MOCK_PAIR_CODE = 'KOPPEL23';
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const days = (n) => new Date(Date.now() + n * 864e5).toISOString();
const dayAt = (n, h, m = 0) => { const d = new Date(Date.now() + n * 864e5); d.setHours(h, m, 0, 0); return d.toISOString(); };

export const MOCK_USERS = {
  senior: 'u-senior-maria', family: 'u-family-an', coordinator: 'u-coord-sara', familyB: 'u-family-bert'
};

function defaultPartners(ORG) {
  const PN = 'p-nadia', PK = 'p-karel', PY = 'p-youssef';
  return {
    partners: [
      { id: PN, organisation_id: ORG, name: 'Kapper Nadia (voorbeeld)', category: 'kapper', contact_note: 'WhatsApp (fictief)', notes: 'Zelfstandig kapper aan huis, eigen materiaal.', active: true, created_at: now(), updated_at: now() },
      { id: PK, organisation_id: ORG, name: 'Klusjesdienst Karel (voorbeeld)', category: 'klusjes', contact_note: 'Gsm / WhatsApp (fictief)', notes: 'Kleine herstellingen, eigen gereedschap.', active: true, created_at: now(), updated_at: now() },
      { id: PY, organisation_id: ORG, name: 'IT-hulp Youssef (voorbeeld)', category: 'IT', contact_note: 'E-mail (fictief)', notes: 'Hulp bij gsm, tablet, printer en wifi.', active: true, created_at: now(), updated_at: now() }
    ],
    partner_availability_blocks: [
      { id: 'blk-1', partner_id: PN, organisation_id: ORG, day_of_week: 2, start_time: '09:00', end_time: '12:00', neighbourhood: 'Borgerhout', note: 'Vrijwillig wijkblok', created_at: now() },
      { id: 'blk-2', partner_id: PN, organisation_id: ORG, day_of_week: 4, start_time: '13:30', end_time: '16:30', neighbourhood: 'Deurne', note: 'Vrijwillig wijkblok', created_at: now() },
      { id: 'blk-3', partner_id: PK, organisation_id: ORG, day_of_week: 3, start_time: '09:00', end_time: '13:00', neighbourhood: 'Borgerhout', note: 'Vrijwillig beschikbaar', created_at: now() },
      { id: 'blk-4', partner_id: PY, organisation_id: ORG, day_of_week: 5, start_time: '10:00', end_time: '12:30', neighbourhood: 'Deurne', note: 'Op aanvraag', created_at: now() }
    ],
    partner_confirmations: []
  };
}

function seed() {
  const ORG = 'org-voorbeeld', HA = 'hh-maria', HB = 'hh-jozef';
  const P = (id, role, household_id, full_name, email) => ({ id, organisation_id: ORG, household_id, role, full_name, email, created_at: now() });
  const R = (o) => Object.assign({ id: uid(), organisation_id: ORG, created_by: null, audio_path: null, ai_suggestion: null, quote_amount: null, quote_note: null,
    partner_name: null, partner_id: null, scheduled_at: null, preferred_slots: [], preferred_note: null, cancelled_at: null, approved_amount: null, approved_at: null, is_example: true, created_at: now(), updated_at: now() }, o);
  const pSeed = defaultPartners(ORG);
  const db = {
    users: {
      [MOCK_USERS.coordinator]: { id: MOCK_USERS.coordinator, email: 'sara@voorbeeld.test' },
      [MOCK_USERS.family]: { id: MOCK_USERS.family, email: 'an@voorbeeld.test' },
      [MOCK_USERS.familyB]: { id: MOCK_USERS.familyB, email: 'bert@voorbeeld.test' },
      [MOCK_USERS.senior]: { id: MOCK_USERS.senior, email: null, is_anonymous: true }
    },
    organisations: [{ id: ORG, name: 'Thuis Gerust Antwerpen (voorbeeld)', created_at: now() }],
    households: [
      { id: HA, organisation_id: ORG, name: 'Familie Voorbeeld-Peeters (fictief)', senior_name: 'Maria', neighbourhood: 'Borgerhout', monthly_budget: 150, approval_limit: 40, created_at: now() },
      { id: HB, organisation_id: ORG, name: 'Familie Voorbeeld-Janssens (fictief)', senior_name: 'Jozef', neighbourhood: 'Deurne', monthly_budget: 120, approval_limit: 40, created_at: now() }
    ],
    profiles: [
      P(MOCK_USERS.coordinator, 'coordinator', null, 'Sara (coördinator, fictief)', 'sara@voorbeeld.test'),
      P(MOCK_USERS.family, 'family', HA, 'An (dochter, fictief)', 'an@voorbeeld.test'),
      P(MOCK_USERS.familyB, 'family', HB, 'Bert (zoon, fictief)', 'bert@voorbeeld.test'),
      P(MOCK_USERS.senior, 'senior', HA, 'Maria', null)
    ],
    invitations: [{ id: uid(), organisation_id: ORG, household_id: HB, email: 'nieuw@voorbeeld.test', role: 'family', full_name: 'Nieuw familielid (fictief)', created_at: now(), accepted_at: null }],
    pairing_codes: [{ code: MOCK_PAIR_CODE, household_id: HB, organisation_id: ORG, created_at: now(), expires_at: days(30), used_at: null }],
    requests: [
      R({ id: 'req-seed-kapper', household_id: HA, category: 'kapper', text: '[VOORBEELD] Graag de kapper aan huis volgende week.', quote_note: '[VOORBEELD] Knippen aan huis, ongeveer 45 minuten.', status: 'ingepland', quote_amount: 28, partner_name: 'Kapper Nadia (voorbeeld)', partner_id: 'p-nadia', scheduled_at: dayAt(3, 10, 30), created_at: dayAt(-4, 10, 0) }),
      R({ id: 'req-seed-sifon', household_id: HA, category: 'klusjes', text: '[VOORBEELD] Lekkende sifon onder de gootsteen herstellen.', status: 'wacht_op_goedkeuring', quote_amount: 65, quote_note: '1 uur werk + nieuwe sifon (voorbeeld)', partner_name: 'Klusjesdienst Karel (voorbeeld)', partner_id: 'p-karel', created_at: dayAt(-1, 14, 15) }),
      R({ id: 'req-seed-kraan', household_id: HA, category: 'klusjes', text: '[VOORBEELD] De kraan in de keuken lekt.', status: 'offerte_gevraagd', preferred_slots: [{ start: dayAt(2, 10, 0) }, { start: dayAt(4, 14, 0) }], created_at: dayAt(-1, 9, 30) }),
      R({ id: 'req-seed-vervoer', household_id: HA, category: 'vervoer', text: '[VOORBEELD] Vervoer naar de dokter.', status: 'klaar', quote_amount: 12, partner_name: 'Minder Mobielen Centrale (voorbeeld)', scheduled_at: dayAt(-2, 11, 0), created_at: dayAt(-6, 9, 0) }),
      R({ id: 'req-seed-poetsen', household_id: HA, category: 'poetsen', text: '[VOORBEELD] Poetsen van de woonkamer.', status: 'klaar', quote_amount: 36, partner_name: 'Poetsdienst Voorbeeld (fictief)', scheduled_at: dayAt(-5, 9, 0), created_at: dayAt(-8, 9, 0) }),
      R({ id: 'req-seed-tv', household_id: HB, category: 'IT', text: '[VOORBEELD] Mijn televisie vindt geen zenders meer.', status: 'nieuw', created_at: dayAt(0, 9, 15), ai_suggestion: { category: 'IT', method: 'trefwoorden', confidence: 0.6, notes: [] } })
    ],
    partners: pSeed.partners,
    partner_availability_blocks: pSeed.partner_availability_blocks,
    partner_confirmations: pSeed.partner_confirmations,
    approvals: [], events: [], emergency_events: [], monthly_billing: [{
      id: 'bill-seed-maria', household_id: HA, organisation_id: ORG, month: monthKey(new Date()) + '-01',
      total_amount: 76, payment_link: null, status: 'open',
      note: '[VOORBEELD] Voorbeeldfactuur, geen echte betaling.', updated_at: now()
    }]
  };
  db.events.push(
    { id: uid(), organisation_id: ORG, household_id: HA, request_id: 'req-seed-sifon', kind: 'goedkeuring_nodig', audience: 'all', message: 'Goedkeuring nodig: [VOORBEELD] Lekkende sifon onder de gootsteen herstellen. – € 65', created_by: MOCK_USERS.coordinator, created_at: dayAt(-1, 14, 30) },
    { id: 'ev-seed-kapper', organisation_id: ORG, household_id: HA, request_id: 'req-seed-kapper', kind: 'bericht', audience: 'all', message: '[VOORBEELD] Bericht van team: Kapper Nadia komt langs om 10:30. De prijs is € 28.', created_by: MOCK_USERS.coordinator, created_at: dayAt(-3, 16, 0) },
    { id: uid(), organisation_id: ORG, household_id: HA, request_id: null, kind: 'info', audience: 'all', message: 'Testmodus gestart met fictieve voorbeeldgegevens.', created_by: null, created_at: dayAt(-2, 9, 0) }
  );
  return db;
}

// Bestaande demo-opslag krijgt de nieuwe voorbeeldregels erbij, zonder eigen wijzigingen te wissen.
function ensureSeniorDemo(s) {
  let changed = false;
  const kapper = (s.requests || []).find((r) => r.id === 'req-seed-kapper');
  if (kapper && !kapper.quote_note) {
    kapper.quote_note = '[VOORBEELD] Knippen aan huis, ongeveer 45 minuten.';
    changed = true;
  }
  if (kapper && !(s.requests || []).some((r) => r.id === 'req-seed-poetsen')) {
    s.requests.push({
      id: 'req-seed-poetsen', organisation_id: kapper.organisation_id, household_id: kapper.household_id, created_by: null,
      category: 'poetsen', text: '[VOORBEELD] Poetsen van de woonkamer.', audio_path: null, status: 'klaar',
      quote_amount: 36, quote_note: null, partner_name: 'Poetsdienst Voorbeeld (fictief)', partner_id: null,
      scheduled_at: dayAt(-5, 9, 0), preferred_slots: [], preferred_note: null, cancelled_at: null,
      approved_amount: null, approved_at: null, is_example: true, ai_suggestion: null,
      created_at: dayAt(-8, 9, 0), updated_at: now()
    });
    changed = true;
  }
  if (kapper && !(s.events || []).some((e) => e.id === 'ev-seed-kapper' || e.request_id === 'req-seed-kapper')) {
    s.events = s.events || [];
    s.events.unshift({
      id: 'ev-seed-kapper', organisation_id: kapper.organisation_id, household_id: kapper.household_id,
      request_id: 'req-seed-kapper', kind: 'bericht', audience: 'all',
      message: '[VOORBEELD] Bericht van team: Kapper Nadia komt langs om 10:30. De prijs is € 28.',
      created_by: MOCK_USERS.coordinator, created_at: dayAt(-3, 16, 0)
    });
    changed = true;
  }
  if (kapper && !(s.monthly_billing || []).some((b) => b.household_id === kapper.household_id && String(b.month).slice(0, 7) === monthKey(new Date()))) {
    s.monthly_billing = s.monthly_billing || [];
    s.monthly_billing.push({
      id: 'bill-seed-maria', household_id: kapper.household_id, organisation_id: kapper.organisation_id,
      month: monthKey(new Date()) + '-01', total_amount: 76, payment_link: null, status: 'open',
      note: '[VOORBEELD] Voorbeeldfactuur, geen echte betaling.', updated_at: now()
    });
    changed = true;
  }
  return changed;
}

export function createMockApi() {
  let db = load();
  const listeners = new Set();
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.requests) {
        if (!s.partners) {
          const pSeed = defaultPartners(s.organisations?.[0]?.id || 'org-voorbeeld');
          s.partners = pSeed.partners;
          s.partner_availability_blocks = pSeed.partner_availability_blocks;
          s.partner_confirmations = pSeed.partner_confirmations;
          localStorage.setItem(KEY, JSON.stringify(s));
        }
        if (ensureSeniorDemo(s)) localStorage.setItem(KEY, JSON.stringify(s));
        return s;
      }
    } catch (e) {}
    const s = seed(); localStorage.setItem(KEY, JSON.stringify(s)); return s;
  }
  function save(table) { localStorage.setItem(KEY, JSON.stringify(db)); listeners.forEach((cb) => cb(table)); }
  window.addEventListener('storage', (e) => { if (e.key === KEY) { db = load(); listeners.forEach((cb) => cb('*')); } });

  let userId = sessionStorage.getItem(SESSION) || null;
  const authCbs = [];
  const me = () => db.profiles.find((p) => p.id === userId) || null;
  const hh = (id) => db.households.find((h) => h.id === id);
  const event = (o) => db.events.unshift(Object.assign({ id: uid(), audience: 'all', created_by: userId, created_at: now(), request_id: null }, o));
  const canSee = (householdId) => { const p = me(); if (!p) return false; if (p.role === 'coordinator') return hh(householdId)?.organisation_id === p.organisation_id; return p.household_id === householdId; };
  const fail = (m) => { throw new Error(m); };
  const short = (r) => (r.text || 'Spraakbericht').slice(0, 60);

  function applyRequestUpdate(r, patch) {
    const next = Object.assign({}, r, patch);
    if (num(next.approved_amount) !== null && (num(next.quote_amount) ?? 0) > num(next.approved_amount)) { next.approved_amount = null; next.approved_at = null; }
    if (next.status !== r.status) {
      const chk = canMoveTo(Object.assign({}, next, { status: r.status }), next.status, hh(r.household_id));
      if (!chk.ok) fail(chk.reason);
    }
    next.updated_at = now();
    Object.assign(r, next);
  }

  function formatPublicConfirmation(c) {
    if (!c) return null;
    const r = db.requests.find((x) => x.id === c.request_id);
    const org = db.organisations.find((o) => o.id === c.organisation_id);
    const cat = r?.category || 'anders';
    return structuredClone({
      id: c.id,
      status: c.status,
      expired: c.expires_at < now(),
      partner_name: c.partner_name,
      category: cat,
      category_label: CAT_LABEL[cat] || cat,
      job_summary: c.job_summary,
      neighbourhood: c.neighbourhood,
      proposed_slots: c.proposed_slots,
      duration_min: c.duration_min || 60,
      accepted_slot: c.accepted_slot || null,
      alternative_slot: c.alternative_slot || null,
      partner_note: c.partner_note || null,
      responded_at: c.responded_at || null,
      expires_at: c.expires_at,
      organisation_name: org?.name || 'Thuis Gerust'
    });
  }

  return {
    mode: 'mock',
    MOCK_OTP, MOCK_PAIR_CODE,
    getUser: () => (userId ? db.users[userId] || { id: userId } : null),
    onAuth(cb) { authCbs.push(cb); },
    loginAs(id) { userId = id; if (id) sessionStorage.setItem(SESSION, id); else sessionStorage.removeItem(SESSION); },
    resetMock() { db = seed(); save('*'); },
    async sendOtp(email) { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('Ongeldig e-mailadres'); },
    async verifyOtp(email, code) {
      if (code !== MOCK_OTP) fail('Code klopt niet (testmodus: ' + MOCK_OTP + ')');
      let u = Object.values(db.users).find((x) => (x.email || '').toLowerCase() === email.toLowerCase());
      if (!u) { u = { id: 'u-' + uid(), email: email.toLowerCase() }; db.users[u.id] = u; save('users'); }
      this.loginAs(u.id);
    },
    async pairTablet(code) {
      const norm = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const pc = db.pairing_codes.find((c) => c.code === norm && !c.used_at && c.expires_at > now());
      if (!pc) fail('Deze code is ongeldig of verlopen.');
      const id = 'u-tablet-' + uid();
      db.users[id] = { id, email: null, is_anonymous: true };
      const h = hh(pc.household_id);
      db.profiles.push({ id, organisation_id: pc.organisation_id, household_id: h.id, role: 'senior', full_name: h.senior_name, email: null, created_at: now() });
      if (pc.code !== MOCK_PAIR_CODE) { pc.used_at = now(); pc.used_by = id; }
      event({ organisation_id: h.organisation_id, household_id: h.id, kind: 'tablet', message: 'Tablet gekoppeld voor ' + h.senior_name + '.' });
      this.loginAs(id); save('profiles');
      return me();
    },
    async signOut() { this.loginAs(null); },
    async loadProfile() {
      if (!userId) return null;
      let p = me();
      if (p) return p;
      const u = db.users[userId];
      const inv = u && u.email && db.invitations.find((i) => !i.accepted_at && i.email.toLowerCase() === u.email);
      if (!inv) return null;
      p = { id: userId, organisation_id: inv.organisation_id, household_id: inv.household_id, role: inv.role, full_name: inv.full_name, email: u.email, created_at: now() };
      db.profiles.push(p); inv.accepted_at = now(); save('profiles');
      return p;
    },
    async loadAll(profile) {
      const coord = profile.role === 'coordinator';
      const vis = (rows) => rows.filter((r) => canSee(r.household_id));
      return structuredClone({
        org: db.organisations.find((o) => o.id === profile.organisation_id),
        households: db.households.filter((h) => canSee(h.id)),
        requests: vis(db.requests).sort((a, b) => b.created_at.localeCompare(a.created_at)),
        approvals: vis(db.approvals),
        events: db.events.filter((e) => coord ? e.organisation_id === profile.organisation_id : (e.audience === 'all' && e.household_id === profile.household_id)).slice(0, 200),
        emergencies: vis(db.emergency_events),
        billing: vis(db.monthly_billing),
        profiles: db.profiles.filter((p) => p.id === profile.id || (coord ? p.organisation_id === profile.organisation_id : p.household_id === profile.household_id)),
        invitations: coord ? db.invitations.filter((i) => i.organisation_id === profile.organisation_id) : [],
        codes: coord ? db.pairing_codes.filter((c) => c.organisation_id === profile.organisation_id) : [],
        partners: coord ? (db.partners || []).filter((x) => x.organisation_id === profile.organisation_id).sort((a, b) => a.name.localeCompare(b.name)) : [],
        partnerBlocks: coord ? (db.partner_availability_blocks || []).filter((x) => x.organisation_id === profile.organisation_id).sort((a, b) => a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time)) : [],
        partnerConfirmations: coord ? (db.partner_confirmations || []).filter((x) => x.organisation_id === profile.organisation_id).sort((a, b) => b.created_at.localeCompare(a.created_at)) : []
      });
    },
    async createRequest({ household_id, category, text, audio, preferred_slots, preferred_note }) {
      const p = me();
      if (!p) fail('Niet ingelogd');
      if (p.role !== 'coordinator' && p.household_id !== household_id) fail('Geen toegang');
      let audio_path = null, audio_data = null;
      if (audio) { audio_path = household_id + '/' + uid() + '.webm'; audio_data = await blobToDataUrl(audio); }
      const slots = Array.isArray(preferred_slots) ? preferred_slots.filter((s) => s && s.start).slice(0, 2) : [];
      const r = { id: uid(), household_id, organisation_id: hh(household_id).organisation_id, created_by: p.id, category: category || 'anders', text: text || null,
        audio_path, audio_data, status: 'nieuw', ai_suggestion: null, quote_amount: null, quote_note: null, partner_name: null, partner_id: null, scheduled_at: null,
        preferred_slots: slots, preferred_note: String(preferred_note || '').trim().slice(0, 200) || null, cancelled_at: null, approved_amount: null, approved_at: null, is_example: false, created_at: now(), updated_at: now() };
      db.requests.unshift(r);
      event({ organisation_id: r.organisation_id, household_id, request_id: r.id, kind: 'aanvraag', message: 'Nieuwe vraag (' + CAT_LABEL[r.category] + '): ' + short(r) });
      save('requests');
      setTimeout(() => this.runIntake(r.id), 300);
      return structuredClone(r);
    },
    async updateRequest(id, patch) {
      const p = me();
      const r = db.requests.find((x) => x.id === id);
      if (!r || !p || p.role !== 'coordinator' || !canSee(r.household_id)) fail('Alleen de coördinator kan aanvragen wijzigen');
      const before = r.status;
      applyRequestUpdate(r, patch);
      if (r.status !== before) {
        event({ organisation_id: r.organisation_id, household_id: r.household_id, request_id: r.id,
          kind: r.status === 'wacht_op_goedkeuring' ? 'goedkeuring_nodig' : 'status',
          message: r.status === 'wacht_op_goedkeuring' ? 'Goedkeuring nodig: ' + short(r) + ' – ' + eur(r.quote_amount) : '"' + short(r) + '" staat nu op: ' + STATUS_LABEL[r.status] });
      }
      save('requests');
      return structuredClone(r);
    },
    async decide(request_id, decision, comment) {
      const p = me();
      const r = db.requests.find((x) => x.id === request_id);
      if (!p || p.role !== 'family' || !r || r.household_id !== p.household_id) fail('Alleen familie van dit huishouden kan goedkeuren');
      if (r.status !== 'wacht_op_goedkeuring') fail('Deze aanvraag wacht niet op goedkeuring');
      const a = { id: uid(), request_id, household_id: r.household_id, decided_by: p.id, decision, amount: num(r.quote_amount), comment: comment || null, created_at: now() };
      db.approvals.push(a);
      if (decision === 'goedgekeurd') { r.approved_amount = a.amount; r.approved_at = a.created_at; }
      else { r.approved_amount = null; r.approved_at = null; r.status = 'offerte_gevraagd'; }
      event({ organisation_id: r.organisation_id, household_id: r.household_id, request_id, kind: 'goedkeuring', message: p.full_name + ' heeft ' + decision + ': ' + short(r) + ' (' + eur(a.amount) + ')' });
      save('approvals');
      return a;
    },
    async triggerEmergency(household_id) {
      const p = me();
      if (!p || !['senior', 'family'].includes(p.role) || p.household_id !== household_id) fail('Geen toegang');
      const h = hh(household_id);
      const e = { id: uid(), household_id, organisation_id: h.organisation_id, triggered_by: p.id, status: 'actief', created_at: now(), resolved_by: null, resolved_at: null };
      db.emergency_events.unshift(e);
      event({ organisation_id: h.organisation_id, household_id, kind: 'noodknop', message: 'NOODKNOP ingedrukt bij ' + h.senior_name + ' (door ' + p.full_name + '). Bel bij gevaar meteen 112. Thuis Gerust is geen erkend personenalarm en geen hulpdienst.' });
      save('emergency_events');
      return e;
    },
    async setEmergencyStatus(id, status) {
      const p = me();
      const e = db.emergency_events.find((x) => x.id === id);
      if (!e || !canSee(e.household_id)) fail('Geen toegang');
      if (p.role === 'senior' && status !== 'vals_alarm' && status !== 'actief') fail('De oudere kan een melding alleen als vals alarm markeren');
      e.status = status; e.resolved_by = p.id; e.resolved_at = now();
      event({ organisation_id: e.organisation_id, household_id: e.household_id, kind: 'noodknop_update', message: 'Noodmelding ' + (status === 'vals_alarm' ? 'gemarkeerd als vals alarm' : status === 'afgehandeld' ? 'afgehandeld' : 'opnieuw actief') + ' door ' + p.full_name + '.' });
      save('emergency_events');
      return e;
    },
    async setBudget(household_id, amount) {
      const p = me();
      if (!(p.role === 'coordinator' || (p.role === 'family' && p.household_id === household_id))) fail('Geen toegang');
      if (!(amount >= 0)) fail('Ongeldig bedrag');
      hh(household_id).monthly_budget = amount; save('households');
    },
    async setApprovalLimit(household_id, amount) {
      const p = me();
      if (!(p.role === 'coordinator' || (p.role === 'family' && p.household_id === household_id))) fail('Geen toegang');
      if (!(amount >= 0) || amount > 10000) fail('Ongeldig bedrag');
      const h = hh(household_id);
      h.approval_limit = amount;
      event({ organisation_id: h.organisation_id, household_id: h.id, kind: 'limiet', message: p.full_name + ' stelde de goedkeuringslimiet in op ' + eur(amount) + '.' });
      save('households');
    },
    async unpairTablet(profile_id) {
      const p = me();
      const target = db.profiles.find((x) => x.id === profile_id && x.role === 'senior');
      if (!target) fail('Gekoppelde tablet niet gevonden');
      if (!(p.role === 'coordinator' && target.organisation_id === p.organisation_id) && !(p.role === 'family' && target.household_id === p.household_id)) {
        fail('Geen toegang om deze tablet te ontkoppelen');
      }
      db.profiles = db.profiles.filter((x) => x.id !== target.id);
      event({ organisation_id: target.organisation_id, household_id: target.household_id, kind: 'tablet', message: 'Tablet van ' + target.full_name + ' ontkoppeld door ' + p.full_name + '.' });
      save('profiles');
    },
    async cancelRequest(request_id, reason) {
      const p = me();
      const r = db.requests.find((x) => x.id === request_id);
      if (!r || !p || !canSee(r.household_id)) fail('Geen toegang tot deze aanvraag');
      if (['klaar', 'doorverwezen'].includes(r.status)) fail('Deze vraag is al afgerond of geannuleerd');
      r.status = 'doorverwezen';
      r.scheduled_at = null;
      r.cancelled_at = now();
      r.updated_at = now();
      const cleanReason = String(reason || '').trim().slice(0, 300);
      event({ organisation_id: r.organisation_id, household_id: r.household_id, request_id: r.id, kind: 'geannuleerd',
        message: p.full_name + ' annuleerde: "' + short(r) + '"' + (cleanReason ? ' (' + cleanReason + ').' : '.') });
      save('requests');
      return structuredClone(r);
    },
    async requestReschedule(request_id, note) {
      const p = me();
      const r = db.requests.find((x) => x.id === request_id);
      if (!r || !p || !(p.role === 'coordinator' || (p.role === 'family' && r.household_id === p.household_id))) fail('Geen toegang tot deze aanvraag');
      if (r.status !== 'ingepland') fail('Alleen een ingeplande afspraak kan verzet worden');
      const cleanNote = String(note || '').trim().slice(0, 200);
      r.status = 'nieuw';
      r.scheduled_at = null;
      if (cleanNote) r.preferred_note = cleanNote;
      r.updated_at = now();
      event({ organisation_id: r.organisation_id, household_id: r.household_id, request_id: r.id, kind: 'verzetten',
        message: p.full_name + ' vraagt om "' + short(r) + '" te verzetten' + (cleanNote ? ': ' + cleanNote : '.') });
      save('requests');
      return structuredClone(r);
    },
    async sendHouseholdMessage(organisation_id, household_id, request_id, message) {
      const p = me();
      if (!p || p.role !== 'coordinator') fail('Alleen coördinator');
      const clean = String(message || '').trim().slice(0, 500);
      if (!clean) fail('Typ eerst een bericht');
      const ev = { organisation_id, household_id, request_id: request_id || null, kind: 'bericht', audience: 'all', message: 'Bericht van team: ' + clean };
      event(ev);
      save('events');
      return ev;
    },
    async createHousehold(h) {
      const p = me(); if (p.role !== 'coordinator') fail('Alleen coördinator');
      const row = Object.assign({ id: 'hh-' + uid(), organisation_id: p.organisation_id, monthly_budget: 150, approval_limit: 40, created_at: now() }, h);
      db.households.push(row); save('households'); return row;
    },
    async updateHousehold(id, patch) { const p = me(); if (p.role !== 'coordinator') fail('Alleen coördinator'); Object.assign(hh(id), patch); save('households'); },
    async invite(inv) {
      const p = me(); if (p.role !== 'coordinator') fail('Alleen coördinator');
      if (db.invitations.some((i) => !i.accepted_at && i.email.toLowerCase() === inv.email.toLowerCase())) fail('Er is al een open uitnodiging voor dit e-mailadres');
      const row = Object.assign({ id: uid(), organisation_id: p.organisation_id, created_by: p.id, created_at: now(), accepted_at: null }, inv);
      db.invitations.push(row); save('invitations'); return row;
    },
    async deleteInvitation(id) { db.invitations = db.invitations.filter((i) => i.id !== id); save('invitations'); },
    async createPairingCode(household_id) {
      const p = me();
      if (!(p.role === 'coordinator' || (p.role === 'family' && p.household_id === household_id))) fail('Geen toegang');
      const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; const b = crypto.getRandomValues(new Uint8Array(8));
      const code = Array.from(b, (x) => A[x % A.length]).join('');
      db.pairing_codes.push({ code, household_id, organisation_id: hh(household_id).organisation_id, created_by: p.id, created_at: now(), expires_at: days(2), used_at: null });
      save('pairing_codes'); return code;
    },
    async removeProfile(id) { const p = me(); if (p.role !== 'coordinator' || id === p.id) fail('Niet toegestaan'); db.profiles = db.profiles.filter((x) => x.id !== id); save('profiles'); },
    async saveBilling(b) {
      const p = me(); if (p.role !== 'coordinator') fail('Alleen coördinator');
      if (b.payment_link && !/^https:\/\//.test(b.payment_link)) fail('De betaallink moet met https:// beginnen');
      let row = db.monthly_billing.find((x) => x.household_id === b.household_id && x.month === b.month);
      if (!row) { row = { id: uid(), organisation_id: hh(b.household_id).organisation_id, status: 'open' }; db.monthly_billing.push(row); }
      Object.assign(row, b, { updated_at: now() }); save('monthly_billing'); return row;
    },
    // ---------- zelfstandige partners & aangeboden beschikbaarheid ----------
    async createPartner(partner) {
      const p = me(); if (!p || p.role !== 'coordinator') fail('Alleen coördinator');
      const name = String(partner.name || '').trim();
      if (!name) fail('Vul de naam van de partner in');
      const row = { id: 'p-' + uid(), organisation_id: p.organisation_id, name, category: partner.category || 'anders',
        contact_note: String(partner.contact_note || '').trim() || null, notes: String(partner.notes || '').trim() || null,
        active: partner.active !== false, created_at: now(), updated_at: now() };
      db.partners.push(row); save('partners'); return structuredClone(row);
    },
    async updatePartner(id, patch) {
      const p = me(); if (!p || p.role !== 'coordinator') fail('Alleen coördinator');
      const row = db.partners.find((x) => x.id === id && x.organisation_id === p.organisation_id);
      if (!row) fail('Onbekende partner');
      Object.assign(row, patch, { updated_at: now() });
      save('partners'); return structuredClone(row);
    },
    async deletePartner(id) {
      const p = me(); if (!p || p.role !== 'coordinator') fail('Alleen coördinator');
      db.partners = db.partners.filter((x) => !(x.id === id && x.organisation_id === p.organisation_id));
      db.partner_availability_blocks = db.partner_availability_blocks.filter((x) => x.partner_id !== id);
      save('partners');
    },
    async createPartnerBlock(b) {
      const p = me(); if (!p || p.role !== 'coordinator') fail('Alleen coördinator');
      const par = db.partners.find((x) => x.id === b.partner_id && x.organisation_id === p.organisation_id);
      if (!par) fail('Onbekende partner');
      const day = Number(b.day_of_week);
      if (!(day >= 1 && day <= 7)) fail('Kies een dag van de week');
      if (!b.start_time || !b.end_time || b.end_time <= b.start_time) fail('Einduur moet na het startuur liggen');
      const nb = String(b.neighbourhood || '').trim();
      if (!nb) fail('Vul de wijk in');
      const row = { id: 'blk-' + uid(), partner_id: par.id, organisation_id: par.organisation_id, day_of_week: day,
        start_time: b.start_time, end_time: b.end_time, neighbourhood: nb, note: String(b.note || '').trim() || null, created_at: now() };
      db.partner_availability_blocks.push(row); save('partner_availability_blocks'); return structuredClone(row);
    },
    async updatePartnerBlock(id, patch) {
      const p = me(); if (!p || p.role !== 'coordinator') fail('Alleen coördinator');
      const row = db.partner_availability_blocks.find((x) => x.id === id && x.organisation_id === p.organisation_id);
      if (!row) fail('Onbekend beschikbaarheidsblok');
      const next = Object.assign({}, row, patch);
      if (!next.start_time || !next.end_time || next.end_time <= next.start_time) fail('Einduur moet na het startuur liggen');
      if (!String(next.neighbourhood || '').trim()) fail('Vul de wijk in');
      Object.assign(row, next, { day_of_week: Number(next.day_of_week), neighbourhood: String(next.neighbourhood).trim() });
      save('partner_availability_blocks'); return structuredClone(row);
    },
    async deletePartnerBlock(id) {
      const p = me(); if (!p || p.role !== 'coordinator') fail('Alleen coördinator');
      db.partner_availability_blocks = db.partner_availability_blocks.filter((x) => !(x.id === id && x.organisation_id === p.organisation_id));
      save('partner_availability_blocks');
    },
    async createPartnerConfirmation({ request_id, partner_id, proposed_slots, job_summary, duration_min }) {
      const p = me(); if (!p || p.role !== 'coordinator') fail('Alleen coördinator');
      const r = db.requests.find((x) => x.id === request_id && x.organisation_id === p.organisation_id);
      if (!r) fail('Onbekende aanvraag');
      const h = hh(r.household_id);
      const chk = canRequestPartnerConfirmation(r, h);
      if (!chk.ok) fail(chk.reason);
      const par = db.partners.find((x) => x.id === partner_id && x.organisation_id === p.organisation_id);
      if (!par) fail('Kies een geldige partner');
      const cleanSlots = (proposed_slots || []).map((s) => ({ start: typeof s === 'string' ? s : s?.start })).filter((s) => s.start && !Number.isNaN(new Date(s.start).getTime())).slice(0, 2);
      if (!cleanSlots.length) fail('Kies 1 of 2 voorgestelde momenten');
      for (const old of db.partner_confirmations) {
        if (old.request_id === r.id && old.status === 'wacht_op_partner') old.status = 'ingetrokken';
      }
      const token = 'demo-' + uid().replace(/-/g, '');
      const summary = String(job_summary || '').trim() || String(r.text || '').trim() || CAT_LABEL[r.category] || 'Opdracht';
      const row = {
        id: uid(), token, request_id: r.id, organisation_id: r.organisation_id, partner_id: par.id, partner_name: par.name,
        job_summary: summary.slice(0, 400), neighbourhood: h?.neighbourhood || null,
        proposed_slots: cleanSlots, duration_min: Number(duration_min) || 60,
        status: 'wacht_op_partner', accepted_slot: null, alternative_slot: null, partner_note: null,
        responded_at: null, expires_at: days(14), created_by: p.id, created_at: now()
      };
      db.partner_confirmations.unshift(row);
      event({ organisation_id: r.organisation_id, household_id: r.household_id, request_id: r.id, kind: 'partner_bevestiging', audience: 'team',
        message: 'Bevestigingslink klaargezet voor partner ' + par.name + ' (' + cleanSlots.length + ' voorgesteld(e) moment(en)).' });
      save('partner_confirmations');
      return structuredClone(row);
    },
    // Publiek (zonder inloggen): toont uitsluitend die ene opdracht met minimale gegevens
    async getPartnerConfirmation(token) {
      db = load();
      const tok = String(token || '').trim();
      const c = (db.partner_confirmations || []).find((x) => x.token === tok);
      return formatPublicConfirmation(c);
    },
    async respondPartnerConfirmation(token, action, slot, note) {
      db = load();
      const tok = String(token || '').trim();
      const c = (db.partner_confirmations || []).find((x) => x.token === tok);
      if (!c) fail('Ongeldige of onbekende bevestigingslink');
      if (c.status !== 'wacht_op_partner') fail('Deze bevestigingslink is al beantwoord of ingetrokken');
      if (c.expires_at < now()) fail('Deze bevestigingslink is verlopen');
      const r = db.requests.find((x) => x.id === c.request_id);
      if (!r) fail('Aanvraag niet gevonden');
      const h = hh(r.household_id);
      const cleanNote = String(note || '').trim().slice(0, 500) || null;
      if (action === 'accepteren') {
        const chk = canRequestPartnerConfirmation(r, h);
        if (!chk.ok) fail(chk.reason);
        let chosen = slot || (c.proposed_slots.length === 1 ? c.proposed_slots[0].start : null);
        const matched = c.proposed_slots.find((s) => new Date(s.start).getTime() === new Date(chosen).getTime());
        if (!matched) fail('Kies een van de voorgestelde momenten om te accepteren');
        chosen = matched.start;
        applyRequestUpdate(r, { status: 'ingepland', scheduled_at: chosen, partner_name: c.partner_name, partner_id: c.partner_id });
        c.status = 'geaccepteerd'; c.accepted_slot = chosen; c.partner_note = cleanNote; c.responded_at = now();
        event({ organisation_id: r.organisation_id, household_id: r.household_id, request_id: r.id, kind: 'partner_bevestiging', audience: 'all',
          message: 'Partner ' + c.partner_name + ' heeft de opdracht geaccepteerd.' });
      } else if (action === 'weigeren') {
        c.status = 'geweigerd'; c.partner_note = cleanNote; c.responded_at = now();
        event({ organisation_id: r.organisation_id, household_id: r.household_id, request_id: r.id, kind: 'partner_bevestiging', audience: 'team',
          message: 'Partner ' + c.partner_name + ' heeft de aanvraag vrijwillig geweigerd' + (cleanNote ? ': ' + cleanNote : '.') });
      } else if (action === 'ander_moment') {
        if (!slot || Number.isNaN(new Date(slot).getTime())) fail('Vul een ander voorgesteld moment in');
        c.status = 'ander_moment'; c.alternative_slot = new Date(slot).toISOString(); c.partner_note = cleanNote; c.responded_at = now();
        event({ organisation_id: r.organisation_id, household_id: r.household_id, request_id: r.id, kind: 'partner_bevestiging', audience: 'team',
          message: 'Partner ' + c.partner_name + ' stelt een ander moment voor' + (cleanNote ? ' (' + cleanNote + ')' : '.') });
      } else {
        fail('Ongeldige actie');
      }
      save('partner_confirmations');
      return formatPublicConfirmation(c);
    },
    async addNote(organisation_id, household_id, message) { event({ organisation_id, household_id, kind: 'notitie', message, audience: 'team' }); save('events'); },
    async audioUrl(path) { const r = db.requests.find((x) => x.audio_path === path); return r && r.audio_data ? r.audio_data : null; },
    async runIntake(request_id) {
      const r = db.requests.find((x) => x.id === request_id); if (!r) return null;
      const s = r.text ? categorize(r.text) : { category: 'anders', method: 'geen tekst', confidence: 0, urgent: false, summary: '' };
      const notes = []; if (r.audio_path) notes.push('audio te beluisteren'); if (s.urgent) notes.push('mogelijk dringend: bel de familie, bij gevaar 112');
      r.ai_suggestion = Object.assign(s, { transcript: null, notes, at: now() }); save('requests');
      return { ai_suggestion: r.ai_suggestion };
    },
    subscribe(cb) { listeners.add(cb); return () => listeners.delete(cb); }
  };
}

function blobToDataUrl(blob) {
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
}
