# Development Progress

## Completed
- Audited the existing vanilla JavaScript prototype.
- Migrated the interface to React, strict TypeScript and Vite.
- Added role-isolated receptionist, owner, council and TRA workspaces.
- Removed local demonstration auth and mock business records; the client store now contains authentication state only.
- Added responsive navigation, dark mode, Kiswahili/English selection and PWA metadata.
- Added guest check-in drawer and room status transitions.
- Added normalized PostgreSQL/Supabase migrations with RLS policies; local database seeding is disabled.
- Added health endpoint and SPA server supporting `node server.mjs`.
- Added unit, E2E and CI configuration.
- Integrated Supabase migrations, security SQL and setup guide without seed accounts or businesses.
- Pinned `@supabase/supabase-js` and implemented password/phone sign-in using `profiles` as the role source.
- Connected reception room listing, check-in, payments, checkout and cleaning to the backend RPCs.
- Connected owner/council/TRA aggregate dashboards and authorized lodge directories to Supabase queries.
- Cleared query caches when the authenticated account or role changes.
- Restricted Data API lodge columns so government users do not receive owner contact details.
- Disabled public signup in local Supabase config; all role access requires Supabase Auth and a server-assigned profile.
- Added a CLI-generated follow-up migration without editing the original migration files.
- Added reservations/contact isolation, stay extensions, staff shifts, internal refund/receipt records, expenses, a payment ledger, compliance/audit records, notifications, and private Storage buckets.
- Added idempotent reservation, extension, refund, receipt, shift, expense, inspection, and internal audit-notice RPCs; added a transactional check-in-with-payment RPC.
- Wired the Supabase check-in form to the atomic transaction instead of issuing separate check-in and payment requests.
- Added PostgreSQL-in-WASM tests for migration execution, RLS and grants, cross-lodge/cross-jurisdiction access, reservation overlaps, atomic rollback, idempotency, refunds, shifts, ledger entries, internal receipts, and Storage policies.
- Connected the receptionist Reservations page to reservation/contact queries and create/cancel RPCs, and connected the Shift page to open/close reconciliation RPCs.
- Added the SYSTEM_ADMIN role, MFA/AAL2-gated administration RPCs, audit history, account lifecycle controls, and a one-time server-only administrator bootstrap.
- Temporarily disabled the System Administrator AAL2/MFA gate in the app and database; the hosted migration was applied and the dashboard RPC was verified at AAL1. Restore MFA before production use.
- Added authenticated invitations and verified jurisdiction/institution assignment workflows for System Administrators, plus owner-scoped receptionist provisioning.
- Added public owner invitation requests, email-confirmation lifecycle handling, owner business applications, private verification document uploads, approval review, and explicit lodge-to-ward mapping.
- Restricted government visibility to active verified jurisdiction assignments and configured lodge geography; profile text does not grant authorization.
- Added local Edge Function configuration templates and documented environment-specific invite redirects, secret handling, bootstrap, and owner approval procedures.
- Added owner document bucket MIME/10 MiB limits and safe deletion only for unregistered applicant uploads.
- Fixed conditional React Query hooks in `PortalPage`; admin and owner-staff routes now preserve hook ordering without running irrelevant queries.
- Added focused PGlite coverage for administrator workflows, owner approval and jurisdiction mapping, email activation, scoped government visibility, and private document cleanup.
- Removed the legacy vanilla-JavaScript demo app, demo login controls, fictional dashboards, simulated operational state, and the SQL seed file. Startup clears obsolete browser demo/auth keys.

## Verification results
- `npm run typecheck` passed; `npm run build` also completed TypeScript project checks.
- `npm run lint` passed after fixing the conditional-hook errors in `PortalPage`.
- `npm run test` passed: 1 unit test.
- `npm run test:db` passed: migrations executed in PGlite and selected access-control, MFA, account lifecycle, jurisdiction, storage, and transactional workflows passed.
- `npm run test:e2e` passed: 3 Playwright tests.
- `npm run build` passed; third-party Zod comment and bundle-size advisories remain non-fatal.
- `npm audit --omit=dev` passed with 0 production dependency vulnerabilities.
- `node server.mjs` health endpoint returned HTTP 200 on port 8091. The default port 8080 was occupied by an unrelated Apache service, so validation used a dedicated port.

## Integration blockers
- Docker/Podman and `psql` are unavailable. PGlite validation is not a replacement for applying migrations to a disposable Supabase stack or authorized staging database; Supabase SQL tests, runtime checks, and security advisors remain pending.
- Edge Functions have not been served or type-checked with Deno. Their integration with Auth email templates, redirect allow-lists, invitation delivery, Storage, and deployed secrets needs staging verification.
- The active Supabase CLI session cannot access the configured hosted project. No hosted migrations, Edge Functions, or secrets were deployed.
- Changes remain local and uncommitted; nothing was pushed to GitHub. Previously pasted GitHub and Supabase credentials must be rotated before obtaining fresh authorized access.
- Official TRA, GePG and mobile-money documentation and credentials are not provided.
- Production identity verification and signing credentials require authorized setup. No official integration, external provider adapter, scheduled job, realtime publication, guest-ID encryption, or production readiness is claimed.
