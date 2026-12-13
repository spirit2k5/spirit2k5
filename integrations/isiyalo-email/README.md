# Isiyalo email integration

On 13 December 2026, invitation delivery was extended to active administrators as well as practitioners, using the corresponding role's email preference and a neutral staff-login template. All four owner-approved initial staff invitations were confirmed delivered by the provider webhook. The hosted rollback checks cover both roles, including opt-out, inactive/verified/old accounts, suppression, and one-shot delivery metadata without retaining activation tokens.

This additive integration targets Supabase project `zshpbytvptwqhbsdxftg`. Sending starts **disabled**. Applying the schema creates no emails, database triggers or scheduled jobs. Apply `automatic.sql` and `invitations.sql` afterward to install the verified automatic staff booking queue, scheduled worker and practitioner invitations. See `AUTOMATIC_EMAILS.md` for activation and current coverage. Source files alone do not establish hosted deployment or delivery.

Apply `schema.sql` after the existing Isiyalo calendar and booking-request migrations, then run `tests/database.sql`. The latter uses synthetic `.invalid` addresses, no network calls and a final `ROLLBACK`. It covers grants/RLS, current admin revocation, recipient confirmation, disabled dispatch, atomic claims, deduplication, retry bounds, payload changes, permanent failures, provider replay, out-of-order bounce/complaint events and the five-actions-per-minute guard. Locally, the schema and this test script also passed PGlite with the existing calendar migrations and a minimal Supabase Auth/role scaffold; hosted SQL remains the authoritative deployment check.

Deploy both Edge Functions with `supabase/config.toml`. They pin Supabase JS `2.120.0`. Built-in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` stay server-side. The owner must supply `RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET` through Supabase secrets. Save secrets only through the authenticated Supabase server-secret interface; never put them in this repository or reports. The Resend domain is `isiyalowellness.co.za`; sender display name is `Isiyalo Wellness Centre`, and templates select `noreply`, `bookings`, `notifications` or `admin` at that domain. Verified sending-domain DNS does not create receiving mailboxes. A reply-to mailbox must separately exist and be monitored.

`isiyalo-email-admin` accepts POST JSON only from the exact HTTPS origins `spirit2k5.co.za`, `isiyalowellness.co.za` and `www.isiyalowellness.co.za`. Each request requires a Bearer user JWT, verified remotely with Auth `getUser`, followed by a current admin membership query under the caller's RLS/session. A service-role JWT is not accepted as admin identity. Neither browser role metadata nor a merely decoded JWT authorizes anything.

| Action | JSON fields and behavior |
|---|---|
| `status` | No other fields. Returns settings, latest 100 history rows, credential presence and test gates. |
| `history` | Optional `search` (recipient or subject, max 80 characters), `status`, `category`. Admin-only. |
| `settings` | `replyTo`, `adminRecipient`, `testRecipient`, `enabled`, optional `preferences:{booking,practitioner,admin,reminders}` booleans. The UI saves `enabled:false`. |
| `test` | No arbitrary address or body. Sends only to the configured, owner-confirmed test recipient, including while general sending is disabled. Same-minute requests deduplicate. |
| `retry` | `id`. Only a queued temporary/ambiguous failure with fewer than five attempts and an original attempt less than 23 hours old is eligible. Accepted/permanent failed/bounced/complained messages are never resent. |
| `dispatch` | No other fields claims one waiting message; optional `sourceType:request/event`, `sourceId` UUID, `recipientKind:practitioner/admin` enqueues an existing staff source first. Requires enabled settings. |

Each mutation uses a database-backed five-actions-per-minute per-admin guard. Requests are streamed with a 4 KiB bound, and the public webhook has a 64 KiB bound. No endpoint accepts arbitrary recipients, subject lines, freeform messages, sender identities or HTML.

The settings table exposes no authenticated write grant. Only trusted server operations change settings. The API cannot self-confirm a test recipient. Once the owner has explicitly confirmed an actual controlled address, a trusted operator can mark that exact already-configured recipient as confirmed using a narrow guarded update:

```sql
-- Replace the literal with the owner-confirmed actual address; never use a placeholder live.
update public.isiyalo_email_settings
set test_recipient_confirmed=true,enabled=false,delivery_verified_at=null,updated_at=now()
where singleton and test_recipient='OWNER_CONFIRMED_ADDRESS';
```

Changing the test recipient clears confirmation and delivery verification. Changing reply-to clears delivery verification. Enabling requires current confirmed recipient, reply-to, a signed `email.delivered` event for the current test configuration, and both provider secrets. A later test bounce/complaint/suppression clears the verification gate and disables sending. Hosted deployment evidence is recorded separately in the completion report.

`isiyalo-email-webhook` accepts provider POSTs at `/functions/v1/isiyalo-email-webhook`. Configure Resend to send `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.failed`, `email.bounced`, `email.complained` and `email.suppressed`. It verifies raw-body Svix HMAC-SHA256 using the server-only secret, a five-minute timestamp bound, all supplied v1 signatures and constant-time byte comparison. Signed event IDs are durably deduplicated. Unknown message IDs return 503 so provider retries can resolve a send-response race. Delivery-state precedence keeps bounces/complaints/suppressions from being overwritten by older sent/delivered events. Those recipients are suppressed from future enqueue/claims. Payloads, addresses and upstream errors are not logged.

Claims use row locks, leases and `SKIP LOCKED`; Resend requests use a durable per-history `Idempotency-Key`. The private outbox stores only reference, appointment timestamp and practitioner display name plus a SHA-256 fingerprint of the exact provider body. It never stores clinical bodies, client details, calendar title/private notes or service labels. The body is regenerated from versioned fixed templates; a changed fingerprint requires review instead of reusing a key for changed content. There is no automatic retry loop. Ambiguous failures retain the same key/body inside a conservative 23-hour window; older unresolved sends require human review. See [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys) and [webhook verification](https://resend.com/docs/dashboard/webhooks/verify-webhooks-requests).

The original foundation supports four staff booking notifications: pending request to its verified active practitioner, pending request to the configured matching verified active administrator, booked event to its practitioner, and cancelled event to its practitioner. Both enqueue and claim recheck authoritative Auth/membership/profile/source state. The booking tables have no client association or contact address, and client accounts are disabled. Client booking confirmations, reminders, intake/contact notifications, client lifecycle sends therefore remain template previews/future integrations. Practitioner invitations are connected by the automatic integration. No client recipients or clinical content are inferred. The follow-up automatic integration installs tested staff triggers and a scheduled delivery worker.

Local checks:

```powershell
node --test integrations/isiyalo-email/tests/*.test.mjs
node --check integrations/isiyalo-email/supabase/functions/isiyalo-email-admin/index.ts
node --check integrations/isiyalo-email/supabase/functions/isiyalo-email-webhook/index.ts
```

After deployment, separately verify rejection of unauthenticated/forged JWT requests, ordinary users, revoked administrators, oversized bodies and invalid webhook signatures. Positive SMTP/API delivery, signed delivery receipt and first-real-admin login require the owner's real controlled addresses and credentials. Preserve original website identity and hosting; this integration does not move the official domain or invent auth callback routes.
