# Remaining Blockers

Updated: 2026-12-07.
Baseline: `main` `8c9e54f`.

## Critical

| Blocker | Impact | Required action |
| --- | --- | --- |
| The named development branches do not exist | The reported management-portal and hospitality work cannot be integrated | Push `feat/production-readiness`, `feature/complete-management-portals` and `feature/complete-hospitality-operations`, or provide the bundle and patches 0001-0008 |
| Supplied bundle and patches were not attached | Baseline comparison and patch reconciliation cannot be performed | Attach `lodgetz-feat-production-readiness.bundle` and patches 0001-0008 |
| Supplied audit reports were not attached | Reported claims cannot be compared with their sources | Attach the eleven report files |
| Production database is unreachable | Migration history, schema, counts and advisors cannot be verified | Run the audit from an authorized network or provide a Supabase access token |
| No Supabase access token or CLI | Migrations and edge functions cannot be deployed | Provide `SUPABASE_ACCESS_TOKEN` in a secure environment |
| No frontend hosting configuration | Production URL and deployment identifier are unknown | Identify the authorized host and deployment workflow |
| Admin MFA/AAL2 is not enforced server-side | Administrator actions can be performed with an `aal1` session | Add a forward migration and enroll the administrator in MFA |

## High

| Blocker | Impact | Required action |
| --- | --- | --- |
| No Tanzania geography seed | Location selectors are empty; jurisdiction scoping cannot be verified | Provide an official, dated dataset and a reconciliation report |
| No country reference table | Country values are free text and not validated | Add a forward migration with ISO 3166 data and validation |
| No `update_guest` RPC | Guest country updates cannot use the reported contract | Implement or remove the claim |
| Receipts have no immutable snapshot | Internal receipts are not durable financial evidence | Add a snapshot payload and immutability trigger |
| No stay-guest association table | Multi-guest check-in and individual checkout are unsupported | Implement the association model and capacity rules |
| No room capacity column | Capacity cannot be enforced | Add capacity and a validation constraint |
| Provisioning requires email | Mobile-first accounts with optional email are unsupported | Decide and implement the identity contract |
| No authenticated E2E tests | Role workflows are not proven end to end | Create an isolated test tenant and five role accounts |

## External requirements

| Integration | Status | Missing requirement |
| --- | --- | --- |
| TRA EFD/VFD | BLOCKED BY EXTERNAL REQUIREMENT | TRA credentials, certificate and test environment |
| M-Pesa | BLOCKED BY EXTERNAL REQUIREMENT | Provider credentials and agreement |
| Airtel Money | BLOCKED BY EXTERNAL REQUIREMENT | Provider credentials and agreement |
| Mixx by Yas | BLOCKED BY EXTERNAL REQUIREMENT | Provider credentials and agreement |
| HaloPesa | BLOCKED BY EXTERNAL REQUIREMENT | Provider credentials and agreement |
| GePG | BLOCKED BY EXTERNAL REQUIREMENT | GePG credentials and agreement |
| SMS delivery | BLOCKED BY EXTERNAL REQUIREMENT | SMS provider credentials |
| Email delivery | BLOCKED BY EXTERNAL REQUIREMENT | SMTP or email provider credentials |
| Official statutory rates | BLOCKED BY EXTERNAL REQUIREMENT | Authoritative rate schedule and legal source |
| Updated official geographical data | BLOCKED BY EXTERNAL REQUIREMENT | Official dataset and provenance |

## Credential exposure

The GitHub token and database password were pasted in plain text into the task
message. Rotate both before any production release. The token was used only for
read-only API calls and the branch push; it was not written to a tracked file.


---

## Post-integration note (2026-12-07, merge `0bcc05f`)

This document predates the merge of `feature/complete-hospitality-operations`
into `feature/production-integration` (merge commit `0bcc05f`). For authoritative
post-merge status, see [`FINAL_INTEGRATION_REPORT.md`](./FINAL_INTEGRATION_REPORT.md)
and the corrected sections in `TEST_REPORT.md` and `SECURITY_AUDIT.md`. Highlights:
multi-guest stays, payments with durable idempotency, immutable receipts and the
reception portal are now integrated; DB tests are 20/20 and RLS coverage is 58/58.
Administrator MFA/AAL2 (SEC-01) remains the blocking release gate.
