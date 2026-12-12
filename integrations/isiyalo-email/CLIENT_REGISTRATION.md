# Email-first client registration

The client account page uses the deployed `isiyalo-client-registration` endpoint to request an email verification link. The initial form accepts only an email address, adult/self-registration confirmation and the exact current privacy notice version. It never receives a chosen password. The server generates a strong, unknown initial Auth password and sends a fixed verification link through Resend.

The page removes the token-bearing fragment, requires an explicit verification click, then lets the verified email owner choose a password and complete their name and privacy acknowledgement. A current verified, non-staff session is required to complete the client profile through `isiyalo_complete_client_registration`. Public registration cannot assign staff membership, read another client's profile, or bypass the adult/current-notice checks. Pending verification and sending records stay private, with rate limits before account lookup and generic responses to avoid exposing existing accounts.

The form records privacy notice version `client-privacy-v2-2026-12-12`. The notice describes actual account data, hosting and email providers. The centre handles personal-information questions and account closure requests through its published contact details. No legal-compliance certification or named Information Officer approval is asserted by the application.

Existing staff, invited and unrelated Auth accounts are not reassigned by registration. A verification resend is limited to an unverified account previously bound to this registration flow. After verification, an unfinished registration can use password recovery if the page was closed before profile completion. Verification tokens and generated/chosen passwords are not stored in email history, profile records or the outbox.

Apply `client-registration.sql` after the earlier email/client-contact/recovery migrations. Deploy the new function with its helper, email helpers and templates. Deploy the email-admin function with the updated history category list. Publish `client.html`, `client-account.js` and `client-privacy.html` together. The general Supabase SMTP configuration and production-domain hosting do not need to change for this flow.

Hosted rollback tests are in `tests/client-registration-database.sql`; Node helper/frontend checks use the existing test globs. Deployment and a controlled real verification/password/profile/sign-in check must be recorded separately from source tests. Preserve delivery history while removing disposable test accounts and their private registration rows.

Signed-in client appointment requests are enabled through `../isiyalo-calendar/CLIENT_BOOKING.md`. Clinical intake and anonymous public calendars retain their existing launch settings. Creating a client account does not confirm an appointment or consent to treatment.
