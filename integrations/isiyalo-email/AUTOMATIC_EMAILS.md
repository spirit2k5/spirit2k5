# Automatic booking and practitioner emails

Apply `schema.sql` first, then `automatic.sql` and `invitations.sql`. Existing hosted installations with the foundation already deployed need only the latter two migrations. Deploy `isiyalo-email-admin`, `isiyalo-email-worker` and the updated calendar `isiyalo-team-admin` with their relative dependencies. The signed provider webhook stays unchanged.

For client booking delivery, reminders and account recovery, follow with `client-emails.sql` and `password-reset.sql`. Deploy the updated worker/admin dependencies and the `isiyalo-password-reset` function. Publish the staff contact controls and `reset-password.html` / `reset-password.js` together.

## Connected actions

| Actual system action | Email recipient |
| --- | --- |
| Administrator creates a pending room booking request | Assigned verified, active practitioner and the configured administration mailbox |
| Practitioner accepts or declines | Administration mailbox; acceptance also creates the practitioner appointment notification |
| Confirmed room appointment is created or its scheduling details change | Assigned verified, active practitioner |
| Confirmed room appointment is cancelled | Assigned verified, active practitioner |
| Administrator creates a practitioner account | New practitioner's invitation email with the existing private password-setup link |
| Administrator links a client contact and enables appointment emails | Client request acknowledgement or confirmation for the current booking state |
| A linked client booking is accepted, declined, rescheduled or cancelled | Client email reflecting that actual state |
| A confirmed appointment is due within 24 hours | One reminder for each eligible client/practitioner and current appointment/contact version |
| An eligible existing account requests password recovery | A private recovery link delivered directly through Resend |

Blocked time, unchanged saves and clinical/private note edits do not create notifications. Preferences and the sending switch are checked before queueing and again before submission. Missing, unverified, inactive or suppressed recipients are skipped without rejecting the booking. The operations mailbox can be the owner's confirmed delivery-tested mailbox even before a permanent admin Auth account is created.

The database queues committed booking changes. A uniquely named `isiyalo-email-worker` cron job wakes the server once per minute when work is eligible. Each wake uses a random five-minute, single-use token whose hash is stored privately; no permanent provider or service-role credential is placed in cron text or the HTTP request queue. The Edge worker has no public-key or arbitrary-recipient dispatch action. It sends a bounded batch using the same durable leases, provider idempotency keys, payload fingerprints, suppression handling and five-attempt / 23-hour retry bounds as manual dispatch. Failures remain visible in administrator history.

Invitation links are generated only after an authorized administrator creates the membership. The short-lived activation token stays in function memory and the actual email, never in email history or the database outbox. The practitioner chooses their own password on the existing staff page. If delivery is rejected or uncertain, the account remains created and the administrator sees the private fallback link. Do not recreate the account or resend an ambiguous invitation blindly. Invitations with uncertain outcomes require review rather than automatic retry.

## Activation and checks

The configured `RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET`, owner-confirmed test recipient, reply-to and signed successful test delivery are required before enabling. The live email switch is available in the administrator's notification settings. Saving preferences preserves the selected sending switch. Changing reply-to or the controlled recipient requires a new verified delivery before enabling again.

Run the focused Node tests and hosted rollback SQL in `tests/automatic-database.sql`. Its synthetic recipients use `.invalid`; all fixtures and queued rows roll back. It checks automatic transitions, duplicate/no-op behavior, full scheduling fingerprints, disabled preferences, suppression and worker token replay/expiry/grants. No real email is sent by rollback SQL.

Client contacts are now linked privately to booking requests and their accepted appointments. The administrator can add the contact while requesting an appointment or use **Client emails** on an existing record to edit the address and notification preference. Only a current verified administrator can read or change those contacts. They are not exposed through public calendar/profile data or included in outbox template variables. Blank contact fields with notifications off remove the association; opt-out, contact changes, cancellation and rescheduling invalidate stale queued client messages.

Reminders are controlled by the existing reminders preference. The scheduler checks booked appointments within the next 24 hours, at least five minutes after creation, and deduplicates each eligible recipient against the current source/contact version. Private note edits do not produce reminders. Past or cancelled appointments and suppressed recipients are excluded. The scan is bounded and runs even when the previous outbox was empty.

Account recovery uses a fixed destination on the published preview, Supabase-generated recovery links and direct Resend delivery. The public endpoint gives the same generic response for unknown, ineligible and rate-limited addresses. Server-side recipient and global rate limits apply before account lookup. Only verified existing staff/client accounts qualify. Reset links are held in request memory and the actual email, not in history or the outbox; ambiguous sends require review. The page clears the URL fragment, asks for an explicit verification click, verifies the one-use recovery token and lets the user choose a password. It then requests global sign-out. This route does not depend on Supabase SMTP configuration and does not accept caller-supplied redirect destinations.

Adult client self-registration is enabled through the email-first verification flow described in `CLIENT_REGISTRATION.md`. Clinical intake and the public calendar remain disabled. The centre still arranges bookings through the existing staff workflow. Domain hosting, general Supabase Auth SMTP and Auth redirect settings are unchanged. Reassigning an existing record notifies the newly assigned practitioner; a separate email to the previous practitioner is not currently implemented.

To pause all automatic delivery, turn off the administrator's automatic email switch or set `public.isiyalo_email_settings.enabled=false`. Keep history and the outbox for review; do not delete them as routine rollback. Cron remains idle when sending is off or no work is eligible.
