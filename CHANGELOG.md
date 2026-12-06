# Changelog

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
