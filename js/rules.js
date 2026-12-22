// Gedeelde regels (frontend + mock). Dezelfde regels worden in de database afgedwongen
// door triggers in supabase/migrations – de frontend is alleen een extra hulp.

export const STATUSES = ['nieuw', 'offerte_gevraagd', 'wacht_op_goedkeuring', 'ingepland', 'klaar', 'doorverwezen'];
export const STATUS_LABEL = {
  nieuw: 'Nieuw', offerte_gevraagd: 'Offerte aangevraagd', wacht_op_goedkeuring: 'Wacht op goedkeuring familie',
  ingepland: 'Ingepland', klaar: 'Klaar', doorverwezen: 'Doorverwezen'
};
export const STATUS_COLOR = {
  nieuw: '#f0b429', offerte_gevraagd: '#0ea5e9', wacht_op_goedkeuring: '#d97706',
  ingepland: '#6366f1', klaar: '#2e9d52', doorverwezen: '#8b909a'
};
export const CATEGORIES = ['IT', 'kapper', 'klusjes', 'vervoer', 'poetsen', 'maaltijd', 'administratie', 'anders'];
export const CAT_LABEL = {
  IT: 'IT-hulp', kapper: 'Kapper', klusjes: 'Klusjes', vervoer: 'Vervoer', poetsen: 'Poetsen',
  maaltijd: 'Maaltijd', administratie: 'Administratie', anders: 'Andere vraag'
};
export const DIENSTENCHEQUES_CATS = ['poetsen'];
export const WEEKDAYS = [
  { n: 1, short: 'ma', label: 'Maandag' },
  { n: 2, short: 'di', label: 'Dinsdag' },
  { n: 3, short: 'wo', label: 'Woensdag' },
  { n: 4, short: 'do', label: 'Donderdag' },
  { n: 5, short: 'vr', label: 'Vrijdag' },
  { n: 6, short: 'za', label: 'Zaterdag' },
  { n: 7, short: 'zo', label: 'Zondag' }
];
export const WEEKDAY_LABEL = Object.fromEntries(WEEKDAYS.map((d) => [d.n, d.label]));
export const CONFIRM_STATUS_LABEL = {
  wacht_op_partner: 'Wacht op partner',
  geaccepteerd: 'Partner bevestigd',
  geweigerd: 'Partner geweigerd',
  ander_moment: 'Ander moment voorgesteld',
  ingetrokken: 'Ingetrokken'
};
export const DEFAULT_LIMIT = 40;

// Eenvoudige, geruststellende statuslabels in gewone taal voor de oudere (75+).
export function seniorStatusInfo(req, fmtDateTime) {
  if (req.cancelled_at) {
    return { label: 'Geannuleerd', next: 'Deze vraag is geannuleerd.', tone: 'muted' };
  }
  switch (req.status) {
    case 'nieuw':
      return { label: 'Ontvangen', next: 'Ons team bekijkt je vraag en belt je op.', tone: 'new' };
    case 'offerte_gevraagd':
      return { label: 'Prijs aangevraagd', next: 'We vragen eerst een prijs op. Je hoeft niets te doen.', tone: 'quote' };
    case 'wacht_op_goedkeuring':
      return { label: 'Familie kijkt mee', next: 'Je familie bekijkt de prijs en laat ons iets weten.', tone: 'wait' };
    case 'ingepland': {
      const when = req.scheduled_at && fmtDateTime ? fmtDateTime(req.scheduled_at) : '';
      const who = req.partner_name || 'Onze partner';
      const next = when ? who + ' komt langs op ' + when + '.' : who + ' is ingepland. We bezorgen je nog het juiste uur.';
      return { label: 'Afspraak staat vast', next, tone: 'plan' };
    }
    case 'klaar':
      return { label: 'Afgerond', next: 'Deze vraag is helemaal afgehandeld.', tone: 'done' };
    case 'doorverwezen':
    default:
      return { label: 'Doorgegeven', next: 'We hebben je vraag doorgegeven.', tone: 'muted' };
  }
}

// Trefwoorden: zelfde lijst als supabase/functions/_shared/categorize.ts (hou ze gelijk).
const RULES = [
  ['klusjes', /(kraan|lek|lamp|klus|ophangen|kast|deur|slot|verf|schilder|herstel|stopcontact|gordijn|boor)/],
  ['IT', /(printer|computer|laptop|wifi|internet|gsm|smartphone|telefoon|tablet|televisie|\btv\b|scherm|wachtwoord|e-?mail|\bapp\b|itsme|bankapp|digitaal)/],
  ['kapper', /(kapper|haar|knippen|kapsel|permanent|föhn)/],
  ['poetsen', /(poets|kuis|schoonmaak|ramen|stofzuig|strijk)/],
  ['maaltijd', /(maaltijd|eten|soep|lunch|middagmaal|boodschappen|winkel)/],
  ['administratie', /(brief|factuur|papieren|belasting|formulier|administratie|pensioen|mutualiteit|ziekenfonds)/],
  ['vervoer', /(vervoer|taxi|rijden|brengen|ophalen|dokter|ziekenhuis|apotheek|naar de)/]
];
const URGENT = /(gevallen|val |pijn in de borst|borstpijn|ademnood|kan niet ademen|bloed|onwel|flauw)/;

export function categorize(text) {
  const t = ' ' + String(text || '').toLowerCase() + ' ';
  let category = 'anders';
  for (const [cat, re] of RULES) { if (re.test(t)) { category = cat; break; } }
  const urgent = URGENT.test(t);
  return {
    category, method: 'trefwoorden', confidence: category === 'anders' ? 0.2 : 0.6, urgent,
    summary: String(text || '').trim().slice(0, 120)
  };
}

export const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
export function limitOf(hh) { return num(hh && hh.approval_limit) ?? DEFAULT_LIMIT; }
export function needsApproval(req, hh) { return num(req.quote_amount) !== null && num(req.quote_amount) > limitOf(hh); }
export function isApproved(req) {
  return num(req.approved_amount) !== null && num(req.approved_amount) >= (num(req.quote_amount) ?? 0);
}

export function canMoveTo(req, to, hh) {
  if (!STATUSES.includes(to)) return { ok: false, reason: 'Onbekende kolom.' };
  if (req.status === to) return { ok: true };
  if (to === 'wacht_op_goedkeuring' && num(req.quote_amount) === null)
    return { ok: false, reason: 'Vul eerst een offertebedrag in voor je goedkeuring vraagt.' };
  if (to === 'ingepland' && needsApproval(req, hh) && !isApproved(req))
    return { ok: false, reason: 'Boven de limiet van ' + eur(limitOf(hh)) + ': de familie moet eerst goedkeuren.' };
  return { ok: true };
}

export function canRequestPartnerConfirmation(req, hh) {
  if (needsApproval(req, hh) && !isApproved(req)) {
    return { ok: false, reason: 'Boven de limiet van ' + eur(limitOf(hh)) + ': de familie moet eerst goedkeuren voor je een partner kan laten bevestigen.' };
  }
  return { ok: true };
}

export function eur(v) {
  const n = num(v) ?? 0;
  return '€ ' + n.toLocaleString('nl-BE', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

export const MEETUP_NOTE_PREFIX = 'bijeenkomst:';
export function isMeetupRequest(req) {
  return String(req?.preferred_note || '').startsWith(MEETUP_NOTE_PREFIX)
    || /Inschrijving bijeenkomst:/i.test(String(req?.text || ''));
}
export function meetupIdOf(req) {
  const note = String(req?.preferred_note || '');
  return note.startsWith(MEETUP_NOTE_PREFIX) ? note.slice(MEETUP_NOTE_PREFIX.length) : '';
}

// Voorbeeldactiviteiten voor ouderen. Geen aparte tabel: inschrijven loopt via een gewone aanvraag.
export function seniorMeetups(now = new Date()) {
  const at = (days, h, m = 0) => {
    const d = new Date(now.getTime() + days * 864e5);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  return [
    { id: 'koffie-borgerhout', title: 'Koffiemoment', what: 'Samen koffie drinken en rustig bijpraten met buren.', when: at(2, 14, 0), place: 'Buurthuis, Borgerhout (Antwerpen)', price: 'Gratis', transport: true, example: true },
    { id: 'kaart-deurne', title: 'Kaartnamiddag', what: 'Kaarten en een babbel, op eigen tempo.', when: at(4, 14, 30), place: 'Dienstencentrum, Deurne (Antwerpen)', price: 'Gratis', transport: true, example: true },
    { id: 'wandel-rivierenhof', title: 'Wandeling', what: 'Korte, rustige wandeling in het park.', when: at(6, 10, 0), place: 'Rivierenhof, Deurne (Antwerpen)', price: 'Gratis', transport: false, example: true },
    { id: 'info-online', title: 'Infosessie veilig online', what: 'Uitleg over gsm, itsme en oplichting, in gewone taal.', when: at(8, 10, 30), place: 'Bibliotheek, Antwerpen', price: 'Gratis', transport: true, example: true }
  ];
}

export function monthKey(d) { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); }
export function monthStart(key) { return key + '-01'; }

// Uitgaven van een huishouden in een maand: ingeplande en afgewerkte diensten met een bedrag.
export function monthSpend(requests, householdId, key) {
  const items = requests.filter(r => r.household_id === householdId && (r.status === 'ingepland' || r.status === 'klaar')
    && num(r.quote_amount) !== null && monthKey(r.scheduled_at || r.created_at) === key);
  return { items, total: items.reduce((s, r) => s + num(r.quote_amount), 0) };
}

// Status in gewone taal op het facturenoverzicht van de oudere.
export function seniorCostStatus(req) {
  if (req.cancelled_at) return 'Geannuleerd';
  if (req.status === 'wacht_op_goedkeuring') return 'Wacht op goedkeuring';
  if (req.status === 'klaar') return 'Afgerond';
  if (req.status === 'ingepland' && isApproved(req)) return 'Goedgekeurd';
  if (req.status === 'ingepland') return 'Ingepland';
  if (req.status === 'offerte_gevraagd') return 'Prijs aangevraagd';
  if (req.status === 'doorverwezen') return 'Doorgegeven';
  return 'Ontvangen';
}

const BILL_STATUS_LABEL = { open: 'Nog niet betaald', verstuurd: 'Factuur verstuurd', betaald: 'Betaald' };
export function billStatusLabel(status) { return BILL_STATUS_LABEL[status] || status || 'Nog geen factuur'; }

// Kostenregels die de oudere mag zien: diensten met een prijs, of een status waarin een prijs speelt.
export function seniorCostLines(requests, householdId) {
  return (requests || []).filter((r) => r.household_id === householdId && !r.cancelled_at && (
    num(r.quote_amount) !== null || ['wacht_op_goedkeuring', 'ingepland', 'klaar'].includes(r.status)
  )).sort((a, b) => String(b.scheduled_at || b.created_at || '').localeCompare(String(a.scheduled_at || a.created_at || '')));
}

// Totaaloverzicht voor de oudere: deze maand, totaal van ingeplande en afgeronde diensten, verwachte kosten, open factuur.
export function seniorSpendOverview(requests, billing, householdId, key) {
  const month = monthSpend(requests, householdId, key);
  const counted = (requests || []).filter((r) => r.household_id === householdId && !r.cancelled_at
    && (r.status === 'ingepland' || r.status === 'klaar') && num(r.quote_amount) !== null);
  const expectedItems = (requests || []).filter((r) => r.household_id === householdId && !r.cancelled_at
    && ['offerte_gevraagd', 'wacht_op_goedkeuring'].includes(r.status) && num(r.quote_amount) !== null);
  const bill = (billing || []).find((x) => x.household_id === householdId && String(x.month).slice(0, 7) === key) || null;
  const openAmount = bill && bill.status !== 'betaald' ? (num(bill.total_amount) ?? 0) : 0;
  return {
    month,
    total: counted.reduce((s, r) => s + num(r.quote_amount), 0),
    expected: expectedItems.reduce((s, r) => s + num(r.quote_amount), 0),
    expectedItems,
    bill,
    openAmount,
    lines: seniorCostLines(requests, householdId)
  };
}

// RFC 5545 .ics-agendabestand (zonder externe bibliotheek, minimale persoonsgegevens)
function icsUtc(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + 'T' + p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds()) + 'Z';
}
function icsEsc(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
export function buildIcs({ uid, start, durationMin = 60, summary, location, description }) {
  const startDate = new Date(start);
  const endDate = new Date(startDate.getTime() + (Number(durationMin) || 60) * 60000);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Thuis Gerust//Partnerbevestiging//NL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    'UID:' + icsEsc((uid || 'opdracht') + '@thuisgerust.be'),
    'DTSTAMP:' + icsUtc(new Date().toISOString()),
    'DTSTART:' + icsUtc(startDate.toISOString()),
    'DTEND:' + icsUtc(endDate.toISOString()),
    'SUMMARY:' + icsEsc(summary || 'Thuis Gerust – Opdracht'),
    ...(location ? ['LOCATION:' + icsEsc(location)] : []),
    ...(description ? ['DESCRIPTION:' + icsEsc(description)] : []),
    'END:VEVENT',
    'END:VCALENDAR',
    ''
  ];
  return lines.join('\r\n');
}
