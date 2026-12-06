# Test Report

Report date: 2026-12-07.
Commit under test: integration branch based on `main` `8c9e54f`.
Environment: Linux sandbox, Node 24.23.0, npm 11.21.3, Chromium 159 headless.

## Local verification

| Command | Result | Detail |
| --- | --- | --- |
| `npm ci` | Pass | 282 packages installed |
| `npm run lint` | Pass | No errors |
| `npm run typecheck` | Pass | `tsc -b --pretty false` |
| `npm run test` | Pass | 3 files, 5 tests |
| `npm run test:db` | Pass | 1 file, 1 test; all migrations applied in PGlite |
| `npm run audit:rls` | Pass | 54 of 54 public tables with RLS; 0 missing |
| `node scripts/check-functions.mjs` | Pass | 11 of 11 functions |
| `npm run test:e2e` | Pass | 3 Playwright tests, desktop Chromium |
| `npm run build` | Pass | Entry chunk 660.79 kB; lazy chunks emitted |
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
| Country reference-data tests | FAILED VERIFICATION | No reference data exists |
| Geography seed tests | FAILED VERIFICATION | No seed exists |
| Receipt snapshot immutability test | FAILED VERIFICATION | No snapshot model exists |
| AAL2 negative test | FAILED VERIFICATION | The existing test asserts `aal1` access |

## Recommended next tests

1. Add a Playwright project that signs in with five controlled role accounts in an
   isolated Supabase test project and walks the full business lifecycle.
2. Add a migration test that an `aal1` session cannot call administrator RPCs.
3. Add a receipt test that attempts to mutate an issued receipt and expects a
   rejection.
4. Add a country validation test once reference data is introduced.
