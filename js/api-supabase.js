// Echte backend: Supabase (Auth, Postgres met RLS, Storage, Realtime, Edge Functions).
const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';

export async function createSupabaseApi(cfg) {
  const { createClient } = await import(SUPABASE_JS);
  const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'thuis-gerust-auth' }
  });
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  let user = (await sb.auth.getSession()).data.session?.user ?? null;

  return {
    mode: 'supabase',
    getUser: () => user,
    onAuth(cb) { sb.auth.onAuthStateChange((_e, s) => { user = s?.user ?? null; cb(user); }); },
    async sendOtp(email) {
      must(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } }));
    },
    async verifyOtp(email, token) { const d = must(await sb.auth.verifyOtp({ email, token, type: 'email' })); user = d.user; },
    async pairTablet(code) {
      if (!user) { const d = must(await sb.auth.signInAnonymously()); user = d.user; }
      const p = must(await sb.rpc('claim_pairing_code', { p_code: code }));
      if (!p || !p.id) throw new Error('Deze code is ongeldig of verlopen.');
      return p;
    },
    async signOut() { await sb.auth.signOut(); user = null; },
    async loadProfile() {
      if (!user) return null;
      const p = must(await sb.rpc('accept_invitations'));
      return p && p.id ? p : null;
    },
    async loadAll(profile) {
      const q = (t, sel = '*', order = 'created_at', asc = false, limit = 500) =>
        sb.from(t).select(sel).order(order, { ascending: asc }).limit(limit).then(must);
      const coord = profile.role === 'coordinator';
      const [org, households, requests, approvals, events, emergencies, billing, profiles, invitations, codes, partners, partnerBlocks, partnerConfirmations] = await Promise.all([
        sb.from('organisations').select('*').maybeSingle().then(must),
        q('households', '*', 'name', true),
        q('requests'), q('approvals'), q('events', '*', 'created_at', false, 200),
        q('emergency_events', '*', 'created_at', false, 50),
        q('monthly_billing', '*', 'month', false),
        q('profiles', 'id, organisation_id, household_id, role, full_name, email, created_at', 'created_at', true),
        coord ? q('invitations') : Promise.resolve([]),
        coord ? q('pairing_codes') : Promise.resolve([]),
        coord ? q('partners', '*', 'name', true).catch(() => []) : Promise.resolve([]),
        coord ? q('partner_availability_blocks', '*', 'day_of_week', true).catch(() => []) : Promise.resolve([]),
        coord ? q('partner_confirmations', '*', 'created_at', false).catch(() => []) : Promise.resolve([])
      ]);
      return { org, households, requests, approvals, events, emergencies, billing, profiles, invitations, codes, partners, partnerBlocks, partnerConfirmations };
    },
    async createRequest({ household_id, category, text, audio, preferred_slots, preferred_note }) {
      let audio_path = null;
      if (audio) {
        const ext = (audio.type || '').includes('mp4') ? 'm4a' : (audio.type || '').includes('ogg') ? 'ogg' : 'webm';
        audio_path = household_id + '/' + crypto.randomUUID() + '.' + ext;
        must(await sb.storage.from('voice').upload(audio_path, audio, { contentType: audio.type || 'audio/webm' }));
      }
      const payload = { household_id, category: category || 'anders', text: text || null, audio_path };
      if (Array.isArray(preferred_slots) && preferred_slots.length) payload.preferred_slots = preferred_slots.slice(0, 2);
      if (preferred_note && String(preferred_note).trim()) payload.preferred_note = String(preferred_note).trim().slice(0, 200);
      const row = must(await sb.from('requests').insert(payload).select().single());
      this.runIntake(row.id).catch(() => {}); // voorstel op de achtergrond; mag mislukken
      return row;
    },
    async updateRequest(id, patch) { return must(await sb.from('requests').update(patch).eq('id', id).select().single()); },
    async decide(request_id, decision, comment) {
      const { data: s } = await sb.auth.getUser();
      return must(await sb.from('approvals').insert({ request_id, decision, comment: comment || null, decided_by: s.user.id, household_id: null, amount: 0 }).select().single());
    },
    async triggerEmergency(household_id) { return must(await sb.from('emergency_events').insert({ household_id }).select().single()); },
    async setEmergencyStatus(id, status) { return must(await sb.from('emergency_events').update({ status }).eq('id', id).select().single()); },
    async setBudget(household_id, amount) { must(await sb.rpc('set_household_budget', { p_household: household_id, p_amount: amount })); },
    async setApprovalLimit(household_id, amount) { must(await sb.rpc('set_household_approval_limit', { p_household: household_id, p_amount: amount })); },
    async unpairTablet(profile_id) { must(await sb.rpc('unpair_tablet', { p_profile: profile_id })); },
    async cancelRequest(request_id, reason) { return must(await sb.rpc('cancel_request', { p_request: request_id, p_reason: reason || null })); },
    async requestReschedule(request_id, note) { return must(await sb.rpc('request_reschedule', { p_request: request_id, p_note: note || null })); },
    async sendHouseholdMessage(organisation_id, household_id, request_id, message) {
      const clean = String(message || '').trim().slice(0, 500);
      if (!clean) throw new Error('Typ eerst een bericht');
      return must(await sb.from('events').insert({ organisation_id, household_id, request_id: request_id || null, kind: 'bericht', message: 'Bericht van team: ' + clean, audience: 'all' }).select().single());
    },
    async createHousehold(h) { return must(await sb.from('households').insert(h).select().single()); },
    async updateHousehold(id, patch) { return must(await sb.from('households').update(patch).eq('id', id).select().single()); },
    async invite(inv) { return must(await sb.from('invitations').insert(inv).select().single()); },
    async deleteInvitation(id) { must(await sb.from('invitations').delete().eq('id', id)); },
    async createPairingCode(household_id) { return must(await sb.rpc('create_pairing_code', { p_household: household_id })); },
    async removeProfile(id) { must(await sb.from('profiles').delete().eq('id', id)); },
    async saveBilling(b) { return must(await sb.from('monthly_billing').upsert(b, { onConflict: 'household_id,month' }).select().single()); },
    async createPartner(partner) { return must(await sb.from('partners').insert(partner).select().single()); },
    async updatePartner(id, patch) { return must(await sb.from('partners').update(patch).eq('id', id).select().single()); },
    async deletePartner(id) { must(await sb.from('partners').delete().eq('id', id)); },
    async createPartnerBlock(b) { return must(await sb.from('partner_availability_blocks').insert(b).select().single()); },
    async updatePartnerBlock(id, patch) { return must(await sb.from('partner_availability_blocks').update(patch).eq('id', id).select().single()); },
    async deletePartnerBlock(id) { must(await sb.from('partner_availability_blocks').delete().eq('id', id)); },
    async createPartnerConfirmation({ request_id, partner_id, proposed_slots, job_summary, duration_min }) {
      return must(await sb.rpc('create_partner_confirmation', {
        p_request: request_id, p_partner: partner_id, p_proposed_slots: proposed_slots,
        p_job_summary: job_summary || null, p_duration_min: duration_min || 60
      }));
    },
    async getPartnerConfirmation(token) {
      return must(await sb.rpc('get_partner_confirmation', { p_token: token }));
    },
    async respondPartnerConfirmation(token, action, slot, note) {
      return must(await sb.rpc('respond_partner_confirmation', {
        p_token: token, p_action: action, p_slot: slot || null, p_note: note || null
      }));
    },
    async addNote(organisation_id, household_id, message) {
      return must(await sb.from('events').insert({ organisation_id, household_id, kind: 'notitie', message, audience: 'team' }).select().single());
    },
    async audioUrl(path) { const d = must(await sb.storage.from('voice').createSignedUrl(path, 600)); return d.signedUrl; },
    async runIntake(request_id) { return must(await sb.functions.invoke('intake', { body: { request_id } })); },
    subscribe(cb) {
      const ch = sb.channel('thuis-gerust-live');
      for (const table of ['requests', 'approvals', 'events', 'emergency_events', 'monthly_billing', 'households', 'partners', 'partner_availability_blocks', 'partner_confirmations'])
        ch.on('postgres_changes', { event: '*', schema: 'public', table }, (p) => cb(table, p));
      ch.subscribe();
      return () => sb.removeChannel(ch);
    }
  };
}
