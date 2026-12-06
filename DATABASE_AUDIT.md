# Database Audit

Project reference: `vewplptpbmdtbtrydxck`.
Audit date: 2026-12-07.
Audit method: static migration review plus PGlite migration tests. The production
database could not be reached from the execution environment.

## Connection status

A TCP connection to `db.vewplptpbmdtbtrydxck.supabase.co:5432` failed with
`Network is unreachable`. No Supabase access token or Supabase CLI was available.
Production schema, migration history, row counts and advisor output are therefore
**not verified**. Nothing in this document should be read as a production
inspection result.

## Migration inventory

Thirteen migration files are present in `supabase/migrations`:

| Version | File |
| --- | --- |
| 20261205000100 | `core.sql` |
| 20261205000200 | `security.sql` |
| 20261205000300 | `operations.sql` |
| 20261205171600 | `lodging_operations.sql` |
| 20261205174654 | `system_admin_role.sql` |
| 20261205174719 | `system_admin_platform.sql` |
| 20261206000100 | `backend_gap_tables.sql` |
| 20261206000200 | `operational_rpcs_reception.sql` |
| 20261206000300 | `operational_rpcs_admin.sql` |
| 20261206000400 | `automation.sql` |
| 20261206000500 | `storage_completion.sql` |
| 20261206100344 | `admin_system_admin_without_mfa.sql` |
| 20261206120000 | `security_hardening.sql` |

The production-readiness delivery reported three additional migrations:

- `20261207000000_country_reference_data.sql`
- `20261207000010_guest_country_validation.sql`
- `20261207000020_tanzania_geography_seed.sql`

None of these files exists in the repository or in any reachable branch. They
must not be assumed to be pending; they are absent.

## Static schema findings

| Check | Result |
| --- | --- |
| Public tables | 54 |
| Tables with RLS enabled | 54 of 54 |
| Policies | 76 |
| Tables with RLS but no policy | 1 (`bootstrap_records`, service-only) |
| `SECURITY DEFINER` functions | 86 |
| `SECURITY DEFINER` functions missing `search_path` | 0 |
| Storage policies | Present for audit attachments, business licenses, lodge documents and receipt buckets |
| Hard-coded service-role keys in tracked files | None found |

Run `npm run audit:rls` to reproduce the static RLS check. The command exits
non-zero if a public table lacks RLS.

## Security-relevant observations

1. **Admin MFA is not enforced at the database layer.** Migration
   `20261206100344_admin_system_admin_without_mfa.sql` redefines
   `private.is_active_system_admin()` without the `aal` claim check.
   `public.assert_admin_mfa()` calls that function, so its name overstates its
   behaviour. The migration test asserts that an `aal1` administrator can read
   the admin dashboard. This is a failed release gate, not a verified control.
2. **Provisioning is email-first.** `admin-provision-user` rejects requests
   without a valid email. Owner profiles require a phone number, but the
   invitation path does not support mobile-only accounts.
3. **No country reference table.** Country choices are a static list in
   `CountryField.tsx`. There is no database validation, no `update_guest` RPC
   and no country seed migration.
4. **No Tanzania geography seed.** The jurisdiction tables and cascading
   selectors exist, but there is no seed data and no provenance record.
5. **Receipts are internal references, not fiscal snapshots.** `receipts` stores
   `INTERNAL_ONLY`, a unique `request_id`, `receipt_code` and payment reference.
   It has no immutable snapshot payload and no receipt-specific immutability
   trigger.
6. **Payment idempotency is present.** `payments.request_id` is unique and
   `payment_adjustments.request_id` is checked before insertion.
7. **Grants are explicitly hardened.** `20261206120000_security_hardening.sql`
   revokes default table, sequence and function privileges from `anon` and
   `authenticated`, then reapplies the intended grants.

## Required production verification

Run these commands from an authorized environment before any migration is applied:

```bash
supabase --version
supabase link --project-ref vewplptpbmdtbtrydxck
supabase migration list
supabase db pull --schema public
supabase db diff --schema public
```

Then verify in SQL:

```sql
select version, name from supabase_migrations.schema_migrations order by version;
select schemaname, tablename, rowsecurity from pg_tables
 where schemaname = 'public' order by tablename;
select tablename, policyname from pg_policies where schemaname = 'public';
select count(*) from public.geographic_jurisdictions;
select level, count(*) from public.geographic_jurisdictions group by level;
```

Do not apply a migration until the remote history, the intended project and a
verified backup are confirmed.


---

## Post-integration note (2026-12-07, merge `0bcc05f`)

This document predates the merge of `feature/complete-hospitality-operations`
into `feature/production-integration` (merge commit `0bcc05f`). For authoritative
post-merge status, see [`FINAL_INTEGRATION_REPORT.md`](./FINAL_INTEGRATION_REPORT.md)
and the corrected sections in `TEST_REPORT.md` and `SECURITY_AUDIT.md`. Highlights:
multi-guest stays, payments with durable idempotency, immutable receipts and the
reception portal are now integrated; DB tests are 20/20 and RLS coverage is 58/58.
Administrator MFA/AAL2 (SEC-01) remains the blocking release gate.
