# Security Audit

Audit date: 2026-12-07.
Scope: repository at `main` `8c9e54f`, plus the integration changes on
`feature/production-integration` (head `0bcc05f` after the hospitality merge).
Method: static source review, migration review, PGlite migration tests and local
HTTP/E2E checks. No production credentials were used and no live tenant was
tested.

> **Post-integration update (2026-12-07, `0bcc05f`).** The hospitality merge adds
> the `countries` reference + DB country validation (SEC-04 improved) and immutable
> receipt snapshots (SEC-05 implemented), and four new RLS-protected tables
> (`countries`, `stay_guests`, `stay_transfers`, `payment_attempts`). The
> high-severity SEC-01 (administrator MFA/AAL2) is unchanged and remains the
> blocking release gate. See `FINAL_INTEGRATION_REPORT.md`.

## Release-gate verdict

**NOT PASSED.** One high-severity control failed verification and several
controls could not be verified because the production database and edge
runtime were unreachable.

## Findings

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| SEC-01 | High | FAILED VERIFICATION | Administrator MFA/AAL2 is not enforced at the database layer. `20261206100344` removes the `aal` check from `private.is_active_system_admin()`, and `assert_admin_mfa()` only calls that function. The migration test asserts `aal1` administrator access. |
| SEC-02 | Medium | FAILED VERIFICATION | No explicit CORS allow-list exists in the edge function source. No `Access-Control-Allow-Origin` header handling was found. Gateway behaviour could not be verified offline. |
| SEC-03 | Medium | PARTIALLY IMPLEMENTED | Account provisioning requires a valid email for every role. The mobile-first, optional-email requirement is not implemented in the invitation path. |
| SEC-04 | Medium | PARTIALLY IMPLEMENTED (improved) | A `countries` table (249 ISO rows) and `validate_guest_payload` now provide database country validation; the UI emits ISO codes. The `update_guest` RPC is still missing. |
| SEC-05 | Medium | IMPLEMENTED | Receipts carry immutable snapshot columns (guest, room, amount, method, rate, nights, totals) populated by `create_internal_receipt`; a PGlite test verifies a later payment does not mutate an issued snapshot. |
| SEC-06 | Low | BLOCKED BY EXTERNAL REQUIREMENT | `payment-webhook` does not set `verify_jwt = false`, so a real provider callback would be rejected. All payment integrations are unconfigured and disabled. |
| SEC-07 | Low | PARTIALLY IMPLEMENTED | `admin-provision-user` has no application-level rate limit. It requires an authenticated caller, but brute-force retries are not throttled in code. |
| SEC-08 | Low | PARTIALLY IMPLEMENTED | No authenticated E2E tests exist for the five roles. Public-access E2E only. |

## Controls that passed static review

| Control | Evidence |
| --- | --- |
| RLS on exposed business tables | 58 of 58 public tables have RLS enabled; 80 policies |
| No public table without a policy | Only `bootstrap_records` has zero policies; it is service-only |
| `SECURITY DEFINER` search path | 86 functions checked; 0 missing `set search_path` |
| Default privilege removal | `20261206120000_security_hardening.sql` revokes default grants |
| Owner self-registration removed | `/register` redirects; `owner-registration` returns HTTP 410 |
| Administrative audit immutability | `administrative_audit_immutable` trigger raises on mutation |
| Storage authorization | Path-derived lodge policies on four private buckets |
| Payment idempotency | `payments.request_id` unique; adjustment request IDs checked |
| Secrets in repository | No service-role key or JWT committed; only `.env.example` placeholders |
| Dependency audit | `npm audit --omit=dev` reports 0 vulnerabilities |
| Function syntax | 11 of 11 edge functions pass `scripts/check-functions.mjs` |
| JWT validation | All functions except the retired registration stub use `withSupabase({ auth: "user" })` |

## Required remediation before production

1. Restore a server-side AAL2 check for administrator RPCs in a forward
   migration, and enroll the production administrator in MFA before enabling
   the gate. Add a regression test that an `aal1` session cannot invoke admin
   RPCs. Do not simply edit the deployed migration.
2. Add an explicit CORS allow-list driven by an `ALLOWED_ORIGINS` environment
   variable. Reflect only authorised application origins and reject others.
   Keep JWT verification enabled.
3. Decide the account identity model: either implement mobile-first provisioning
   with optional email, or document email as mandatory. Do not generate fake
   addresses.
4. Add country reference data and database validation, or remove the claim that
   country validation exists.
5. Add an immutable receipt snapshot before issuing receipts as financial
   evidence.
6. Configure provider webhook authentication and set `verify_jwt = false` only
   for the webhook function, with signature verification inside the handler.
7. Add authenticated E2E tests for all five roles in an isolated test tenant.

## Credential handling note

The GitHub token and database password supplied in the task message were used
only for the read operations described in this report. They were not written to
any tracked file. Both credentials were exposed in plain text in the
conversation and should be rotated before any production release.
