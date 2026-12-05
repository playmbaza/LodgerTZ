# LodgeLedger TZ

Production-oriented React/TypeScript hospitality and compliance SaaS prototype for Tanzania.

## Local demonstration

```powershell
npm install
npm run dev
```

Demo accounts are enabled in Vite development mode or with explicit `VITE_DEMO_MODE=true`. To keep the established Node startup path, copy `.env.example` to `.env.local`, run `npm run build`, then `node server.mjs`. If there is no production build yet, `node server.mjs` starts Vite middleware for local development. Set `PORT=8091` if port 8080 is already occupied.

## Supabase local setup

Docker Desktop and the Supabase CLI are required for a real local Supabase stack:

```powershell
supabase start
supabase db reset
```

`db reset` drops and recreates the local database; use it only on a disposable local stack. The seed contains fictional lodges and rooms only. Public signup is disabled. Do not grant roles by editing `profiles` or user metadata: the System Administrator bootstrap, Edge Functions, verified account invitations, and audited RPCs are the supported provisioning paths. See [supabase/README.md](./supabase/README.md).

For frontend Auth, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`. Never use a secret/service-role key in the browser. Owner registration is invitation-only, verifies email before business application submission, stores documents in a private size- and MIME-restricted bucket, and requires verified documents plus an active configured ward before approval.

For local Edge Functions, copy `supabase/functions/.env.example` to the ignored `supabase/functions/.env`, replace every placeholder, then run `supabase functions serve`. Configure distinct HMAC and redirect secrets in each hosted environment; Auth redirect allow-lists must include the deployed `/set-password` URL. The System Administrator must be bootstrapped once using the server-only procedure in [supabase/README.md](./supabase/README.md), then enroll TOTP MFA before accessing `/admin`.

The frontend reads the role and account status from `public.profiles` after Supabase Auth. RLS and database RPCs enforce tenant, account, MFA, and jurisdiction restrictions. Government officers need active assignments attached to verified institutions/offices and active jurisdiction records; profile text alone does not grant access.

The supplied example client is illustrative; the application client is [src/lib/supabase.ts](./src/lib/supabase.ts).

## Backend completion and deployment

The Supabase backend now covers lodge operations (rooms, categories, reservations, stays, extensions, housekeeping), finance (payments, partial payments, adjustments with owner review, refunds, receipts, staff shifts, expenses, revenue ledger, reconciliation, daily/monthly revenue, occupancy), lodge administration (registration applications, lodge updates, room management, staff assignment/suspension, dashboards), council operations (jurisdiction dashboard, registered lodges, levy assessments/collections, inspections, internal reports) and TRA operations (taxpayer dashboards and summaries, declared-turnover reconciliation, return review, audit notices, compliance summaries, taxpayer reports). Five idempotent `pg_cron` jobs run reservation expiry, overdue-checkout alerts, monthly summaries, compliance reminders, integration recovery and notification pruning; rooms, reservations, stays, payments and notifications (never guest identity tables) are published for RLS-authorized realtime.

Deployment sequence for the linked project (PowerShell):

```powershell
npx supabase --version
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase migration list
npx supabase db push --dry-run
npx supabase db push
npx supabase functions deploy user-management --project-ref YOUR_PROJECT_REF
npx supabase functions deploy lodge-registration --project-ref YOUR_PROJECT_REF
npx supabase functions deploy payment-webhook --project-ref YOUR_PROJECT_REF
npx supabase functions deploy receipt-generator --project-ref YOUR_PROJECT_REF
npx supabase functions deploy notification-dispatch --project-ref YOUR_PROJECT_REF
npx supabase functions deploy financial-reconciliation --project-ref YOUR_PROJECT_REF
npx supabase functions deploy monthly-report --project-ref YOUR_PROJECT_REF
npx supabase functions deploy compliance-monitor --project-ref YOUR_PROJECT_REF
npx supabase functions deploy integration-health --project-ref YOUR_PROJECT_REF
npx supabase functions deploy admin-provision-user --project-ref YOUR_PROJECT_REF
npx supabase functions deploy owner-registration --project-ref YOUR_PROJECT_REF
npx supabase functions list --project-ref YOUR_PROJECT_REF
```

`supabase db push` can also target the database directly with `--remote="<database url>"` when linking is not available. Configure function secrets through the dashboard or `supabase secrets set` (never commit them). Integration adapters (M-Pesa, Airtel Money, Mixx by Yas, HaloPesa, GePG, TRA EFD/VFD) stay `Not Configured` until genuine provider credentials and authorization exist; the webhook endpoint refuses to confirm or fabricate payments while they are disabled.

## Development

```powershell
npm run dev
npm run test
npm run test:db
npm run typecheck
npm run lint
npm run build
npm run test:e2e
```

## Demonstration boundaries

- Quick demo logins are development-only synthetic accounts.
- Data is fictional and stored locally in browser storage.
- Government, mobile-money and fiscalization integrations are not connected.
- No official control numbers, VAT determinations or tax submissions are generated.
- Municipal levies and tax calculations are explicitly labelled as estimates or assumptions.
- Supabase credentials and official institutional authorization are required for production integrations.
- The schema includes core lodge operations plus internal reservations, finance, staff, compliance, notification, system-administration and Storage records, idempotent scheduled maintenance jobs and an RLS-authorized realtime publication. No official TRA/GePG integration, fiscal submission, payment settlement or guest-ID encryption is claimed.
- `npm run test:db` executes migrations and selected RLS/RPC checks in an ephemeral PostgreSQL-in-WASM database. This is supplementary validation, not a substitute for running the migrations, SQL tests, and security advisors on a disposable Supabase stack or authorized staging project.
- Hosted deployment and Supabase advisors are pending Docker and authorized project access. Do not deploy unverified changes or seed fictional data in production.
- Credentials pasted into chat or source-control tooling should be considered compromised and rotated before any live deployment. Keep service-role and database credentials out of frontend variables and committed files.
