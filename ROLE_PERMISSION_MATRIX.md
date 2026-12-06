# Role Permission Matrix

Roles are defined in `src/types/index.ts` and `public.portal_role`.
Audit date: 2026-12-07. All rows are code-level findings; no role was exercised
against a live production tenant.

| Capability | SYSTEM_ADMIN | LODGE_OWNER | RECEPTIONIST | COUNCIL_OFFICER | TRA_OFFICER |
| --- | --- | --- | --- | --- | --- |
| Sign in with an invited account | Yes | Yes | Yes | Yes | Yes |
| Admin MFA/AAL2 gate | UI gate only | No | No | No | No |
| Create lodge owner accounts | Yes | No | No | No | No |
| Create receptionist accounts | Yes | Yes, own lodge only | No | No | No |
| Create government officer accounts | Yes | No | No | No | No |
| Create TRA officer accounts | Yes | No | No | No | No |
| Complete property onboarding | No | Yes | No | No | No |
| Create and price rooms | No | Yes | No | No | No |
| Manage room status | No | Yes | Yes | No | No |
| Create reservations | No | Yes | Yes | No | No |
| Check in a guest | No | No | Yes | No | No |
| Record payments | No | Yes | Yes | No | No |
| Issue internal receipts | No | No | Yes | No | No |
| Open and reconcile a shift | No | No | Yes | No | No |
| View lodge revenue and occupancy | No | Yes, own lodge | Limited | Authorized lodges | Authorized taxpayers |
| View guest identities | No | Restricted | Yes, own lodge | No | No |
| Review compliance records | Yes | No | No | Authorized council | No |
| Record inspections | No | No | No | Authorized council | No |
| View tax and revenue summaries | Yes | No | No | No | Authorized region |
| Manage feature flags and settings | Yes | No | No | No | No |
| Read administrative audit logs | Yes | No | No | No | No |

## Provisioning paths

- **System administrator:** signs in, passes the UI MFA gate, then calls
  `admin-provision-user` for owner, government or TRA accounts. The edge
  function calls `assert_admin_mfa()`, but that RPC currently checks only an
  active administrator role, not the AAL2 claim.
- **Lodge owner:** may call the same endpoint only for `RECEPTIONIST`, with an
  active `lodgeId` that the owner owns. The endpoint verifies lodge ownership
  and active status.
- **Government officer:** requires a verified, active council institution and a
  jurisdiction chain ending at a `COUNCIL` within a `REGION`.
- **TRA officer:** requires an active TRA office and a jurisdiction whose region
  matches the office region.

## Data-access controls

- Row-level security is enabled on all 54 public tables, with 76 policies.
- `profiles` separates lodge scope from council and TRA scope.
- `lodge_memberships` and `staff_members` scope receptionists to one lodge.
- `government_officer_assignments` and `tra_officer_assignments` scope officers
  to a jurisdiction.
- Storage policies derive lodge access from the object path.
- Administrative audit records have an immutability trigger.

## Known gaps

1. The server does not enforce AAL2 for administrator RPCs. The UI gate is not a
   substitute for a server-side check.
2. Account provisioning requires email. Mobile-only owners and receptionists are
   not supported by the invitation path.
3. Government and TRA scopes depend on jurisdiction seed data that is absent.
4. No authenticated role-isolation E2E test exists; the current DB test covers
   tenant boundaries and financial idempotency in PGlite only.


---

## Post-integration note (2026-12-07, merge `0bcc05f`)

This document predates the merge of `feature/complete-hospitality-operations`
into `feature/production-integration` (merge commit `0bcc05f`). For authoritative
post-merge status, see [`FINAL_INTEGRATION_REPORT.md`](./FINAL_INTEGRATION_REPORT.md)
and the corrected sections in `TEST_REPORT.md` and `SECURITY_AUDIT.md`. Highlights:
multi-guest stays, payments with durable idempotency, immutable receipts and the
reception portal are now integrated; DB tests are 20/20 and RLS coverage is 58/58.
Administrator MFA/AAL2 (SEC-01) remains the blocking release gate.
