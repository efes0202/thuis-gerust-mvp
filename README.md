# Thuis Gerust – werkende MVP

Een kleine, echte versie van Thuis Gerust voor **5 tot 10 testgezinnen** in Antwerpen.
De klikbare demo (repo `thuis_gerust`, branch `design-v2`) blijft apart en ongewijzigd; deze MVP hergebruikt de stijl en de Nederlandse teksten.

- **Frontend:** statische HTML/CSS/JS zonder build-stap (Supabase JS via ESM-CDN). Later te hosten op GitHub Pages.
- **Backend:** Supabase (EU-regio): Auth, Postgres met strikte Row Level Security, Storage (spraakberichten), Realtime, Edge Functions.
- **Bewust manueel:** planning (coördinator sleept kaarten), offertes (coördinator typt het bedrag), betalen (geplakte Mollie-betaallink per maand, geen Mollie-API).

> ⚠️ Thuis Gerust is **geen erkend personenalarm** en geen hulpdienst. De noodknop toont altijd eerst **“Bel 112”** en verwittigt daarna familie en coördinator in de app. Het team is nooit de hulpverlener.

## Wat zit erin

| Rol | Wat kan die persoon |
|---|---|
| **Oudere (tablet)** | Grote tegels: vraag typen (met categorie) of spraakbericht inspreken, “Mijn vragen”, “Bijeenkomst”, berichten, “Facturen”. Afspraken en bijeenkomsten zijn aanklikbaar. Bij een bijeenkomst ziet de oudere wat, wanneer, waar, prijs en vervoer, en kan zich inschrijven of afmelden. Vaste noodbalk onderaan. Logt nooit in met een wachtwoord: de tablet wordt één keer gekoppeld met een koppelcode. Kan **niets** goedkeuren. |
| **Familie** | Live lijst van vragen, goedkeuren of weigeren met één tik boven de limiet (standaard € 40), maandoverzicht t.o.v. budget, maandfactuur met “Betaal via Mollie”, meldingen (realtime), koppelcode voor de tablet maken. |
| **Coördinator** | Realtime planbord met 6 kolommen (Nieuw, Offerte gevraagd, Wacht op goedkeuring familie, Ingepland, Klaar, Doorverwezen), slepen of “Verplaats naar…”, offertebedrag, partner en datum invullen, intake-voorstel bevestigen, huishoudens en uitnodigingen beheren, koppelcodes, facturatie per maand, meldingen en interne notities. |

**Regel die overal geldt:** een kaart kan pas naar *Ingepland* als het bedrag ≤ de limiet is, of als de familie dat bedrag heeft goedgekeurd. Stijgt het bedrag daarna, dan vervalt de goedkeuring. Dit wordt in de **database** afgedwongen (trigger), niet alleen in de app.

## Bestanden

```
index.html, style.css (uit demo v2), mvp.css, config.js, manifest.webmanifest, icon.svg
js/app.js            schermen voor oudere, familie, coördinator
js/rules.js          gedeelde regels (statussen, limiet, trefwoorden)
js/api-supabase.js   echte backend
js/api-mock.js       testmodus (?mock=1) met fictieve gegevens in de browser
supabase/migrations/ 1) tabellen + triggers  2) RLS-policies  3) RPC's, opslag, realtime
supabase/seed.sql    FICTIEVE voorbeeldgegevens (optioneel)
supabase/functions/intake/        spraak→tekst + categorie-voorstel (werkt ook zonder sleutel)
supabase/functions/notify-email/  STUB: e-mail aan familie bij noodknop/goedkeuring
tests/db/            migraties + RLS testen met PGlite (Postgres in WebAssembly)
tests/e2e/           Playwright-flows in testmodus + screenshots
tests/functions/     Edge Function "intake" met Deno tegen een nagebootste API
tests/unit/          trefwoorden frontend = Edge Function
```

## Snel proberen zonder Supabase (testmodus)

```bash
python3 -m http.server 8765
# open http://localhost:8765/?mock=1
```
Bovenaan wissel je tussen *Oudere*, *Familie* en *Coördinator*. Open twee tabbladen om de live updates te zien.
Inloggen in testmodus: `an@voorbeeld.test` (familie) of `sara@voorbeeld.test` (coördinator), code `123456`; koppelcode tablet `KOPPEL23`.
Alles is fictief en blijft in je browser (knop *Reset* zet het terug).

## Opzetten met een echt Supabase-project (stap voor stap)

### 1. Project aanmaken in de EU
1. Maak een account op supabase.com en klik **New project**.
2. Kies als regio **Central EU (Frankfurt)** of **West EU (Paris/Ireland)**. Niet buiten de EU.
3. Bewaar het databasewachtwoord in je wachtwoordbeheerder.

### 2. Migraties uitvoeren
**Met de Supabase CLI (aanbevolen):**
```bash
npm i -g supabase        # of: brew install supabase/tap/supabase
supabase login
supabase link --project-ref <jouw-project-ref>
supabase db push         # voert supabase/migrations/* uit in volgorde
```
**Zonder CLI:** open *SQL Editor* en voer de drie bestanden in `supabase/migrations/` één voor één uit, in volgorde van de bestandsnaam.

Optioneel: `supabase/seed.sql` in de SQL Editor voor een voorbeeldorganisatie met fictieve gezinnen.

### 3. Inloggen instellen (Authentication)
1. **Sign In / Providers → Email:** aan. *Confirm email* mag aan blijven.
2. **Sign In / Providers → Anonymous sign-ins:** **aan** (nodig voor de tablet van de oudere; een anoniem account ziet niets tot het een geldige koppelcode claimt).
3. **URL Configuration:** *Site URL* = het adres waar de app draait (bv. `https://efes0202.github.io/<repo>/`). Voeg bij *Redirect URLs* ook `http://localhost:8765/` toe om lokaal te testen.
4. **Emails → Magic Link-sjabloon:** zet er de code bij, zodat mensen ook een code kunnen typen, bv.:
   `<p>Je code: <b>{{ .Token }}</b></p><p><a href="{{ .ConfirmationURL }}">Of klik hier om in te loggen</a></p>`
5. **SMTP:** de ingebouwde mail van Supabase is alleen voor testen (heel weinig mails per uur). Voor echte gezinnen: **Custom SMTP** instellen (bv. Resend, Brevo of Postmark met je eigen domein).
6. **Sessions:** laat de refresh-token niet automatisch verlopen (geen “time-box” en geen korte “inactivity timeout”), zodat de tablet ingelogd blijft.
7. Aanrader: **Attack Protection → CAPTCHA** aanzetten voor anonieme logins zodra je live gaat (vraagt een kleine aanpassing in `js/api-supabase.js`).

### 4. config.js invullen
In *Project Settings → API*: kopieer de **Project URL** en de **anon / publishable key** naar `config.js`.
De anon-sleutel mag publiek zijn (de beveiliging zit in RLS). Zet hier **nooit** de `service_role`-sleutel of een AI-sleutel.

### 5. Edge Functions deployen
```bash
supabase functions deploy intake
supabase functions deploy notify-email --no-verify-jwt   # wordt aangeroepen door een database-webhook
```
**Zonder sleutels werkt de intake al:** trefwoorden voor de categorie en de notitie “audio te beluisteren”.
Met AI (optioneel, OpenAI-compatibel; lees eerst de privacy hieronder):
```bash
supabase secrets set AI_API_KEY=...
# optioneel: AI_BASE_URL=https://api.openai.com/v1  AI_TRANSCRIBE_MODEL=whisper-1  AI_CHAT_MODEL=gpt-4o-mini
```
Sleutels staan **alleen** als Supabase-secrets, nooit in de repo.

### 6. (Optioneel) e-mail bij noodknop of goedkeuring
1. `supabase secrets set WEBHOOK_SECRET=<lange-willekeurige-tekst> RESEND_API_KEY=... EMAIL_FROM="Thuis Gerust <meldingen@jouwdomein.be>"`
2. *Database → Webhooks → Create*: tabel `events`, event **Insert**, type HTTP Request, POST naar `https://<ref>.supabase.co/functions/v1/notify-email` met header `x-webhook-secret: <zelfde tekst>`.
Zonder `RESEND_API_KEY` verstuurt de functie niets (ze logt alleen). De meldingen in de app werken altijd.

### 7. Eerste organisatie en coördinator
In de *SQL Editor* (vervang de waarden):
```sql
insert into public.organisations (name) values ('Thuis Gerust Antwerpen') returning id;
-- gebruik dat id hieronder (of het voorbeeld-id uit seed.sql: 00000000-0000-4000-8000-000000000001)
insert into public.invitations (organisation_id, email, role, full_name)
values ('<organisatie-id>', 'jouw@email.be', 'coordinator', 'Jouw naam');
```
Open daarna de app, log in met dat e-mailadres (code of link) en je bent coördinator.

### 8. Familie uitnodigen
Coördinator → **Huishoudens** → *Nieuw huishouden* (naam, voornaam oudere, wijk, budget, limiet) → *Familielid uitnodigen* (naam + e-mail).
Laat het familielid weten dat het kan inloggen met dat adres; er gaat geen aparte uitnodigingsmail uit.

### 9. Tablet van de oudere koppelen
1. Coördinator (*Huishoudens → Maak koppelcode tablet*) of familie (*Tablet → Maak koppelcode*) maakt een code (één keer bruikbaar, 48 uur geldig).
2. Open de app op de tablet → *Tablet van een oudere koppelen* → code typen. Klaar: de tablet blijft ingelogd.
3. Zet de app op het beginscherm (“Toevoegen aan startscherm”) en gebruik schermvastzetten (Android) of Begeleide toegang (iPad).
4. Toestel kwijt? Coördinator → *Huishoudens* → **Ontkoppel**.
Let op: veel tablets zonder simkaart kunnen niet bellen. Het noodscherm zegt daarom ook: bel 112 met je gsm of vaste telefoon.

### 10. Online zetten
De app is statisch: elke statische host werkt. Voor GitHub Pages: publieke repo, Pages aan op de hoofdbranch. Pas daarna de *Site URL* (stap 3) aan.

## Testen
```bash
npm install
npm run test:db         # migraties, triggers en RLS (PGlite), inclusief factuurinzage voor de oudere
npm run test:unit       # trefwoorden frontend = Edge Function, plus uitgavenoverzicht van de oudere
npm run test:e2e        # Playwright in testmodus, inclusief aanklikbare afspraken en Facturen; CHROME=/pad/naar/chrome
DENO=deno npm run test:functions   # Edge Function "intake" met Deno tegen een nagebootste API
```
De database-test draait op PGlite met een minimale nabootsing van Supabase (`tests/db/supabase-stubs.sql`: `auth.uid()`, rollen, storage-tabel). Dat is geen echte Supabase: test na het opzetten ook één keer met echte accounts (zie checklist).

**Checklist na het opzetten (10 minuten):** coördinator logt in → huishouden + uitnodiging → familie logt in in een ander browserprofiel → koppelcode → tablet koppelt (privévenster) → oudere stuurt tekst en spraak → kaart verschijnt live → bedrag € 65 → inplannen wordt geweigerd → familie keurt goed → inplannen lukt → noodknop: familie en coördinator zien de rode balk.

## Privacy (GDPR) – zo weinig mogelijk gegevens
- **Wat we bewaren:** voornaam van de oudere, wijk (geen adres), namen en e-mail van familie en team, de vragen (tekst/spraak), bedragen, goedkeuringen met tijdstip en wie, noodmeldingen met tijdstip. Geen rijksregisternummer, geen medische dossiers, geen locatie.
- **Waar:** Supabase-project in de EU. Spraakberichten in een **privé**-bucket; alleen het eigen gezin en de eigen coördinator kunnen ze beluisteren (via tijdelijke links van 10 minuten).
- **Wie ziet wat:** afgedwongen door Row Level Security in de database (getest): een gezin ziet alleen het eigen huishouden, een coördinator alleen de eigen organisatie.
- **AI is optioneel.** Een spraakbericht is een persoonsgegeven en kan gezondheidsinfo bevatten. Gebruik je een AI-dienst, sluit dan een verwerkersovereenkomst (DPA) af, kies bij voorkeur een aanbieder met verwerking in de EU en vermeld dit in je privacyverklaring. Zonder sleutel gaat er niets naar een AI-dienst.
- **Toestemming en uitleg:** laat oudere én familie vooraf tekenen voor deelname (doel, welke gegevens, wie toegang heeft, hoe lang, hoe verwijderen). Sluit met Supabase (en e-mail/AI-diensten) een DPA af; Supabase biedt er een aan.
- **Bewaartermijn (voorstel):** spraakberichten na 90 dagen wissen, vragen na 2 jaar. Dit gebeurt nog niet automatisch (zie beperkingen).
- **Verwijderen:** een huishouden wissen (in de SQL Editor) wist via `on delete cascade` alle vragen, goedkeuringen, meldingen en profielen ervan. Spraakbestanden apart wissen in *Storage → voice/<huishouden-id>/*.
- Vraag een jurist om de noodknoptekst, de voorwaarden en de privacyverklaring na te kijken.

## Bekende beperkingen
- Niet getest tegen een echt Supabase-project: de database en RLS zijn lokaal getest met PGlite, de frontend in testmodus, de Edge Function met Deno tegen een nagebootste API.
- Geen pushmeldingen of sms: meldingen verschijnen in de app (realtime) en optioneel per e-mail.
- Uitnodigingen sturen zelf geen e-mail; de coördinator laat het de persoon weten.
- Geen automatische bewaartermijnen, geen export van gegevens, geen partner-app, geen huishouden wissen vanuit de app.
- De 14-dagen bedenktijd en “Nu starten” uit de demo zitten nog niet in de MVP.
- Koppelcodes: 10 pogingen per uur per toestel; zet voor productie ook CAPTCHA aan voor anonieme logins.
- Realtime herlaadt bij elke wijziging alle gegevens; prima voor 10 gezinnen, niet voor honderden.
