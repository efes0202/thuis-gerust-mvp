// Edge Function "intake": spraak naar tekst (Whisper-compatibel) + categorie-voorstel (LLM).
// Werkt ook ZONDER sleutels: dan trefwoorden en de notitie "audio te beluisteren".
// De coördinator bevestigt het voorstel altijd zelf in het planbord.
//
// Secrets (nooit in de repo, alleen via: supabase secrets set ...):
//   AI_API_KEY            optioneel – sleutel voor een OpenAI-compatibele API
//   AI_BASE_URL           optioneel – standaard https://api.openai.com/v1
//   AI_TRANSCRIBE_MODEL   optioneel – standaard whisper-1
//   AI_CHAT_MODEL         optioneel – standaard gpt-4o-mini
// SUPABASE_URL, SUPABASE_ANON_KEY en SUPABASE_SERVICE_ROLE_KEY zijn automatisch beschikbaar.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { categorize, CATEGORIES } from "../_shared/categorize.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Alleen POST" }, 405);
  try {
    const { request_id } = await req.json();
    if (!request_id) return json({ error: "request_id ontbreekt" }, 400);
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // 1) mag deze gebruiker de aanvraag zien? (RLS beslist, via de sleutel van de gebruiker)
    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: row, error } = await userClient.from("requests")
      .select("id, text, audio_path").eq("id", request_id).maybeSingle();
    if (error || !row) return json({ error: "Geen toegang tot deze aanvraag" }, 403);

    const admin = createClient(url, service);
    const key = Deno.env.get("AI_API_KEY");
    const base = (Deno.env.get("AI_BASE_URL") ?? "https://api.openai.com/v1").replace(/\/$/, "");
    const notes: string[] = [];
    let transcript: string | null = null;

    // 2) spraak naar tekst
    if (row.audio_path) {
      if (!key) {
        notes.push("audio te beluisteren");
      } else {
        try {
          const { data: blob, error: dlErr } = await admin.storage.from("voice").download(row.audio_path);
          if (dlErr || !blob) throw dlErr ?? new Error("download mislukt");
          const form = new FormData();
          form.append("file", blob, row.audio_path.split("/").pop() ?? "bericht.webm");
          form.append("model", Deno.env.get("AI_TRANSCRIBE_MODEL") ?? "whisper-1");
          form.append("language", "nl");
          const res = await fetch(base + "/audio/transcriptions", {
            method: "POST", headers: { Authorization: "Bearer " + key }, body: form,
          });
          if (!res.ok) throw new Error("transcriptie " + res.status);
          transcript = ((await res.json()).text ?? "").trim() || null;
        } catch (e) {
          console.error("transcriptie mislukt", e);
          notes.push("transcriptie mislukt, audio te beluisteren");
        }
      }
    }

    // 3) categorie: eerst trefwoorden, dan (als er een sleutel is) een LLM-voorstel
    const text = [row.text, transcript].filter(Boolean).join("\n");
    let suggestion: Record<string, unknown> = text
      ? categorize(text)
      : { category: "anders", method: "geen tekst", confidence: 0, urgent: false, summary: "" };
    if (key && text) {
      try {
        const res = await fetch(base + "/chat/completions", {
          method: "POST",
          headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: Deno.env.get("AI_CHAT_MODEL") ?? "gpt-4o-mini",
            temperature: 0,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content:
                "Je sorteert hulpvragen van ouderen in Antwerpen. Antwoord alleen met JSON: " +
                '{"category": een van ' + JSON.stringify(CATEGORIES) + ', "summary": korte Nederlandse samenvatting (max 15 woorden), ' +
                '"urgent": true als het klinkt als een noodsituatie (val, pijn, onwel)}. Geef geen medisch advies.' },
              { role: "user", content: text.slice(0, 2000) },
            ],
          }),
        });
        if (!res.ok) throw new Error("llm " + res.status);
        const out = JSON.parse((await res.json()).choices?.[0]?.message?.content ?? "{}");
        if ((CATEGORIES as readonly string[]).includes(out.category)) {
          suggestion = { category: out.category, method: "ai", confidence: 0.85,
            urgent: Boolean(out.urgent) || Boolean(suggestion.urgent), summary: String(out.summary ?? "").slice(0, 160) };
        }
      } catch (e) {
        console.error("LLM mislukt, trefwoorden gebruikt", e);
        notes.push("AI niet bereikbaar, trefwoorden gebruikt");
      }
    }
    if (suggestion.urgent) notes.push("mogelijk dringend: bel de familie, bij gevaar 112");

    const ai_suggestion = { ...suggestion, transcript, notes, at: new Date().toISOString() };
    const { error: upErr } = await admin.from("requests").update({ ai_suggestion }).eq("id", row.id);
    if (upErr) throw upErr;
    return json({ ai_suggestion });
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
