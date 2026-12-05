# LodgeLedger TZ — Supabase Backend Deployment Report

Generated: 2026-12-06 (EAT) · Commit `aff7aec6c35215f456477842add2ee6a831d7b80`

## Supabase project

| Item | Value |
| --- | --- |
| Project reference | `vewplptpbmdtbtrydxck` |
| Platform region | `eu-west-1` (pooler `aws-1-eu-west-1.pooler.supabase.com`) |
| PostgreSQL version | 17.12 |
| Connection path used | IPv4 session pooler with database credentials (direct `db.*` host is IPv6-only in this environment) |

## Applied migration versions (11)

| Version | Name | Status |
| --- | --- | --- |
| 20261205000100 | core | Applied (pre-existing) |
| 20261205000200 | security | Applied (pre-existing) |
| 20261205000300 | operations | Applied (pre-existing) |
| 20261205171600 | lodging_operations | Applied (pre-existing) |
| 20261205174654 | system_admin_role | Applied (pre-existing) |
| 20261205174719 | system_admin_platform | Applied (pre-existing) |
| 20261206000100 | backend_gap_tables | **Applied by this deployment** |
| 20261206000200 | operational_rpcs_reception | **Applied by this deployment** |
| 20261206000300 | operational_rpcs_admin | **Applied by this deployment** |
| 20261206000400 | automation | **Applied by this deployment** |
| 20261206000500 | storage_completion | **Applied by this deployment** |

`supabase migration list` history matches the repository exactly; no drift; no migration-repair commands were used; the remote database was never reset.

## Database object totals (verified by direct SQL after push)

| Object | Count |
| --- | --- |
| Tables in `public` | 54 (100% with RLS enabled, 0 without policies that require them; `bootstrap_records` is intentionally service-role only) |
| Functions in `public` | 72 |
| RLS policies (`public` + `storage`) | 76 |
| Storage buckets (all private) | 8 |
| Active pg_cron jobs | 5 |
| Realtime-published tables | 5 (rooms, reservations, stays, payments, notifications — guest identity tables excluded) |

### Scheduled jobs (pg_cron, all active and idempotent)

| Job | Schedule | Purpose |
| --- | --- | --- |
| lodgeledger-maintenance | `*/5 * * * *` | Expire stale reservations; flag overdue checkouts with notifications |
| lodgeledger-integration-recovery | `0 * * * *` | Retry-schedule failed integration events and notify owners |
| lodgeledger-compliance-reminders | `10 2 * * *` | Remind owners missing an internal monthly return (deduplicated) |
| lodgeledger-monthly-summaries | `30 1 1 * *` | Snapshot monthly lodge operational summaries (upsert) |
| lodgeledger-notification-pruning | `20 3 * * *` | Prune notifications read more than 90 days ago |

## Edge Functions

| Item | Status |
| --- | --- |
| Implemented and Deno type-checked | 11 — `user-management`, `lodge-registration`, `payment-webhook`, `receipt-generator`, `notification-dispatch`, `financial-reconciliation`, `monthly-report`, `compliance-monitor`, `integration-health`, `admin-provision-user`, `owner-registration` |
| **Deployed to the platform** | **0 — blocked: `supabase functions deploy` requires a Supabase platform access token (`SUPABASE_ACCESS_TOKEN`), which was not provided.** Database credentials alone cannot authenticate the Management API. |

Deployment commands are listed in `README.md` under "Backend completion and deployment". CI includes a Deno type-check job covering every function.

## Security verification

Supabase lint/security advisors require the platform API (blocked by the same missing access token), so equivalent checks were executed directly against the remote database and in the disposable test database:

- RLS enabled on 100% of `public` tables (queried `pg_tables`)
- `anon` has zero EXECUTE grants on all new and existing protected RPCs (queried grants; `tests/db` asserts this)
- No `authenticated` write grants on any operational table; sensitive lodge columns (`owner_name`, `phone`) remain column-protected
- Guest identity reads remain receptionist-only; council/TRA users verified to see zero guest rows
- Cross-tenant and cross-jurisdiction access rejected (owner↔lodge, council↔jurisdiction, TRA↔jurisdiction)
- Privilege escalation rejected: self-role assignment, non-MFA admin actions, last-admin suspension
- All storage buckets private with tenant-scoped policies; cross-tenant uploads rejected
- SECURITY DEFINER functions audited: empty `search_path`, explicit grants, authorization checks (one RLS-policy subquery issue found and fixed with a SECURITY DEFINER jurisdiction helper)
- Secrets scan of the committed diff: clean; no credentials, `.env` files or personal data committed

## Test results

| Suite | Result |
| --- | --- |
| `npm run test:db` (PGlite disposable database: migrations, 4 roles, tenant/jurisdiction isolation, idempotency, refunds, adjustments, reconciliation, automation, storage) | 11/11 passed (2 files) |
| `npm run test` (unit) | 1/1 passed |
| `npm run test:e2e` (Playwright: demo login, role isolation, direct-URL rejection) | 3/3 passed |
| `npm run lint` / `npm run typecheck` | Clean |
| `npm run build` | Succeeded |
| `npm audit` | 0 vulnerabilities |
| `node server.mjs` + `/api/health` | `{"status":"ok"}` |

## CI

GitHub Actions workflow "LodgeLedger TZ CI" (npm ci, lint, typecheck, unit + db + e2e tests, build, audit, plus a new Deno edge-function type-check job) triggered for commit `aff7aec`; run started (in progress at report time). The database tests run on every push and pull request.

## Git and pull request

| Item | Value |
| --- | --- |
| Branch | `feature/complete-supabase-backend` |
| Commit | `aff7aec6c35215f456477842add2ee6a831d7b80` — `feat: complete and verify LodgeLedger TZ Supabase backend` |
| Pull request | https://github.com/playmbaza/LodgerTZ/pull/1 (open, against `main`) |
| Push note | The provided token authenticates as `Playgo-Codes`, which has read-only access to `playmbaza/LodgerTZ`, so the branch was pushed to the `Playgo-Codes/LodgerTZ` fork and the PR opened from there. Direct push to `main` was not possible with these credentials. |

## Deployment status

**Database: DEPLOYED AND VERIFIED.** Edge Functions: implemented, not deployed (credential blocker). Frontend: built and verified; production pages consume authorized database data only (demo mode defaults to off).

## Remaining blockers

1. **Supabase platform access token** — required for `supabase functions deploy`, `supabase functions list` and the hosted security advisors. Provide `SUPABASE_ACCESS_TOKEN` (or run the documented commands from an authorized machine) to complete Phase 11.
2. **PR merge authorization** — PR #1 is ready for review; merge requires an authorized maintainer of `playmbaza/LodgerTZ` after CI passes.
3. **Rotation note** — the GitHub token and database password were shared in chat and should be rotated after this deployment round, as the project's own README advises.

## External integrations awaiting credentials

All adapters are implemented, disabled and report `Not Configured` until genuine provider credentials, documentation and authorization are supplied:

- M-Pesa (`MPESA_WEBHOOK_SECRET`)
- Airtel Money (`AIRTEL_WEBHOOK_SECRET`)
- Mixx by Yas (`MIXX_WEBHOOK_SECRET`)
- HaloPesa (`HALOPESA_WEBHOOK_SECRET`)
- GePG (`GEPG_WEBHOOK_SECRET`)
- TRA EFD/VFD (`TRA_EFD_API_KEY`, `TRA_EFD_API_SECRET`)

No payment confirmation, control number, official receipt or government submission is fabricated by any component of this system.
