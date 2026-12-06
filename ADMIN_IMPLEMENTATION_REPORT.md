# LodgeLedger TZ — Phase 15 Administration Implementation Report

## Status

Implemented in the current worktree; the System Administrator MFA removal migration was also applied to the linked Supabase project. Changes have not been committed or pushed to GitHub. This is not a production security certification.

## Delivered

- Added the `SYSTEM_ADMIN` database role in a separate migration, then added the administration platform migration in [20261205174719_system_admin_platform.sql](./supabase/migrations/20261205174719_system_admin_platform.sql).
- Added audited administration reads and mutations, account lifecycle actions, invitation records, permission checks, jurisdiction and institution management, TRA office assignments, owner application review, and lodge-to-ward mapping. A follow-up change temporarily removed the AAL2/MFA requirement for active System Administrators; restore it before production use.
- Added the one-time System Administrator bootstrap script at [bootstrap-system-admin.mjs](./scripts/bootstrap-system-admin.mjs). It uses the service-role credential only in a server-side process and delegates account/profile creation to a one-time database RPC.
- Added the authenticated `admin-provision-user` and public `owner-registration` Edge Function sources. They implement invitations, role-scoped assignments, owner invitation throttling, and pending owner profile creation. Edge Runtime execution remains unverified.
- Added owner application, password setup, private document upload, and owner-scoped receptionist management UI in [OwnerRegistration.tsx](./src/app/OwnerRegistration.tsx); added administrative user, approval, and resource workflows in [SystemAdminPortal.tsx](./src/app/SystemAdminPortal.tsx).
- Updated route/auth integration in [App.tsx](./src/app/App.tsx), generated database types in [database.ts](./src/types/database.ts), and English/Swahili administration and registration labels in [i18n.ts](./src/lib/i18n.ts).
- Government access relies on active assignments backed by verified institutions, active jurisdictions, and configured lodge geography. Editable profile location fields do not independently authorize access.
- Owner documents are kept in a private bucket with a 10 MiB size cap and PDF/PNG/JPEG restrictions. Applicants can delete only their own unregistered upload objects; registered verification documents remain protected.
- Updated setup and limitations in [supabase/README.md](./supabase/README.md), [README.md](./README.md), and [DEVELOPMENT_PROGRESS.md](./DEVELOPMENT_PROGRESS.md).

## Verification completed

| Command | Result |
| --- | --- |
| `npm run test` | Passed — 1 unit test |
| `npm run test:db` | Passed — migration execution and selected RLS, MFA, lifecycle, jurisdiction, storage, and transactional checks in PGlite |
| `npm run typecheck` | Passed |
| `npm run lint` | Passed |
| `npm run test:e2e` | Passed — 3 Playwright tests |
| `npm run build` | Passed — Vite reports non-fatal third-party annotation and bundle-size warnings |
| `npm audit --omit=dev` | Passed — 0 production dependency vulnerabilities |
| `git diff --check` | Passed — only line-ending normalization warnings |

The React hook lint failure found during validation was fixed by keeping hooks unconditional and disabling unrelated owner-staff queries. The lint suite then passed.

## Not validated or deployed

- Docker/Podman and `psql` are unavailable. PGlite is not the Supabase database runtime; migrations have not been applied to a local Supabase stack or authorized staging project.
- Supabase SQL tests, database security advisors, Supabase Storage behavior, Auth invitation/email templates, redirect allow-lists, TOTP enrollment, and deployed Edge Function runtime behavior remain unverified.
- The Deno runtime is unavailable; Edge Function type-checking and execution have not been performed.
- The System Administrator AAL2/MFA predicate migration was deployed to the linked Supabase project and verified by querying the dashboard RPC with AAL1 claims. Hosted security advisors reported 65 callable `SECURITY DEFINER` function warnings and that leaked-password protection is disabled; review these findings before production use.
- No changes were committed or pushed to GitHub. Previously pasted GitHub and Supabase credentials must be rotated; do not reuse them.
- No official TRA/GePG integration, fiscal receipt submission, payment settlement, guest-ID encryption, realtime publication, or production-readiness claim is included.

## Required before production use

1. Rotate all credentials previously pasted into chat and configure fresh values in an approved secret manager.
2. Validate migrations, SQL tests, advisors, Edge Functions, Auth redirects/MFA, and private Storage policies against a disposable local Supabase stack.
3. Perform authorized staging tests with verified institutional and jurisdiction records; confirm cross-role and cross-tenant access boundaries.
4. Review privacy, data retention, document access, incident recovery, and account suspension/revocation procedures.
5. Obtain explicit deployment authorization, review the migration diff and recovery plan, then deploy through an approved release process.
