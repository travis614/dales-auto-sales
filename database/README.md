# Dales internal vehicle check-in

The website frontend is in `staff/`, with Supabase Auth and PostgreSQL shared storage. No service-role or database credentials belong in this public repository. Only the project's publishable browser key is in config.js. Access is enforced in the database independently of the UI.

## Setup and operations
- Apply dales_checkin.sql to a clean Supabase database. The migration is already applied to Internal Apps.
- Add each approved employee by creating or inviting their verified Auth identity in the Supabase dashboard. Add their lowercase email and role (manager or technician) in dales_private.staff_access via SQL editor. Disable public sign-ups; require email confirmation; keep passwords unique. Do not grant staff_access table privileges to client roles.
- Staff login: https://dealsatdales.com/staff/; Vehicle check-in: https://dealsatdales.com/staff/checkin/. Legacy /checkin/ forwards to the new app.
- Set the Auth Site URL and allowed redirect URLs to https://dealsatdales.com/staff/ (retain the old /checkin/ URL for old invitation/recovery links) before sending password-recovery/invite links.
- Public page source may be discovered; all records remain private. No customer data or staff passwords are committed.
- Existing ChatGPT-hosted inspections: from the old authorized app choose Export all, then sign in to the new portal and choose Import backup. Existing matching IDs are preserved; no overwrites. Check counts and export a backup before cutting over. Browser origins and old database cannot be automatically accessed by the new portal.
- The app requires connectivity for shared records; pending unsynced changes are session-scoped and can be exported via the sync banner. Resolve conflict copies with management.
- For self-hosted migration, export PostgreSQL and Auth configuration securely; replace config.js with the new Supabase project endpoint and public key or implement an equivalent authenticated data adapter. Keep permission enforcement at the database/server tier.

## Security checks
Sign-in alone is not authorization: a confirmed, non-anonymous Supabase identity must match an enabled staff entry. Manager-only final approval and deletion are checked by PostgreSQL triggers. Revision checks protect against concurrent updates. Anon has no table access. Do not expose the private schema through the Data API.

## Staff management and profile
- Apply dales_staff_management.sql after dales_checkin.sql and deploy supabase/functions/dales-staff-admin as the dales-staff-admin Edge Function (verify_jwt disabled at gateway; the function verifies each supplied access token with Auth before checking the manager role in PostgreSQL).
- Managers use /staff/management/ to create accounts with initial passwords, invite by email, authorize existing verified identities, change roles, deactivate or restore access. Deactivation preserves user identity and inspection history. Self-demotion and self-deactivation are blocked. Management changes are audited in the private schema.
- Invitations require working Supabase email delivery and authorized redirect URLs. Initial passwords are transmitted over HTTPS to Auth and are not stored by the application. Share them securely and ask the employee to change them.
- Employees use /staff/profile/ to update their name, phone, job title, and password. Authorization roles and login email are not editable there.
- Apply dales_staff_account_lifecycle.sql before deploying the updated staff administration function. Managers can permanently delete a login and profile (including suspended or pending users), preserving inspection history. Deletion disables access first; failed deletion remains disabled and can be retried. Pending invitations can be resent; confirmed accounts receive password reset links. Resending does not restore suspended access. Set the Supabase Site URL and redirect allowlist to the production staff URL before sending fresh emails.
- The federal Buyers Guide print actions use the supplied FTC form pages 1 and 3 at US Letter size, with AS IS checked, vehicle identifiers and stock number filled from the inspection. Before printing, confirm the warranty disclosure matches the sale; use the correct alternate guide if not. The standalone option is intended for duplex/actual-size printing; the combined option appends both guide pages to the internal report. Dealer contact defaults are in staff/buyers-guide.js; the optional public email is editable per vehicle.
