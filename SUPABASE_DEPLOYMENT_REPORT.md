# LodgeLedger TZ — Supabase Backend Deployment Report

**Date:** 2026-12-06
**Project ref:** `vewplptpbmdtbtrydxck` (region `aws-1-eu-west-1`, PostgreSQL 17.12)
**Repository:** `playmbaza/LodgerTZ` (branch: `main`)

## 1. Migration status — zero drift

Local and remote migration histories are fully aligned (12/12, verified with
`supabase migration list`):

| Version | Name | Origin |
| --- | --- | --- |
| 20261205000100 | core | pre-existing |
| 20261205000200 | security | pre-existing |
| 20261205000300 | operations | pre-existing |
| 20261205171600 | lodging_operations | pre-existing |
| 20261205174654 | system_admin_role | pre-existing |
| 20261205174719 | system_admin_platform | pre-existing |
| 20261206000100 | backend_gap_tables | reconstructed 1:1 from the live catalog |
| 20261206000200 | operational_rpcs_reception | reconstructed 1:1 from the live catalog |
| 20261206000300 | operational_rpcs_admin | reconstructed 1:1 from the live catalog |
| 20261206000400 | automation | reconstructed 1:1 from the live catalog |
| 20261206000500 | storage_completion | reconstructed 1:1 from the live catalog |
| 20261206120000 | security_hardening | new (applied to remote via `db push`) |

The five `20261206000x00` migrations had been applied to the remote database
but their source files were missing from the repository. They were rebuilt from
the authoritative server catalog (`pg_get_functiondef`, `pg_get_constraintdef`,
`pg_get_triggerdef`, `pg_policies`, raw ACLs) and verified equivalent:

- tables / columns / indexes / policies / triggers: **0 differences**
- all 38 new functions: **byte-identical** definitions
- all 56 table ACLs (incl. column-level grants on `lodges`): **identical** after normalization
- the migration files are also replayed from scratch in PGlite by `tests/db` on every CI run

## 2. Database inventory (verified against the live project)

- **Tables:** 56 (54 in `public`, 2 in `private`) — all row-level security enabled
- **Functions:** 90 (72 `public` RPCs + 18 `private` helpers), all `SECURITY DEFINER`
  functions use `SET search_path = ''` and explicit `revoke`/`grant` pairs
- **RLS policies:** 59 table policies + 17 storage policies on `storage.objects`
- **Triggers:** 15 (audit, `updated_at` maintenance, ledger entries, admin guards)
- **Non-constraint indexes:** 24
- **Scheduled jobs (pg_cron):** 5 — `lodgeledger-maintenance` (*/5), `lodgeledger-integration-recovery` (hourly), `lodgeledger-compliance-reminders` (daily 02:10), `lodgeledger-monthly-summaries` (monthly 01:30), `lodgeledger-notification-pruning` (daily 03:20)
- **Storage buckets (all private):** `lodge-documents`, `business-licenses`, `guest-documents`, `inspection-documents`, `compliance-reports`, `receipts`, `audit-attachments`, `owner-registration-documents`
- **Realtime publication:** `rooms`, `stays`, `payments`, `reservations`, `notifications` only — **guest identity tables are never broadcast**
- **Seed data:** only configuration rows (`permissions` 8, `role_permissions` 9, `application_settings` 8). All business tables are empty — no fabricated production data.

## 3. Security hardening applied in this run

`20261206120000_security_hardening.sql` (pushed to the remote database):

1. **Default privileges tightened.** Previously the project's default privileges
   granted `anon` and `authenticated` TRUNCATE/REFERENCES/TRIGGER/MAINTAIN on
   every future table. RLS does not apply to TRUNCATE, so this was an
   unacceptable risk. Now: `anon` and `authenticated` receive **nothing**
   automatically; explicit per-table grants remain the pattern; `service_role`
   keeps metadata privileges only.
2. **Realtime guard.** A defensive block guarantees `public.guests` can never
   join the realtime publication without an explicit reviewed migration.

Verified after the push: the remote `pg_default_acl` for `postgres` in `public`
now reads `{postgres=arwdDxtm, service_role=Dxtm}` — `anon`/`authenticated` removed.

## 4. Edge Functions

Source code for **11** functions is complete under `supabase/functions/`
(`admin-provision-user`, `owner-registration` pre-existing; new:
`user-management`, `lodge-registration`, `payment-webhook`, `receipt-generator`,
`notification-dispatch`, `financial-reconciliation`, `monthly-report`,
`compliance-monitor`, `integration-health`), plus a shared hardening module
`_shared/http.ts` (method allow-lists, strict validation, JSON logging,
per-instance rate limiting, timing-safe HMAC comparison).

All 11 pass the esbuild syntax gate (`node scripts/check-functions.mjs`, also
part of CI).

**Deployment status: NOT DEPLOYED — blocked on credentials.**
`supabase functions deploy` requires a Supabase **access token**
(`SUPABASE_ACCESS_TOKEN`, created at supabase.com/dashboard/account/tokens);
the database password cannot be used. Deployment commands are ready:

```powershell
$env:SUPABASE_ACCESS_TOKEN="<token>"
npx supabase functions deploy admin-provision-user --project-ref vewplptpbmdtbtrydxck
npx supabase functions deploy owner-registration --project-ref vewplptpbmdtbtrydxck
# ... repeat for user-management, lodge-registration, payment-webhook,
#     receipt-generator, notification-dispatch, financial-reconciliation,
#     monthly-report, compliance-monitor, integration-health
npx supabase secrets set --env-file supabase/functions/.env
```

## 5. Integration adapters — intentionally disabled

M-Pesa, Airtel Money, Mixx by Yas, HaloPesa, GePG and TRA EFD/VFD remain
**"Not Configured"** in `integration_events`. No payment confirmation, official
fiscal receipt, control number or government filing is produced by this system
until real credentials are registered. `payment-webhook` additionally refuses
(501) while a provider is disabled and requires an HMAC-SHA256 signature over
the raw body once enabled.

## 6. Verification results (all executed, none simulated)

| Check | Result |
| --- | --- |
| `npm run lint` (eslint) | pass |
| `npm run typecheck` (tsc) | pass |
| `npm run test` (vitest unit) | 1/1 pass |
| `npm run test:db` (PGlite: 12 migrations replayed, tenant boundaries, RLS, privilege matrix, idempotent check-in/payment/refund workflows) | 1/1 pass |
| `npm run test:e2e` (Playwright: role isolation, direct URL rejection, cross-portal rejection) | 3/3 pass |
| `npm run build` (tsc + vite) | pass (1801 modules) |
| `npm audit` | 0 vulnerabilities |
| `node server.mjs` + `GET /api/health` | 200 OK (`{"status":"ok"}`) |
| `supabase migration list` (local vs remote) | 12/12 aligned, no drift |
| Remote ACL / object diff vs local replay | 0 differences |

CI (`.github/workflows/ci.yml`) runs the full matrix on every push and PR:
`npm ci` → lint → typecheck → unit → db → **edge-function syntax gate** (new) →
Playwright e2e → build → `npm audit`.

## 7. Frontend integration

- `src/types/database.ts` extended with the 3 new tables
  (`room_categories`, `tax_configurations`, `monthly_lodge_summaries`),
  new columns (`stays.overdue_flagged_at`, `returns.review_*`,
  `inspections.updated_at`) and all 31 new public RPC signatures.
- `src/lib/supabase.ts` uses only `VITE_SUPABASE_URL` +
  `VITE_SUPABASE_PUBLISHABLE_KEY` (publishable key, zod-validated); server
  authorization is always re-checked by the database (RLS + `private.allowed`).
- Demo mode remains available for local development; production portals load
  live authorized data only.

## 8. Remaining blockers / follow-ups

1. **Edge Function deployment** — needs `SUPABASE_ACCESS_TOKEN` (see §4).
2. **Function secrets** — `PAYMENT_WEBHOOK_SECRET` (≥ 32 chars) and the
   redirect URLs must be set with `supabase secrets set` after deploy.
3. **Rotation** — the GitHub PAT used for this push and the database password
   should be rotated once the milestone is confirmed (as agreed).
4. **Statutory rates** — `statutory_rates` / `tax_configurations` are empty by
   design: real legal rates must be entered with a `legal_source` citation
   before any municipal levy can be calculated.
5. **Bootstrap** — `auth.users` is empty; run `npm run bootstrap:system-admin`
   with service credentials to create the first system administrator.

## 9. Commit

- Main change commit: **`f2e9716eafce26691668b9a2b6e2872689073c9c`**
  (`feat: complete and verify LodgeLedger TZ Supabase backend`), pushed to
  `main` on 2026-12-06. GitHub Actions workflow "LodgeLedger TZ CI" triggered
  automatically for this commit.
