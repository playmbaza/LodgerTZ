# Test Report

Report date: 2026-12-07.
Commit under test: `feature/production-integration` at `0bcc05f` (`main` `8c9e54f` + hospitality merge).
Environment: Linux sandbox, Node 24.23.0, npm 11.21.3, Chromium 159 headless.

> **Post-integration update (2026-12-07, `0bcc05f`).** The hospitality operations
> branch (`feature/complete-hospitality-operations`, PR #4) has been merged into
> this branch. The local-verification table and coverage-gap table below are
> authoritative as of `0bcc05f`; rows that predated the merge are corrected in
> place. See `FINAL_INTEGRATION_REPORT.md` for the consolidated release report.

## Local verification

| Command | Result | Detail |
| --- | --- | --- |
| `npm ci` | Pass | 282 packages installed |
| `npm run lint` | Pass | No errors |
| `npm run typecheck` | Pass | `tsc -b --pretty false` |
| `npm run test` | Pass | 3 files, 5 tests |
| `npm run test:db` | Pass | 2 files, 20 tests (1 baseline + 19 multi-guest/reception); all 14 migrations applied in PGlite |
| `npm run audit:rls` | Pass | 58 of 58 public tables with RLS; 80 policies; 0 without RLS (`bootstrap_records` is service-only) |
| `node scripts/check-functions.mjs` | Pass | 8 of 11 function directories validated by the script; exit 0 |
| `npm run test:e2e` | Pass | 3 Playwright tests, desktop Chromium |
| `npm run build` | Pass | Entry chunk 662.06 kB (gzip 193.22 kB); reception workspace emitted as a 33.21 kB lazy chunk |
| `npm audit --omit=dev` | Pass | 0 vulnerabilities |

## CI evidence

| Target | Run | Job | Conclusion |
| --- | --- | --- | --- |
| `main` at `8c9e54f` | `47701855815` | `146247463833` | Success |
| PR #2 head `2539989` | `47643679053` | `146063579138` | Failure |
| PR #3 head `a834990` | `47643964879` | `146064513448` | Failure |

The two PR failures were caused by a stale login-heading assertion
(`Welcome back`) that main fixed in `aad9366`. The current main workflow passes.

## Database test coverage

`tests/db/supabase-migrations.test.ts` applies every migration to PGlite and
runs one large scenario that covers:

- tenant boundaries between two lodges;
- role-specific access;
- owner and receptionist restrictions;
- financial mutation idempotency;
- jurisdiction-scoped government and TRA access;
- account suspension and audit behaviour.

The test creates its own `auth.users`, roles and JWT claim settings. It does not
contact Supabase.

## End-to-end coverage

`tests/e2e/role-isolation.spec.ts` covers public access only:

1. the login page has no demo accounts or fictional business records;
2. an unauthenticated user cannot open a role portal directly;
3. legacy persisted demo state is deleted and cannot authorize a portal.

The delivery report claimed 11 E2E tests. Only 3 exist. No authenticated E2E test
exists for any role.

## Coverage gaps

| Gap | Status | Reason |
| --- | --- | --- |
| Authenticated E2E for system administrator | BLOCKED BY EXTERNAL REQUIREMENT | No test tenant or Supabase network access |
| Authenticated E2E for lodge owner | BLOCKED BY EXTERNAL REQUIREMENT | Same |
| Authenticated E2E for receptionist | BLOCKED BY EXTERNAL REQUIREMENT | Same |
| Authenticated E2E for council officer | BLOCKED BY EXTERNAL REQUIREMENT | Same |
| Authenticated E2E for TRA officer | BLOCKED BY EXTERNAL REQUIREMENT | Same |
| Country reference-data tests | PARTIALLY IMPLEMENTED | `countries` table (249 ISO rows) + `validate_guest_payload` exercised by multi-guest tests; `update_guest` RPC still missing |
| Geography seed tests | FAILED VERIFICATION | No seed exists |
| Receipt snapshot immutability test | IMPLEMENTED AND STAGING VERIFIED | Immutable snapshot columns + `create_internal_receipt` populate them; PGlite immutability test passes |
| AAL2 negative test | FAILED VERIFICATION | The existing test asserts `aal1` access |

## Recommended next tests

1. Add a Playwright project that signs in with five controlled role accounts in an
   isolated Supabase test project and walks the full business lifecycle.
2. Add a migration test that an `aal1` session cannot call administrator RPCs.
3. Add a receipt test that attempts to mutate an issued receipt and expects a
   rejection.
4. Add a country validation test once reference data is introduced.
