# LodgeLedger TZ

Production-oriented React/TypeScript hospitality and compliance SaaS prototype for Tanzania.

## Local development

```powershell
npm install
npm run dev
```

There are no demo accounts or client-side sample business records. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` and sign in with an authorized account. Without Supabase configuration, authentication and protected workspaces remain unavailable. To keep the established Node startup path, copy `.env.example` to `.env.local`, run `npm run build`, then `node server.mjs`. If there is no production build yet, `node server.mjs` starts Vite middleware for local development. Set `PORT=8091` if port 8080 is already occupied.

## Supabase local setup

Docker Desktop and the Supabase CLI are required for a real local Supabase stack:

```powershell
supabase start
supabase db reset
```

`db reset` drops and recreates the local database; use it only on a disposable local stack. It applies migrations without loading sample lodges, rooms, guests, or accounts. Public signup is disabled. Do not grant roles by editing `profiles` or user metadata: the System Administrator bootstrap, Edge Functions, verified account invitations, and audited RPCs are the supported provisioning paths. See [supabase/README.md](./supabase/README.md).

For frontend Auth, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`. Never use a secret/service-role key in the browser. Owner registration is invitation-only, verifies email before business application submission, stores documents in a private size- and MIME-restricted bucket, and requires verified documents plus an active configured ward before approval.

For local Edge Functions, copy `supabase/functions/.env.example` to the ignored `supabase/functions/.env`, replace every placeholder, then run `supabase functions serve`. Configure distinct HMAC and redirect secrets in each hosted environment; Auth redirect allow-lists must include the deployed `/set-password` URL. The System Administrator must be bootstrapped once using the server-only procedure in [supabase/README.md](./supabase/README.md). System Administrator MFA enforcement is temporarily disabled in both the app and database; restore it before production use.

The frontend reads the role and account status from `public.profiles` after Supabase Auth. RLS and database RPCs enforce tenant, account, and jurisdiction restrictions. Active System Administrators currently do not need AAL2/MFA; other role and tenant checks remain enforced. Government officers need active assignments attached to verified institutions/offices and active jurisdiction records; profile text alone does not grant access.

The supplied example client is illustrative; the application client is [src/lib/supabase.ts](./src/lib/supabase.ts).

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

## Data and integrations

- The frontend does not contain demo login, mock business records, or persisted browser-side operational data. Database test fixtures are isolated to the automated test suite.
- Government, mobile-money and fiscalization integrations are not connected.
- No official control numbers, VAT determinations or tax submissions are generated.
- Statutory rates are not hardcoded and calculations are unavailable until verified rules are configured.
- Supabase credentials and official institutional authorization are required for production integrations.
- The schema includes core lodge operations and additional internal reservations, finance, staff, compliance, notification, system-administration, and Storage records. No official TRA/GePG integration, fiscal submission, payment settlement, guest-ID encryption, scheduled jobs, or realtime publication is claimed.
- `npm run test:db` executes migrations and selected RLS/RPC checks in an ephemeral PostgreSQL-in-WASM database. This is supplementary validation, not a substitute for running the migrations, SQL tests, and security advisors on a disposable Supabase stack or authorized staging project.
- Hosted deployment and Supabase advisors are pending Docker and authorized project access. Do not deploy unverified changes.
- Credentials pasted into chat or source-control tooling should be considered compromised and rotated before any live deployment. Keep service-role and database credentials out of frontend variables and committed files.
