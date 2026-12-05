# Isiyalo intake backend — prepared, not deployed

No Supabase project is linked. The visible connection listed FareMap and XIGAZENI, not an Isiyalo project. Do not apply this to either unrelated project. `ISIYALO_INTAKE_ENABLED` defaults to off. No real submission has been stored or tested on a hosted database.

## What is prepared

- `schema.sql`: additive intake table with RLS; no anonymous table privileges or client writes. Staff SELECT requires a current Auth session, verified non-anonymous account, and authoritative `auth.users.raw_app_meta_data.isiyalo_staff = true`. The authorization helper is in a non-exposed private schema with a fixed empty search path; no user-editable metadata is trusted. Service-role credentials remain exclusively on the server.
- `supabase/functions/submit-isiyalo-intake/`: bounded, validated, write-only public request handler using built-in server credentials. It stores exact consent and owner-supplied appointment-policy snapshots with signature date and server acceptance time. An unpredictable client UUID makes retries idempotent; a changed payload cannot reuse an existing receipt. It never returns clinical answers.
- Full clinical intake and the supplied treatment-consent statement apply only to Tsholofelo counselling. Other providers receive a contact enquiry with a distinct administrative consent, not the Tsholofelo clinical consent. Clients under 18 are directed to contact the centre for the appropriate guardian consent rather than signing the adult form.
- No external messages, analytics, patient accounts, payment links or booking calendars. Receipt means the enquiry was stored; it does not confirm an appointment or payment.

## Frontend contract

POST JSON to `https://<confirmed-project>.supabase.co/functions/v1/submit-isiyalo-intake`. This public write-only endpoint needs no patient token. The deployment configuration intentionally sets `verify_jwt = false` for this function only, because patients have no accounts. It performs no read or update for callers; CORS allowlisting is a browser restriction, not caller authentication.

Required fields:

```json
{
  "submissionId": "a fresh crypto.randomUUID() UUID v4",
  "provider": "tsholofelo",
  "service": "counselling",
  "fullName": "Client full name",
  "dateOfBirth": "1990-01-01",
  "phone": "0810000000",
  "email": "",
  "preferredContact": "whatsapp",
  "consent": true,
  "consentVersion": "tsholofelo-consent-2026-12-04-v1",
  "termsAccepted": true,
  "policyVersion": "2026-12-04-v1",
  "signatureName": "Client full name",
  "signatureDate": "today in Africa/Johannesburg, YYYY-MM-DD",
  "website": ""
}
```

Provider/service mappings are authoritative in `validation.mjs`:

| Provider | Service values |
| --- | --- |
| `tsholofelo` | `counselling` |
| `umusa` | `mediation`, `parenting-plan`, `voice-of-child` |
| `isiyalo` | `clinical-psychology`, `practicecare`, `room-hire`, `community`, `workshops` |

Preferred contact is `whatsapp`, `call` or `email`; its matching phone/email field must be supplied. All requests may include `enquiry` (max 2000 characters; instruct nonclinical enquirers not to include medical or confidential details). Contact-only requests must omit clinical fields or send empty strings/empty challenge array. Their `consentVersion` must be `contact-request-2026-12-04-v1`.

Optional Tsholofelo-only fields: `address` (500), `emergencyContactName` (160), `emergencyContactPhone` (40), `reason` (3000), `challenges` (values below), `otherChallenge` (500, only with Other), `previousCounselling` (`yes`/`no`/empty), `previousCounsellingDetails` (2000), `goals` (3000), `emotionalWellbeing` (2000), `medication` (`yes`/`no`/empty), `medicationDetails` (2000, required only when yes), `medicalConditions` (2000). DOB is required for the clinical form. Emergency name/phone must be paired. Do not persist answers to localStorage, URLs, analytics, logs or broad email/WhatsApp notifications.

Challenges: `Stress`, `Anxiety`, `Relationship difficulties`, `Grief/Loss`, `Emotional overwhelm`, `Family issues`, `Self-esteem challenges`, `Spiritual concerns`, `Other`.

Only show success after HTTP 201/200 JSON `{ "ok": true, "reference": "ISI-...", "duplicate": false }`. Keep the same UUID when retrying an uncertain network result. A changed submitted request needs a fresh UUID. Errors contain `ok:false`, `code`, `message`; render message as text, never HTML. 503 `intake_unavailable` means keep the form unavailable and offer the approved contact method. Never claim receipt from a local preview action.

## Activation on the correct project

1. Confirm the exact Isiyalo project, inspect its current tables, grants, issues and function settings, and back up any existing related schema before merging this additive draft. Confirm the centre's privacy notice, record-retention period, staff access, the administrative consent wording and adult/guardian workflow. This package does not assert legal compliance.
2. Supabase CLI was not installed locally, so the SQL is a reviewed draft named `schema.sql`, not a fabricated timestamp migration. With the chosen official CLI pinned and available, inspect `supabase --help`, `supabase migration --help`, and `supabase migration new --help`; generate a migration and place the reviewed SQL in that generated file. Apply only to the confirmed project after reviewing drift. Run grants/RLS allow-and-deny checks and Supabase issues/advisors before activation. No database test was possible here without that project.
3. Assign `isiyalo_staff:true` only in each authorized verified staff user's **app_metadata**, using the Dashboard/Auth admin API. No public signup page is included. An ordinary authenticated user must see no rows. Staff can review via an appropriately authorized client; project owners can review records in the Dashboard. SQL/Dashboard access has project-administrator privileges and is separate from the browser RLS policy.
4. Deploy the function files and the function-only `verify_jwt=false` setting. Set exact `ISIYALO_ALLOWED_ORIGINS` and keep `ISIYALO_INTAKE_ENABLED=false` until verified. Never expose the built-in service-role key in public config. Add a perimeter rate limit or CAPTCHA before accepting real public intake; body limits, an origin allowlist and honeypot alone are not robust abuse protection.
5. Test a synthetic adult intake; verify exact policy text/versions, repeat submission ID, changed-payload conflict, rejection of missing acceptance, invalid dates, and another origin. Test anon/no-staff SELECT and all anon mutations are denied; test a staff account can SELECT; remove staff flag/session and confirm access is immediately denied. Document record deletion/retention operations separately; no automatic deletion is supplied.
6. Turn on server `ISIYALO_INTAKE_ENABLED=true` and frontend readiness only after the tests above and the centre's privacy/access decisions are complete. Use a server-confirmed receipt. This task made no deployment, hosted schema changes or real client submission.

Rollback: turn off frontend readiness and server `ISIYALO_INTAKE_ENABLED`; preserve stored records while investigating. Do not drop the table as a routine rollback.

## Local verification

`node --test tests/validation.test.mjs` passes 5 essential tests, covering policy/version tampering, provider segregation, clinical dates/guardian routing, contacts/signature, honeypot and bounds. The Edge runtime, SQL and hosted RLS still require the activation checks above.

Documentation checked: [Edge Function authentication](https://supabase.com/docs/guides/functions/auth), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), and [Supabase changelog](https://supabase.com/changelog). No relevant breaking change affected the plain REST server implementation.
