// Edge Function "notify-email" (STUB): stuurt een e-mail naar de familie bij een noodmelding
// of wanneer er een goedkeuring nodig is. Wordt aangeroepen door een Database Webhook op INSERT in public.events.
// Zonder RESEND_API_KEY wordt er niets verstuurd (alleen gelogd) – de in-app meldingen werken altijd.
//
// Secrets: WEBHOOK_SECRET (verplicht, zelfde waarde als de header x-webhook-secret in de webhook),
//          RESEND_API_KEY (optioneel), EMAIL_FROM (bv. "Thuis Gerust <meldingen@jouwdomein.be>").
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const KINDS = new Set(["noodknop", "goedkeuring_nodig"]);

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== Deno.env.get("WEBHOOK_SECRET")) {
    return new Response("forbidden", { status: 403 });
  }
  const payload = await req.json();
  const ev = payload?.record;
  if (!ev || !KINDS.has(ev.kind) || !ev.household_id || ev.audience !== "all") {
    return Response.json({ skipped: "niet relevant" });
  }
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: fam } = await admin.from("profiles").select("email, full_name")
    .eq("household_id", ev.household_id).eq("role", "family").not("email", "is", null);
  const to = (fam ?? []).map((p) => p.email as string);
  const key = Deno.env.get("RESEND_API_KEY");
  const subject = ev.kind === "noodknop" ? "Noodknop ingedrukt – bel bij gevaar 112" : "Goedkeuring nodig in Thuis Gerust";
  const text = ev.message + "\n\nOpen de app om te reageren. Thuis Gerust is geen erkend personenalarm en geen hulpdienst.";
  if (!key || to.length === 0) {
    console.log("[notify-email] niet verstuurd (geen RESEND_API_KEY of geen ontvangers)", { to: to.length, subject });
    return Response.json({ skipped: "geen e-mailprovider ingesteld", recipients: to.length });
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("EMAIL_FROM"), to, subject, text }),
  });
  return Response.json({ sent: res.ok, status: res.status });
});
