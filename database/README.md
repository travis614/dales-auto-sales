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
