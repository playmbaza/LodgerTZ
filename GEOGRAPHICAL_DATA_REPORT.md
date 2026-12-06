# Geographical Data Report

Report date: 2026-12-07.
Scope: Tanzania administrative reference data and jurisdiction assignments.

## Summary

The repository contains the **schema** for geographical jurisdictions but no
**seed data**. The production-readiness delivery reported 31 regions, 170
districts, 170 mirrored councils and 3,643 wards/shehias from a 2018 COD-AB
source. None of those records exists in any reachable branch, and the production
database could not be queried from this environment.

| Reported item | Repository status | Verification |
| --- | --- | --- |
| 31 regions | No seed migration | Unverified |
| 170 districts | No seed migration | Unverified |
| 170 mirrored councils | No seed migration | Unverified |
| 3,643 wards/shehias | No seed migration | Unverified |
| 2018 COD-AB provenance | No provenance file | Unverified |

## What exists

- `public.geographic_jurisdictions` with levels `REGION`, `DISTRICT`,
  `COUNCIL`, `WARD`, `parent_id`, `active` and official-code fields.
- `src/components/JurisdictionFields.tsx` with cascading region, district,
  council and ward selectors.
- Admin RPCs to create and activate jurisdictions.
- Owner onboarding validation of the jurisdiction hierarchy.
- TRA office provisioning checks that the selected jurisdiction matches the
  office region.

## What is missing

- Any `insert into public.geographic_jurisdictions` seed.
- A dataset provenance record, licence note or source vintage.
- District-to-council mapping that distinguishes district councils, town
  councils and municipal councils.
- Zanzibar administrative structure.
- Inactive or historical jurisdiction handling.
- Lodge and officer assignment reconciliation against the seed.

## Modelling limitation

The reported district-to-council mirror is a modelling shortcut, not evidence of
complete official council coverage. Tanzania has district councils, town
councils, municipal councils and city councils, and Zanzibar has its own
administrative structure. A one-to-one district-to-council mirror will misassign
jurisdictions and must not be treated as authoritative.

## Required reconciliation strategy

1. Obtain an official, dated source from the National Bureau of Statistics,
   the President's Office, Regional Administration and Local Government, or the
   Zanzibar government. Record the source URL, dataset version and retrieval
   date in the migration header.
2. Load the reference data into a staging schema first and compare it with any
   existing `geographic_jurisdictions` rows by official code, not by name.
3. Produce a reconciliation report listing duplicates, orphans, invalid
   parent-child links, missing codes and councils whose parent is ambiguous.
4. Never widen an officer's geographical access as a side effect of correcting
   reference data. Preserve historical assignments and add new ones
   explicitly.
5. Apply a forward migration that is idempotent and transactional. Do not edit a
   previously deployed migration.
6. Verify counts and sample mappings after the migration, then regenerate
   TypeScript database types.

Until steps 1 to 6 are complete, the geographical dataset remains
**BLOCKED BY EXTERNAL REQUIREMENT**.


---

## Post-integration note (2026-12-07, merge `0bcc05f`)

This document predates the merge of `feature/complete-hospitality-operations`
into `feature/production-integration` (merge commit `0bcc05f`). For authoritative
post-merge status, see [`FINAL_INTEGRATION_REPORT.md`](./FINAL_INTEGRATION_REPORT.md)
and the corrected sections in `TEST_REPORT.md` and `SECURITY_AUDIT.md`. Highlights:
multi-guest stays, payments with durable idempotency, immutable receipts and the
reception portal are now integrated; DB tests are 20/20 and RLS coverage is 58/58.
Administrator MFA/AAL2 (SEC-01) remains the blocking release gate.
