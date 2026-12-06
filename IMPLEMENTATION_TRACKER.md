# Implementation Tracker

Release integration audit for LodgeLedger TZ.
Audit date: 2026-12-07.
Baseline: `main` at `8c9e54f9bad538bcdec23b1fb84333a402909df3`.
Integration branch: `feature/production-integration` (created from that baseline).

Status values follow the release directive: IMPLEMENTED AND PRODUCTION VERIFIED,
IMPLEMENTED AND STAGING VERIFIED, IMPLEMENTED BUT NOT DEPLOYED, PARTIALLY
IMPLEMENTED, BLOCKED BY EXTERNAL REQUIREMENT, FAILED VERIFICATION.

No production deployment was performed, so no item is marked production verified.
No isolated staging environment was available, so no item is marked staging verified.

## Baseline and source control

| Item | Status | Evidence |
| --- | --- | --- |
| GitHub repository reachable | IMPLEMENTED BUT NOT DEPLOYED | `playmbaza/LodgerTZ`, default branch `main` |
| Main branch integrity | IMPLEMENTED BUT NOT DEPLOYED | `8c9e54f`; local lint, typecheck, unit, DB, E2E and build all pass |
| Main CI | IMPLEMENTED BUT NOT DEPLOYED | Run `47701855815`, job `146247463833`, conclusion `success` |
| Named integration branches | FAILED VERIFICATION | `feat/production-readiness`, `feature/complete-management-portals`, `feature/complete-hospitality-operations` do not exist on the remote or its only fork |
| Supplied Git bundle and patches 0001-0008 | FAILED VERIFICATION | No files were attached to this session; `upload/` was empty |
| Supplied report documents | FAILED VERIFICATION | Not present in the repository or session |
| Integration baseline branch | IMPLEMENTED BUT NOT DEPLOYED | `feature/production-integration` created from `8c9e54f` |

The remote contains only `main` and `refactor/design-batch-1`. The only fork is
`Playgo-Codes/LodgerTZ`, which holds `feature/complete-supabase-backend` at
`f8dff1b` (PR #1). That PR is based on `6e9ee2d` and is older than main: main
already contains newer versions of its five migrations and all eleven edge
functions, plus two later migrations. Merging PR #1 would regress main, so it was
not merged.

## Account and identity

| Item | Status | Evidence |
| --- | --- | --- |
| Five role types | IMPLEMENTED BUT NOT DEPLOYED | `SYSTEM_ADMIN`, `RECEPTIONIST`, `LODGE_OWNER`, `COUNCIL_OFFICER`, `TRA_OFFICER` |
| Public owner self-registration disabled | IMPLEMENTED BUT NOT DEPLOYED | `/register` redirects to `/login`; `owner-registration` returns HTTP 410 |
| Administrator creates lodge owners | IMPLEMENTED BUT NOT DEPLOYED | `admin-provision-user` edge function and admin UI |
| Owner creates multiple receptionists | IMPLEMENTED BUT NOT DEPLOYED | Owner may call provisioning only for `RECEPTIONIST` with an active lodge |
| Government and TRA account provisioning | IMPLEMENTED BUT NOT DEPLOYED | Institution, office and jurisdiction scope checks in the edge function |
| Mandatory mobile, optional email | PARTIALLY IMPLEMENTED | Owner profiles require `phone`; the provisioning endpoint still requires a valid email for every role |
| Auth account activation | IMPLEMENTED BUT NOT DEPLOYED | Invitation status and `account_status` transitions; `PENDING_VERIFICATION` to `ACTIVE` |
| Account suspension | IMPLEMENTED BUT NOT DEPLOYED | `account_suspension_history` and admin status RPC |
| Admin MFA/AAL2 enforcement | FAILED VERIFICATION | `assert_admin_mfa()` only checks an active role; the AAL2 claim check was removed by `20261206100344`; a DB test asserts `aal1` admin access |

## Lodging operations

| Item | Status | Evidence |
| --- | --- | --- |
| Room management | IMPLEMENTED BUT NOT DEPLOYED | `rooms`, `room_categories`, `room_tasks`; create/update/status RPCs |
| Room capacity | PARTIALLY IMPLEMENTED | No `capacity` column on `rooms`; capacity appears only in occupancy calculations |
| Reservations | IMPLEMENTED BUT NOT DEPLOYED | `reservations`, `reservation_contacts`, reception reservation page |
| Multi-guest check-in and stay guest associations | PARTIALLY IMPLEMENTED | `stays` holds one `guest_id`; no `stay_guests` or accompanying-guest table exists |
| Individual guest checkout | PARTIALLY IMPLEMENTED | Checkout applies to a stay; no per-guest checkout model |
| Room transfer | PARTIALLY IMPLEMENTED | No transfer RPC or table was found |
| Payments and idempotency | IMPLEMENTED BUT NOT DEPLOYED | `payments.request_id` is unique; `record_partial_payment` and adjustment RPCs exist |
| Internal receipts | PARTIALLY IMPLEMENTED | `receipts` is `INTERNAL_ONLY` with a unique `request_id`; no immutable snapshot payload |
| Shift reconciliation | IMPLEMENTED BUT NOT DEPLOYED | `staff_shifts` table and reception shift page |
| Owner revenue and occupancy | IMPLEMENTED BUT NOT DEPLOYED | `get_lodge_dashboard` and monthly summaries |

## Government, TRA and geography

| Item | Status | Evidence |
| --- | --- | --- |
| Government institution scope | PARTIALLY IMPLEMENTED | Schema, provisioning checks and assignments exist; no verified seed institutions |
| TRA office scope | PARTIALLY IMPLEMENTED | Schema, provisioning checks and assignments exist; no verified seed offices |
| Geographical jurisdiction model | PARTIALLY IMPLEMENTED | `geographic_jurisdictions` with `REGION`, `DISTRICT`, `COUNCIL`, `WARD` levels |
| Tanzania geographical seed | BLOCKED BY EXTERNAL REQUIREMENT | No geography seed migration exists in the repository |
| Searchable location selectors | PARTIALLY IMPLEMENTED | `JurisdictionFields` cascading components exist; there is no seed data to populate them |
| Country reference data | PARTIALLY IMPLEMENTED | `CountryField` has a static 249-code list; no `countries` table or DB validation |
| Guest country fields | IMPLEMENTED BUT NOT DEPLOYED | `guests.nationality` and `guests.residence` columns and form fields |
| `update_guest` RPC | FAILED VERIFICATION | No such RPC exists in the migrations or generated types |

## Platform, tests and delivery

| Item | Status | Evidence |
| --- | --- | --- |
| Route-based lazy loading | IMPLEMENTED BUT NOT DEPLOYED | Portals split into on-demand chunks in this branch |
| Initial bundle reduction | IMPLEMENTED BUT NOT DEPLOYED | Entry JS 751.70 kB to 660.79 kB; gzip 211.81 kB to 192.98 kB |
| Notification inbox | PARTIALLY IMPLEMENTED | Admin notifications page exists; no cross-role inbox was verified |
| Edge Function CORS allow-list | FAILED VERIFICATION | No `Access-Control-Allow-Origin` handling in function source |
| Reference-data tests | FAILED VERIFICATION | No country or geography tests exist |
| Public-access E2E | IMPLEMENTED BUT NOT DEPLOYED | 3 Playwright tests pass |
| Authenticated E2E for five roles | BLOCKED BY EXTERNAL REQUIREMENT | No test tenant, Supabase network access or role credentials |
| RLS coverage | IMPLEMENTED BUT NOT DEPLOYED | 54 of 54 public tables have RLS; 76 policies |
| Production database migration | BLOCKED BY EXTERNAL REQUIREMENT | Database host unreachable from the execution environment; no Supabase access token or CLI |
| Edge Function deployment | BLOCKED BY EXTERNAL REQUIREMENT | No Supabase access token or CLI |
| Frontend production deployment | BLOCKED BY EXTERNAL REQUIREMENT | No hosting configuration in the repository; no Vercel team is linked |
| External payment, tax and messaging integrations | BLOCKED BY EXTERNAL REQUIREMENT | All providers remain unconfigured and safely disabled |


---

## Post-integration note (2026-12-07, merge `0bcc05f`)

This document predates the merge of `feature/complete-hospitality-operations`
into `feature/production-integration` (merge commit `0bcc05f`). For authoritative
post-merge status, see [`FINAL_INTEGRATION_REPORT.md`](./FINAL_INTEGRATION_REPORT.md)
and the corrected sections in `TEST_REPORT.md` and `SECURITY_AUDIT.md`. Highlights:
multi-guest stays, payments with durable idempotency, immutable receipts and the
reception portal are now integrated; DB tests are 20/20 and RLS coverage is 58/58.
Administrator MFA/AAL2 (SEC-01) remains the blocking release gate.
