// Test van de Edge Function "intake" met Deno, tegen een nagebootste Supabase- en AI-API (lokale server).
// Draaien: DENO=/pad/naar/deno node tests/functions/intake.test.mjs
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DENO = process.env.DENO || 'deno';
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };

const rows = {
  r1: { id: 'r1', text: 'Mijn printer drukt niet meer af', audio_path: null },
  r2: { id: 'r2', text: null, audio_path: 'hh/a.webm' },
};
let patched = {}, aiCalls = [];
const mock = http.createServer((req, res) => {
  let body = []; req.on('data', (c) => body.push(c)); req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const send = (code, obj, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(typeof obj === 'string' || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj)); };
    if (u.pathname === '/rest/v1/requests' && req.method === 'GET') {
      if (req.headers.authorization !== 'Bearer user-token') return send(200, []);
      const id = (u.searchParams.get('id') || '').replace('eq.', '');
      const r = rows[id];
      const wantsObj = String(req.headers.accept || '').includes('vnd.pgrst.object');
      return wantsObj ? (r ? send(200, r) : send(406, { message: 'none' })) : send(200, r ? [r] : []);
    }
    if (u.pathname === '/rest/v1/requests' && req.method === 'PATCH') {
      const id = (u.searchParams.get('id') || '').replace('eq.', '');
      patched[id] = JSON.parse(Buffer.concat(body).toString()); return send(204, '');
    }
    if (u.pathname.startsWith('/storage/v1/object/')) return send(200, Buffer.from('fake-audio'), 'audio/webm');
    if (u.pathname === '/ai/audio/transcriptions') { aiCalls.push('stt'); return send(200, { text: 'De lamp in de keuken is kapot' }); }
    if (u.pathname === '/ai/chat/completions') { aiCalls.push('llm'); return send(200, { choices: [{ message: { content: JSON.stringify({ category: 'klusjes', summary: 'Lamp in keuken kapot', urgent: false }) } }] }); }
    send(404, { u: u.pathname });
  });
}).listen(0);
const MOCK = 'http://127.0.0.1:' + mock.address().port;

async function runFn(extraEnv, port) {
  const p = spawn(DENO, ['run', '--node-modules-dir=none', '--allow-net', '--allow-env', '--allow-read', path.join(root, 'supabase/functions/intake/index.ts')], {
    env: { ...process.env, DENO_SERVE_ADDRESS: 'tcp:127.0.0.1:' + port, SUPABASE_URL: MOCK, SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', (d) => log += d); p.stderr.on('data', (d) => log += d);
  for (let i = 0; i < 100; i++) { try { await fetch('http://127.0.0.1:' + port + '/', { method: 'OPTIONS' }); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  return { p, logs: () => log };
}
const call = (port, id, token = 'user-token') => fetch('http://127.0.0.1:' + port + '/', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ request_id: id }) });

console.log('Zonder AI-sleutel');
let f = await runFn({}, 8911);
try {
  let r = await call(8911, 'r1'); let j = await r.json();
  ok(r.ok && j.ai_suggestion.category === 'IT' && j.ai_suggestion.method === 'trefwoorden', 'tekst → trefwoorden: IT');
  ok(patched.r1 && patched.r1.ai_suggestion.category === 'IT', 'voorstel wordt bewaard in requests.ai_suggestion');
  r = await call(8911, 'r2'); j = await r.json();
  ok(j.ai_suggestion.notes.includes('audio te beluisteren'), 'spraakbericht zonder sleutel → "audio te beluisteren"');
  r = await call(8911, 'r1', 'andere-gebruiker');
  ok(r.status === 403, 'gebruiker zonder toegang (RLS geeft niets terug) → 403');
  ok(aiCalls.length === 0, 'zonder sleutel wordt geen AI-dienst aangesproken');
} finally { f.p.kill(); }

console.log('Met AI-sleutel (nagebootste OpenAI-compatibele API)');
f = await runFn({ AI_API_KEY: 'test-key', AI_BASE_URL: MOCK + '/ai' }, 8912);
try {
  const r = await call(8912, 'r2'); const j = await r.json();
  ok(j.ai_suggestion && j.ai_suggestion.transcript === 'De lamp in de keuken is kapot', 'spraak wordt omgezet naar tekst (Whisper-endpoint)');
  ok(j.ai_suggestion.category === 'klusjes' && j.ai_suggestion.method === 'ai', 'LLM stelt categorie "klusjes" voor');
  ok(aiCalls.join(',') === 'stt,llm', 'volgorde: transcriptie, dan categorisatie');
} finally { f.p.kill(); }

mock.close();
console.log('\n' + pass + ' geslaagd, ' + fail + ' mislukt');
process.exit(fail ? 1 : 0);
