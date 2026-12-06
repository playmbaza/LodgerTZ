# System Audit

Audit date: 2026-12-07.
Repository: `playmbaza/LodgerTZ` at `main` `8c9e54f`.

## Architecture

| Layer | Implementation |
| --- | --- |
| Frontend | React 18, Vite 6, TypeScript 5.7, React Router 7 |
| State and data | Zustand, TanStack Query 5, Supabase JS 2 |
| Forms and validation | React Hook Form 7, Zod 4 |
| Charts | Recharts 2 (declared; no direct import found in `src`) |
| Backend | Supabase Postgres, RLS, RPCs, Auth, Storage |
| Edge runtime | Deno 2, 11 edge functions under `supabase/functions` |
| Serving | `server.mjs` static SPA server with `/api/health` and security headers |
| Tests | Vitest 4, PGlite 0.6, Playwright 1.49 |
| CI | GitHub Actions `verify` job on `ubuntu-latest`, Node 20 |

## Routes

| Path | Access |
| --- | --- |
| `/login` | Public |
| `/register` | Redirects to `/login` |
| `/set-password` | Invitation token flow |
| `/registration-status` | Lodge owner |
| `/admin/*` | System administrator |
| `/reception/*` | Receptionist |
| `/owner/*` | Lodge owner |
| `/council/*` | Council officer |
| `/tra/*` | TRA officer |
| `/unauthorized` | Public error page |

## Edge functions

Eleven function directories exist and pass syntax validation:

`admin-provision-user`, `compliance-monitor`, `financial-reconciliation`,
`integration-health`, `lodge-registration`, `monthly-report`,
`notification-dispatch`, `owner-registration`, `payment-webhook`,
`receipt-generator`, `user-management`.

`owner-registration` is a retired 410 stub. `admin-provision-user` verifies JWTs
and checks the caller's role. `payment-webhook` has no provider credentials and
must remain disabled until a real provider is configured.

## Build and performance

| Metric | Before integration | After integration |
| --- | --- | --- |
| Entry JavaScript | 751.70 kB | 660.79 kB |
| Entry gzip | 211.81 kB | 192.98 kB |
| Lazy chunks | None | `SystemAdminPortal` 77.59 kB, `OwnerRegistration` 16.99 kB, `LodgeDirectory` 2.08 kB |

The integration branch wraps the router in a `Suspense` boundary and lazy-loads
the system administrator portal, owner registration pages and lodge directory.
The entry chunk still exceeds 500 kB because the application shell, Supabase
client, router, query client, forms and Zod remain eager. The previously
reported 314.64 kB initial bundle could not be reproduced because the branch
that contained it is missing.

## Serving and hosting

`server.mjs` serves `dist` with SPA fallback, `X-Content-Type-Options`,
`X-Frame-Options` and `Referrer-Policy` headers. `/api/health` returns a JSON
health check. No `vercel.json`, `netlify.toml`, Dockerfile or deployment
workflow exists in the repository, and no Vercel team is linked to the
authorized account. Production hosting is therefore unknown and was not
deployed.

## Observability

- Edge functions emit structured JSON logs without guest PII or secrets.
- Application-level rate limiting exists in nine functions.
- System health events and integration events are recorded in Postgres.
- No external telemetry or error tracking is configured.

## Known architectural gaps

- One `guest_id` per stay; no stay-guest association table.
- No room capacity column.
- No immutable receipt snapshot.
- No country or geography reference tables.
- No server-side AAL2 enforcement for administrator RPCs.


---

## Post-integration note (2026-12-07, merge `0bcc05f`)

This document predates the merge of `feature/complete-hospitality-operations`
into `feature/production-integration` (merge commit `0bcc05f`). For authoritative
post-merge status, see [`FINAL_INTEGRATION_REPORT.md`](./FINAL_INTEGRATION_REPORT.md)
and the corrected sections in `TEST_REPORT.md` and `SECURITY_AUDIT.md`. Highlights:
multi-guest stays, payments with durable idempotency, immutable receipts and the
reception portal are now integrated; DB tests are 20/20 and RLS coverage is 58/58.
Administrator MFA/AAL2 (SEC-01) remains the blocking release gate.
