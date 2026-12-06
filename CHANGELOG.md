# Changelog

## 2026-12-07
- Added route-based lazy loading for the system administrator portal, owner registration pages and lodge directory. Entry JavaScript fell from 751.70 kB to 660.79 kB, and gzip size from 211.81 kB to 192.98 kB.
- Added `scripts/audit_rls.py` and an `audit:rls` CI step. All 54 public tables have row-level security; 76 policies are defined.
- Added release audit documents for implementation status, database, geography, roles, security, system, tests, deployment and blockers.
- Recorded that the reported production-readiness and agent branches, Git bundle and patches 0001-0008 were not present in the repository. No production deployment was performed.

## 2026-12-06
- Removed local demo authentication, synthetic business data, and the legacy mock application.
- Disabled SQL seed loading and clear legacy browser demo data and role keys on app startup.

## 1.0.0 - 2026-12-05
- Replaced the unrestricted role prototype with a React role workspace.
- Added reception room and guest workflows.
- Added owner, council and TRA dashboards.
- Added local demonstration mode and immutable financial-label safeguards.
- Added Supabase migration and seed foundations.
- Added PWA, dark mode, localization and responsive layouts.
- Added Playwright role smoke tests and verified the production build.
- Integrated the supplied Supabase starter, Auth profiles, RLS-backed queries and reception RPC workflows.
- Restricted lodge contact-column grants and enabled authenticated session cache isolation.
- Upgraded Vitest to a patched release; full `npm audit` reports no vulnerabilities.
