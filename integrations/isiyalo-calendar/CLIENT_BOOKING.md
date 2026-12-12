# Signed-in client appointment requests

Apply `client-booking.sql` after registration and the email integrations. The migration preserves the anonymous calendar restriction. Four authenticated RPCs expose only booking-enabled practitioner names/professions, available 30-minute slots for one South African date within 90 days, request submission and the caller's own appointment history.

Each API checks a current verified non-staff session and completed adult client profile. Submission derives the client name/email from that account, validates the exact published slot again, records appointment-policy acknowledgement and links the request privately to its owner. The existing administrator-only client-contact API remains administrator-only. No caller-supplied email, client identity, clinical label or private note is accepted.

A shared private reservation ledger covers every pending request and booked/blocked calendar event, including staff/admin writes. PostgreSQL exclusion constraints prevent overlaps for either practitioner or room. Practitioner acceptance replaces its own pending hold with an event in one transaction; failure rolls back the hold removal. Decline or cancellation releases the reservation. Historical overlapping pending requests would make the migration fail rather than silently remove them.

The centre retains practitioner acceptance before confirmation. Existing request, confirmation/change/cancellation emails and reminders use the linked contact and its email preference. Clients can refresh their own safe history, including current event dates after rescheduling. Changes/cancellations are arranged with the centre under the existing appointment policy.

The page lists only active, published practitioners with verified staff accounts and published future hours in active rooms. No fictional calendars or availability are created. Until real calendars are published, the page shows a contact-the-centre empty state.

Requests are idempotent for the same pending slot/account, limited to three future pending requests and five new requests per hour per account. This prevents a single account reserving the entire calendar. Server checks apply to every request regardless of frontend state.

Deploy `client.html`, `client-account.js`, `client-booking.js` and `client-booking.css` together. The component clears history/slots on sign-out and ignores stale responses. Rollback tests in `tests/client-booking-database.sql` use synthetic data and no network delivery; every fixture is rolled back. No real client account is used for testing.
