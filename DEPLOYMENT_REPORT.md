# Deployment Report

Report date: 2026-12-07.
Target project: `vewplptpbmdtbtrydxck`.
Production branch: `main` at `8c9e54f9bad538bcdec23b1fb84333a402909df3`.

## Outcome

No production deployment was performed. The execution environment could not
reach the Supabase database, no Supabase access token or CLI was available, and
no frontend hosting configuration was discoverable. The release remains
**IMPLEMENTED BUT NOT DEPLOYED**.

## Continuous integration

Main is green at `8c9e54f`:

- Run: https://github.com/playmbaza/LodgerTZ/actions/runs/47701855815
- Job: https://github.com/playmbaza/LodgerTZ/actions/runs/47701855815/job/146247463833
- Conclusion: success

The integration branch adds an RLS audit step to the same workflow.

## Supabase database deployment

| Pre-deployment check | Result |
| --- | --- |
| Project reference confirmed | Yes: `vewplptpbmdtbtrydxck` |
| Database reachable | No: `Network is unreachable` on port 5432 |
| Migration history inspected | No |
| Backup and recovery verified | No |
| Pending migrations reviewed | Partially: 13 local files inventoried; remote state unknown |
| CLI version inspected | No CLI installed |
| Dry run performed | No |
| Production migration applied | No |

The three migrations reported by the production-readiness delivery
(`20261207000000`, `20261207000010`, `20261207000020`) are absent from the
repository. They cannot be deployed from this source tree.

## Edge Function deployment

| Check | Result |
| --- | --- |
| Function directories | 11 |
| Syntax validation | 11 of 11 pass |
| Deployed versions | Unknown |
| Authentication and authorization | Reviewed statically |
| CORS allow-list | Not implemented in source |
| Secrets | Not present and not printed |
| Deployment | Not performed |

## Frontend deployment

| Check | Result |
| --- | --- |
| Hosting configuration in repository | None found |
| Vercel team linked to the authorized account | None |
| Production URL | Unknown |
| Build output | `dist/` builds successfully |
| SPA fallback | Implemented in `server.mjs` |
| Health endpoint | `/api/health` |
| HTTPS | Not verifiable without a host |
| Deployment | Not performed |

## Authorized operator instructions

Run these commands only after confirming the project, backup and change window:

```bash
# 1. Confirm the CLI and project
supabase --version
supabase projects list
supabase link --project-ref vewplptpbmdtbtrydxck

# 2. Inspect remote history and schema drift
supabase migration list
supabase db pull --schema public
supabase db diff --schema public

# 3. Review the pending migration set, then apply
supabase db push --dry-run
supabase db push

# 4. Deploy edge functions
supabase functions deploy admin-provision-user --project-ref vewplptpbmdtbtrydxck
supabase functions deploy compliance-monitor --project-ref vewplptpbmdtbtrydxck
supabase functions deploy financial-reconciliation --project-ref vewplptpbmdtbtrydxck
supabase functions deploy integration-health --project-ref vewplptpbmdtbtrydxck
supabase functions deploy lodge-registration --project-ref vewplptpbmdtbtrydxck
supabase functions deploy monthly-report --project-ref vewplptpbmdtbtrydxck
supabase functions deploy notification-dispatch --project-ref vewplptpbmdtbtrydxck
supabase functions deploy owner-registration --project-ref vewplptpbmdtbtrydxck
supabase functions deploy payment-webhook --project-ref vewplptpbmdtbtrydxck
supabase functions deploy receipt-generator --project-ref vewplptpbmdtbtrydxck
supabase functions deploy user-management --project-ref vewplptpbmdtbtrydxck
```

Set `ALLOWED_ORIGINS` to the actual production origin before deploying. Do not
disable JWT verification.

## Rollback

No production migration was applied, so there is no database rollback to
perform for this release. For a future release:

1. Revert the merge commit on `main`, or deploy the previous frontend build.
2. If a migration was applied, use a reviewed forward corrective migration.
   Do not delete or edit the applied migration file.
3. Restore from the pre-deployment Supabase point-in-time recovery point if a
   data migration corrupts reference or financial data.
4. Re-deploy the previous edge function versions and verify `/api/health`.


---

## Post-integration note (2026-12-07, merge `0bcc05f`)

This document predates the merge of `feature/complete-hospitality-operations`
into `feature/production-integration` (merge commit `0bcc05f`). For authoritative
post-merge status, see [`FINAL_INTEGRATION_REPORT.md`](./FINAL_INTEGRATION_REPORT.md)
and the corrected sections in `TEST_REPORT.md` and `SECURITY_AUDIT.md`. Highlights:
multi-guest stays, payments with durable idempotency, immutable receipts and the
reception portal are now integrated; DB tests are 20/20 and RLS coverage is 58/58.
Administrator MFA/AAL2 (SEC-01) remains the blocking release gate.
