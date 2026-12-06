# Delivery Report — Complete Hospitality Operations

Branch: `feature/complete-hospitality-operations` (off `main`)
Scope: Tasks 1–17 of the hospitality-operations directive — receptionist dashboard,
room management, multi-guest architecture, guest registration, multi-guest check-in,
add-guest-to-stay, reservations/transfers, guest register, payment collection, payment
integrity, receipt system, shift management, room charges, security/tenant isolation,
acceptance tests, and delivery.

## Summary of what was implemented

A single backward-compatible migration (`20261206180000_multi_guest_reception_completion.sql`)
upgrades the data model from one-guest-per-stay to many-guests-per-stay and adds the
operational RPCs the receptionist portal needs. The frontend gains a complete
receptionist workspace (dashboard, room board, multi-guest check-in, stay-guest manager,
guest register, payment collection, internal receipts) wired to those RPCs.

The single-guest model and every existing RPC signature are preserved; existing
single-guest stays are backfilled into the new `stay_guests` association.

## Migration version

`supabase/migrations/20261206180000_multi_guest_reception_completion.sql` (runs after the
existing `20261206120000_security_hardening.sql`). No existing migration was edited.

### Schema additions
- `public.countries` (iso_alpha2, name, calling_code) seeded with all 249 ISO 3166-1
  entries. Names generated from `Intl.DisplayNames(['en'], {type:'region'})`, the same
  source the frontend uses, so DB and UI cannot drift.
- `public.stay_guests` association table — `id, lodge_id, stay_id, guest_id, is_primary,
  relationship, checked_in_at, checked_out_at, created_by, request_id, created_at`;
  composite FKs to `stays(id,lodge_id)` and `guests(id,lodge_id)`; unique active guest
  assignment (`one_active_guest_stay`); exactly-one-active-primary invariant
  (`one_active_primary_per_stay`); lodge-scoped RLS.
- `public.stay_transfers` audit (from/to room, rate before/after, reason, request_id).
- `public.payment_attempts` durable idempotency store (request_id, fingerprint, status
  PENDING/SETTLED/REJECTED, payment_id).
- `guests` extensions: `email, id_issuing_country, residence_country, residence_region/
  district/council/ward, guardian_contact, relationship_to_primary, created_at`.
- `rooms` / `room_categories` extensions: `max_occupancy`, `additional_guest_charge`.
- `stays` extensions: `additional_guest_charge_total`, `guest_count_at_checkin` (agreed
  pricing snapshot — never recomputed from mutable room prices).
- `receipts` immutable snapshot columns: guest name, room number, amount, method, rate,
  nights, check-in, expected-out, total-paid-at-issuance, outstanding-at-issuance,
  classification.
- Existing single-guest stays backfilled into `stay_guests`; new PII tables excluded from
  the `supabase_realtime` publication (mirrors the `guests` guard).

### RPC contracts (new)
| Function | Args | Returns | Notes |
| --- | --- | --- | --- |
| `check_in_multi_guest` | p_room, p_nights, p_guests jsonb, p_amount, p_method, p_checkin_request, p_payment_request | table(stay_id, payment_id) | Atomic stay + all guests + optional initial payment; capacity vs room.max_occupancy; reservation-conflict guard. |
| `add_guest_to_stay` | p_stay, p_guest jsonb, p_request | uuid (stay_guest_id) | Adds an accompanying guest under a room lock; no new booking; capacity enforced. |
| `checkout_guest` | p_stay_guest | void | Individual checkout; primary refused while other active guests remain. |
| `reassign_primary_guest` | p_stay, p_new_guest_id | void | Keeps exactly one active primary; syncs `stays.guest_id`. |
| `transfer_room` | p_stay, p_to_room, p_new_rate, p_reason, p_request | uuid | Moves the stay row (guests/payments follow); rate preserved unless an explicit new rate is given. |
| `reject_refund` / `settle_refund` | p_refund[, p_request] / p_refund, p_reason | void | Complete the refund workflow (LODGE_OWNER). |
| `recover_payment` | p_request | table(request_id, status, payment_id, amount, method, stay_id) | Durable recovery; resolves an unresolved PENDING attempt safely. |
| `recover_receipt` | p_payment, p_request | uuid | Idempotent receipt recovery. |
| `configure_room_capacity` | p_room, p_max_occupancy, p_additional_guest_charge | void | LODGE_OWNER. |
| `get_reception_dashboard` | — | jsonb | All Task-1 KPIs, server-side aggregates. |
| `search_guests` | p_query, p_filters jsonb, p_limit, p_offset | table | Name/mobile/ID/citizenship/date/status/role filters + pagination. |
| `get_stay_guests` / `get_payment_history` / `get_receipt_detail` / `get_payment_collection` | … | jsonb | Read-side views. |

### Redefined (signatures unchanged)
`record_payment` (durable idempotency via `payment_attempts`; identical-parameter replay
returns the original; divergent retry rejected; overpayment cap uses the agreed booked
total), `check_out` (closes all remaining active guest assignments together), 
`create_internal_receipt` (writes immutable snapshots), `calculate_outstanding_balance`
(includes the agreed additional-guest total).

## Frontend (changed/added)
- `src/app/reception/ReceptionWorkspace.tsx` (new): `ReceptionDashboard` (Task-1 KPIs +
  quick actions), `ReceptionRoomsPage` (room cards with capacity, primary guest, dates,
  outstanding), `MultiGuestCheckInDrawer` (primary + dynamic accompanying cards, capacity
  guard, atomic submit), `StayGuestsDrawer` (view/add/individual-checkout/reassign),
  `GuestRegisterPage` (search + filters + pagination), `PaymentCollectionPage` (summary +
  server-side rows + collect/history drawers), `ReceiptsPage` + `ReceiptDetailDrawer`
  (snapshot detail, reprint).
- `src/app/App.tsx`: routes the reception pages to the new components; adds
  `/reception/receipts` to supported backend routes.
- `src/types/database.ts`: new tables, extended rows, new RPC signatures.
- `src/lib/countries.ts` (new) + `src/components/CountryField.tsx`: shared ISO country
  reference (code- and name-based selectors).
- `src/styles.css`: styles for the new reception components (responsive).

## Acceptance tests
`tests/db/multi_guest_reception.test.ts` — 19 PGlite scenarios covering: multi-guest
check-in (3 guests + payment), capacity enforcement, mandatory mobile (E.164), optional
email persistence, international guest (no TZ locations), invalid TZ hierarchy rejection,
occupied-room block, add-guest-to-stay + capacity, individual guest checkout + history
preservation, primary-checkout refusal, primary reassignment, partial/full payment +
overpayment + duplicate prevention, payment recovery after lost response + divergent-retry
rejection, idempotent immutable receipt snapshot, room transfer (guests/payments
preserved), stay extension, full refund workflow (request/authorize/settle/reject), shift
reconciliation, cross-lodge access rejection, reception dashboard aggregates.

## Automated test results (local, PGlite + Vite)
- `npm run typecheck` — pass (0 errors)
- `npm run lint` — pass (0 errors, 0 warnings)
- `npm run test` (unit) — 5/5 pass
- `npm run test:db` — 20/20 pass (1 existing + 19 new; existing suite still green — no regression)
- `npm run build` — pass (only the pre-existing Zod comment advisories and the bundle-size warning, both non-fatal and noted in the prior progress report)

## External dependencies
No new runtime dependencies were added. The countries seed is generated at migration
authoring time from the standard `Intl.DisplayNames` API (no network, no third-party
country data). `pgcrypto`/`gen_random_uuid` usage is unchanged from the existing
migrations.

## Database deployment note (important)
Migrations were validated in the project's PGlite (PostgreSQL-in-WASM) harness, which is
the established local validation path (Docker/`psql` and the hosted Supabase CLI session
are unavailable in this environment, as the prior progress report records). The migration
is ready to apply to a disposable Supabase stack or authorized staging project; it must be
coordinated with the integration agent and must not be applied to the shared production
database independently, per the directive. No hosted deployment, Edge Function serve, or
secret configuration was performed from this environment.

## Remaining defects / refinements
- The Tanzanian residence location selector in the multi-guest check-in form uses validated
  text fields (region/district/council/ward) rather than the cascading
  `JurisdictionFields` dropdown; the backend enforces the hierarchy against
  `geographic_jurisdictions` and rejects invalid combinations. Wiring the cascading
  selector (with id→name mapping) is a UX refinement.
- Edge Functions (`receipt-generator`, `payment-webhook`) were not modified; they continue
  to call the existing function names. `create_internal_receipt` now also writes snapshots,
  so a receipt generated via the edge function will carry the immutable snapshot.
- E2E (Playwright) coverage for the new reception flows is not added in this delivery; the
  DB-layer acceptance tests cover the contract. E2E requires a running Supabase stack.
- `additional_guest_charge` is honoured in `record_payment`, `calculate_outstanding_balance`,
  `get_reception_dashboard`, and `get_payment_collection`; `adjust_payment` /
  `review_payment_adjustment` still cap at `rate*nights` (they predate this work and use the
  default 0 charge). Migrating them to the full booked total is a follow-up.
- System Administrator MFA is still temporarily disabled (pre-existing); restore before
  production use.

Commit SHA and pull-request URL: see the pull request opened against `main`.
