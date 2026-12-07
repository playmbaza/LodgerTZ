# LodgeLedger TZ — Supabase backend

The ordered migrations add operational records, invitation and account lifecycle controls, System Administrator access, owner registration and approval, jurisdiction assignments, audit trails, and private document storage. System Administrator AAL2/MFA enforcement has been temporarily disabled by a follow-up migration, which permits active administrators to access all admin RLS/RPC operations after password sign-in. Restore MFA before production use. The linked hosted database has this migration applied; the project’s PGlite tests also pass. Hosted security advisors reported 65 callable `SECURITY DEFINER` function warnings and that leaked-password protection is disabled; review these before production use.

## Local Supabase setup

Install Docker Desktop and the Supabase CLI. From the project root:

```powershell
npx supabase start
npx supabase db reset
```

`db reset` destroys and recreates the local database. Use it only against a disposable local stack. Seeding is disabled: reset applies migrations only and creates no sample lodges, rooms, guests, or accounts. Do not reset production.

Copy the Edge Function environment template and replace every placeholder:

```powershell
Copy-Item supabase\functions\.env.example supabase\functions\.env
npx supabase functions serve
```

`OWNER_RATE_LIMIT_HMAC_KEY` must be a unique random secret of at least 32 characters. The two invite redirect URLs must point to the app’s `/set-password` route and be allowed in Supabase Auth’s redirect URL configuration. The `.env` file is Git-ignored; never commit actual secrets. For hosted Edge Functions, configure the same named secrets through the Supabase Dashboard or `supabase secrets set`, using environment-specific values.

For frontend Auth, set only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`. Never use the service-role or database password in browser code.

## Provision the first System Administrator

Public Auth signup is disabled. Bootstrap the first System Administrator with the server-side script; do not insert an admin profile manually. Use a verified email address and a trusted `/set-password` redirect. In PowerShell, set the following only in the current process or an approved secret manager:

```powershell
$env:SUPABASE_URL = 'https://YOUR_PROJECT_REF.supabase.co'
$env:SUPABASE_SERVICE_ROLE_KEY = '<server-only secret>'
$env:ADMIN_EMAIL = 'admin@example.com'
$env:ADMIN_FULL_NAME = 'Authorized Administrator'
$env:ADMIN_INVITE_REDIRECT_URL = 'https://YOUR_APP_HOST/set-password'
npm run bootstrap:system-admin -- --invite
```

Complete the emailed invitation and verify the email. Then set the returned Auth user ID and run:

```powershell
$env:ADMIN_USER_ID = '<verified Auth user UUID>'
npm run bootstrap:system-admin -- --activate
```

The bootstrap RPC is one-time and executable only by `service_role`; it checks the verified Auth email, writes an audit record, and does not create a password. System Administrator MFA is currently not required for `/admin`; active profile role and account status are still checked. Rotate any credentials that have been pasted into a chat or committed.

## Owner registration and staff provisioning

1. Configure the `owner-registration` and `admin-provision-user` Edge Function secrets and deploy those functions only after migration review and staging validation.
2. Applicants use `/register`; the public function rate-limits hashed email/network identifiers and sends an invitation without exposing whether an account exists.
3. Invitees set a password at `/set-password`. Auth email confirmation activates eligible invited staff accounts; owner accounts remain pending until business documents and a lodge application are reviewed.
4. System Administrators can also use Admin → Lodges → Register lodge to invite a new owner and prepare their first-lodge application in one flow. The owner must verify their email, complete the application, and upload the required documents before approval creates the lodge.
5. Owners submit lodge details and upload a business license and TIN certificate. Documents are private, limited to 10 MiB and PDF/PNG/JPEG, and accessible only to the applicant and active System Administrators.
6. Before owner approval, an Administrator must create the region → district → council → ward hierarchy. The approval RPC requires both documents to be verified and the application’s location to exactly match an active ward.
7. Existing lodges must be explicitly mapped to a matching active ward before jurisdiction-scoped officers can see them. Profile `region`/`council` text alone grants no government access.
8. Administrators create and verify government institutions, register active TRA offices, and invite officers through the Admin portal. Council and TRA scope comes only from active, verified assignments. Owners can invite or suspend receptionists for their own active lodges.

Do not fabricate official institutional details or claim TRA/GePG integrations. The application stores no government submission result.

## RPC contract
`check_in` accepts p_room, p_name, p_phone, p_id_type, p_id_number, p_residence, p_nationality, p_purpose, p_nights, p_request (UUID idempotency key). Returns stay UUID.
`check_in_with_payment` wraps check-in and an optional first payment in one database transaction.
`record_payment` accepts p_stay, p_amount (integer TZS), p_method, p_request. Returns payment UUID.
`check_out` accepts p_stay. `mark_clean` accepts p_room.
`create_reservation` and `cancel_reservation` manage receptionist reservations with room locking and overlap checks. Reservation contact details are readable only by the assigned receptionist.
`extend_stay` records an idempotent extension and rejects overlapping reservations or stays.
`request_refund` creates an internal request; `authorize_refund` requires the lodge owner. Neither function sends money or confirms provider settlement.
`create_internal_receipt` creates internal receipt metadata only; it is not an official fiscal receipt.
`open_staff_shift` and `close_staff_shift` create a receptionist's shift and reconcile cash payments recorded during that shift.
`record_expense` writes a lodge-owner expense and an immutable ledger entry.
`calculate_municipal_levy` only uses a rate explicitly marked verified and accompanied by a legal source. No rates are seeded or hardcoded.
`create_inspection`, `create_audit_notice` and `mark_notification_read` are internal records only; they do not represent official government submissions or notices.
`dashboard` accepts p_from and p_to ISO timestamps (exclusive end). Returns authorized aggregate rows. Booked turnover and booked nights are attributed to check-in date, not accrued revenue. Cash collected includes all payment methods.
`submit_return` accepts p_lodge, p_period (first day of month), p_turnover. Creates internal declaration only, not government submission.

## Verification

Run `npm run test:db` for migration execution and selected RLS, account lifecycle, jurisdiction, and transactional RPC checks in PGlite, including active-admin access at AAL1. Then run the unit, typecheck, lint, build and E2E scripts in the root README. PGlite is not the Supabase runtime: when Docker is available, apply migrations to a disposable local stack and run the SQL tests. The linked hosted migration history and an AAL1 dashboard RPC call were verified. Hosted advisors reported the warnings described above. Do not use database reset on a hosted project.

## Scope and limitations

The package includes two Edge Function sources, SQL migrations and PGlite security/workflow tests. Edge Functions have not been served locally because Docker/Podman is unavailable. The admin access migration is applied to the linked hosted project and verified with an AAL1 dashboard RPC call. Hosted security-advisor warnings remain unresolved. No realtime publication, scheduled jobs, official TRA/GePG integrations, fiscal receipt submission, external payment settlement, guest-ID encryption, or production readiness is claimed. Preserve this distinction in release notes. Do not use real guest or government records until authorized staging validation, security review, privacy/retention controls, and credential rotation are complete.
