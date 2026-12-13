# Isiyalo staff scheduling

Applied to `zshpbytvptwqhbsdxftg` in Isiyalo Management. On 13 December 2026, the owner-approved first administrator and three practitioners were added, with all four private password-setup invitations confirmed delivered. The existing rooms are now Counselling Room and Family Room. The practitioners have approved published profiles and saved room defaults, but no availability windows or appointments were created. They remain unavailable for online booking until they activate their accounts and explicitly publish working times; dates can be entered week by week. The administrator can monitor and manage all calendars. The one-time provisioning endpoint is closed with HTTP 410; normal invitations continue through the protected team-admin function. Clinical intake stays disabled and separate.

Apply `room-defaults.sql` after the base calendar schema. Its nullable `default_room_id` suggests a room in new staff forms without reserving it, publishing hours, or limiting later room choices. Existing RLS still limits profile changes to administrators. The earlier installation and bootstrap notes below describe the initial setup process.

## Contract

Tables (all in `public`):

| Table | Fields used by the staff UI |
|---|---|
| `isiyalo_team_members` | `user_id`, `role` (`admin`/`practitioner`), nullable `practitioner_id`, `active` |
| `isiyalo_practitioners` | `id`, `display_name`, `profession`, `published`, `active` |
| `isiyalo_rooms` | `id`, `name`, `active`; Room 1 and Room 2 initially |
| `isiyalo_availability_windows` | `id`, `practitioner_id`, `room_id`, `starts_at`, `ends_at`, `published` |
| `isiyalo_calendar_events` | `id`, `practitioner_id`, nullable `room_id`, `starts_at`, `ends_at`, `status` (`booked`/`blocked`/`cancelled`), `title`, `private_note` |

Use ISO UTC/timestamptz and display `Africa/Johannesburg`. Start/end use `[start,end)` so adjacent appointments are allowed. A booked event requires a room. A practitioner-only absence can be `blocked` with no room. Exclusion constraints reject overlaps on either practitioner or room across booked/blocked events; cancelled events do not reserve either resource. Availability windows cannot overlap for the same practitioner and room. They advertise possible working times and do not themselves reserve rooms.

Active verified practitioners can manage only their own windows/events. Appointments are cancelled rather than deleted, retaining calendar history. Admins can monitor/manage all calendars, rooms and profile publication. Authenticated clients cannot create or reassign memberships directly. Authorization checks current authoritative membership, verified non-anonymous Auth account and current session, rather than `user_metadata`. Deactivating membership or its practitioner profile revokes calendar access even for an older JWT. Public profile names/qualifications still need the centre's approval before publication.

Public RPCs:

- `isiyalo_public_practitioners()` → `{id,display_name,profession}[]`, published active profiles only.
- `isiyalo_public_availability({practitioner_id,date_from,date_to})` → `{practitioner_id,room_id,room_name,starts_at,ends_at,status}[]`, 30-minute slots fully contained in explicitly published windows, active room/profile, date range maximum 31 days. `status` is exactly `Available` or `Booked`. Any active event occupying the room **or** practitioner marks the slot Booked. Unknown/closed times return no slot. No event title, notes, client details, email, team identity or booking ID is returned. Show the public slots as informational; intake requests never reserve calendar slots.

## Admin-created logins

Function `isiyalo-team-admin` uses `npm:@supabase/supabase-js@2.120.0` (exact pin). `verify_jwt=false` permits modern publishable keys at the gateway; the function independently validates the Bearer JWT through Auth `getUser`, then uses RLS to verify the current caller is an active administrator. Never deploy without this own authentication. Built-in server service-role credentials are never sent to the browser.

POST JSON `{email,displayName,profession,role}` (`role` admin/practitioner). A practitioner requires profession. Result: `{ok:true,userId,practitionerId,activationUrl}`. The function reserves each email uniquely, refuses any existing Auth email/member rather than reassigning it, generates an Auth invite **without sending email**, and atomically creates the unpublished profile/membership. On a profile/membership failure it cleans up only the newly created unconfirmed, never-signed-in orphan invite; an unsafe/failed cleanup retains the reservation for administrator investigation instead of replaying it. No token/email/upstream error is logged.

The administrator privately shares the returned sensitive one-use activation link. The token is in the URL fragment (`#token_hash=…&type=invite`), not the request query. Staff frontend must read it, immediately remove the fragment with `history.replaceState`, verify `auth.verifyOtp({token_hash,type:'invite'})`, then let that user set their own password with `updateUser`. Do not print, log, store in localStorage, or publish activation links. Return `Cache-Control:no-store`; set `Referrer-Policy:no-referrer` on the staff page. This avoids relying on Auth redirect allowlist URL matching.

## Apply and bootstrap

1. The hosted project has `schema.sql`, followed by `policy-selects.sql` and `calendar-cancellations.sql`. On a fresh confirmed project apply them in that order. These migrations add tables and adjust policies without replacing stored data. No fabricated timestamp migration is supplied; hosted migrations are tracked by Supabase. Use the installed CLI's `migration new --help` and generated migration filenames if tracking through CLI.
2. `tests/database.sql` passed on the hosted project. Its synthetic fixtures and checks are transactionally rolled back. They cover RLS, role spoofing/revocation, own calendar CRUD, room/practitioner exclusion constraints, back-to-back times, published availability and public field minimization. Run project security advisors/issues after future changes. The separate first-admin activation/sign-in flow still awaits a real email address.
3. Once the owner supplies the actual first-admin email, create/invite that exact verified staff Auth account with the owner's approval. Bootstrap its membership from the trusted Dashboard/SQL using its actual Auth UUID: `insert into public.isiyalo_team_members(user_id,role) values ('ACTUAL_AUTH_USER_UUID','admin');`. No placeholder or fake administrator should be inserted. The first admin can then use the protected function to create practitioners/admins. Disable public self-signup in Auth before launch; there is no public signup UI.
4. Deploy the function with its config and pinned SDK; do not include any keys in source. Confirm ordinary users and unauthenticated calls cannot invoke invitations, existing active accounts cannot be reassigned, concurrent duplicate invitations produce one membership, failed profile creation cleans up the orphan, and activation then password setting works. No email was sent here. Set owner-approved invitation retention/recovery procedures; completed reservations intentionally prevent accidental re-invitation/reassignment.
5. Publish approved profiles and availability windows. Book client sessions only when staff confirm an actual appointment; a request receipt or payment hold is not automatically a booked event.

Local checks: `node --test tests/invitation.test.mjs`; `node --check supabase/functions/isiyalo-team-admin/index.ts`. No live invitation test is possible until a real admin exists. RLS and DB constraint tests require the project; do not represent local JavaScript tests as hosted DB verification.

## Intentional public projection

The security advisor flags the two deliberately public `SECURITY DEFINER` read projections for anonymous and signed-in callers. These functions are the narrow public API: their fixed search paths, bounded date range and fixed return fields expose published identities and availability only. They do not grant table access. The [anonymous definer-function guidance](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable) and [signed-in guidance](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable) explain these warnings. The duplicate SELECT-policy performance finding was resolved by the follow-up policy migration. Re-review these deliberate projections whenever their fields or queries change.

## Browser operation

`staff.html` uses the locally hosted official SDK 2.120.0. Auth sessions and demo data stay in memory, not localStorage. Sign-out clears edited appointment fields, record identifiers, profile lists, invite links and the rendered calendar. Controls lock while requests load. The public page does not load the SDK; it calls only the public projection RPCs and refreshes published availability once per minute while visible. Same-time slots offered in different rooms are collapsed: the practitioner is Available if at least one offered room is free.

No new rendered Chrome/mobile verification was performed because Chrome-only browser control was unavailable. Local DOM tests cover demo isolation, form clearing, conflicting entries and loading controls; hosted SQL tests independently cover the real authorization and conflict rules. The first real admin login and activation workflow remains pending the owner's new email addresses.
