// Testmodus (?mock=1): alles in deze browser (localStorage), met FICTIEVE voorbeeldgegevens.
// Bootst dezelfde regels na als de database-triggers en RLS, zodat je de flows kan doorklikken zonder Supabase.
// Meerdere tabbladen zien elkaars wijzigingen "live" via het storage-event.
import { categorize, canMoveTo, STATUS_LABEL, CAT_LABEL, eur, num } from './rules.js';

const KEY = 'thuis-gerust-mvp-mock-v1';
const SESSION = 'thuis-gerust-mvp-mock-user';
export const MOCK_OTP = '123456';
export const MOCK_PAIR_CODE = 'KOPPEL23';
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const days = (n) => new Date(Date.now() + n * 864e5).toISOString();

export const MOCK_USERS = {
  senior: 'u-senior-maria', family: 'u-family-an', coordinator: 'u-coord-sara', familyB: 'u-family-bert'
};

function seed() {
  const ORG = 'org-voorbeeld', HA = 'hh-maria', HB = 'hh-jozef';
  const P = (id, role, household_id, full_name, email) => ({ id, organisation_id: ORG, household_id, role, full_name, email, created_at: now() });
  const R = (o) => Object.assign({ id: uid(), organisation_id: ORG, created_by: null, audio_path: null, ai_suggestion: null, quote_amount: null, quote_note: null,
    partner_name: null, scheduled_at: null, approved_amount: null, approved_at: null, is_example: true, created_at: now(), updated_at: now() }, o);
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
      R({ household_id: HA, category: 'kapper', text: '[VOORBEELD] Graag de kapper aan huis volgende week.', status: 'ingepland', quote_amount: 28, partner_name: 'Kapper Nadia (voorbeeld)', scheduled_at: days(3), created_at: days(-4) }),
      R({ household_id: HA, category: 'klusjes', text: '[VOORBEELD] De kraan in de keuken lekt.', status: 'offerte_gevraagd', created_at: days(-1) }),
      R({ household_id: HA, category: 'vervoer', text: '[VOORBEELD] Vervoer naar de dokter.', status: 'klaar', quote_amount: 12, partner_name: 'Minder Mobielen Centrale (voorbeeld)', scheduled_at: days(-2), created_at: days(-6) }),
      R({ household_id: HB, category: 'IT', text: '[VOORBEELD] Mijn televisie vindt geen zenders meer.', status: 'nieuw', created_at: days(-0.2), ai_suggestion: { category: 'IT', method: 'trefwoorden', confidence: 0.6, notes: [] } })
    ],
    approvals: [], events: [], emergency_events: [], monthly_billing: []
  };
  db.events.push({ id: uid(), organisation_id: ORG, household_id: HA, request_id: null, kind: 'info', audience: 'all', message: 'Testmodus gestart met fictieve voorbeeldgegevens.', created_by: null, created_at: now() });
  return db;
}

export function createMockApi() {
  let db = load();
  const listeners = new Set();
  function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.requests) return s; } catch (e) {} const s = seed(); localStorage.setItem(KEY, JSON.stringify(s)); return s; }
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
        codes: coord ? db.pairing_codes.filter((c) => c.organisation_id === profile.organisation_id) : []
      });
    },
    async createRequest({ household_id, category, text, audio }) {
      const p = me();
      if (!p) fail('Niet ingelogd');
      if (p.role !== 'coordinator' && p.household_id !== household_id) fail('Geen toegang');
      let audio_path = null, audio_data = null;
      if (audio) { audio_path = household_id + '/' + uid() + '.webm'; audio_data = await blobToDataUrl(audio); }
      const r = { id: uid(), household_id, organisation_id: hh(household_id).organisation_id, created_by: p.id, category: category || 'anders', text: text || null,
        audio_path, audio_data, status: 'nieuw', ai_suggestion: null, quote_amount: null, quote_note: null, partner_name: null, scheduled_at: null,
        approved_amount: null, approved_at: null, is_example: false, created_at: now(), updated_at: now() };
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
