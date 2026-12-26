# Owner & Reception backend deployment

## Important: existing database
Back up your Supabase project and deploy to a staging copy first. Apply migrations in chronological order using `npx supabase db push` only after reviewing the migration plan. The final migration `20261226000100_owner_reception_only.sql` disables the three retired roles and removes access to retired modules; it does not delete historical data. Legacy role enum values and archived tables remain for compatibility.

For hosted Auth, explicitly enable email/password signups, require email confirmation, turn off anonymous signups, and add the deployed site's `/owner/onboarding` and `/set-password` paths to allowed redirect URLs. Use a strong password policy, email rate limiting and CAPTCHA if opening public signup. Do not expose a service-role key in the client. Configure production SMTP if needed.

Deploy `create-receptionist` with `npx supabase functions deploy create-receptionist`. The authenticated owner creates a receptionist for an active lodge membership. The edge function generates a login identifier, uses privileged Auth only on the server, and then atomically creates the profile/staff/membership via a service-only RPC. Share the generated login and password privately. An interrupted request can retry with the same details.

For an existing deployment, delete the retired Edge Functions via Supabase dashboard or CLI after the migration: `admin-provision-user`, `owner-registration`, `lodge-registration`, `compliance-monitor`, `user-management`, `monthly-report`, `integration-health`. Review any external schedules calling those endpoints. The compliance-reminder cron job is disabled by the final migration; operational reservation, checkout, monthly summary and notification jobs remain.

The old administration SQL history is retained intentionally, but its portal-level access is revoked in the final migration. New owner signup requires verified email and creates a profile/lodge membership with no approval steps. Pending verified owners without a lodge can complete setup; old applications are archived and not automatically converted. Existing suspended/rejected accounts are not silently reactivated. No real deployment or production migration was performed in this delivery.

## Guest self-service migration
Apply `20261226000200_guest_self_service.sql` after the owner/reception cutover. No additional staff role is created. Public guest RPCs expose only a lodge's available-room catalog, location selections and a single stay protected by a high-entropy guest ID. Private request tables are not directly readable or writable by anonymous users. Receptionist RPCs check active assigned-lodge membership. Payment confirmation and an immutable receipt are created atomically; checkout cannot release guest-linked stays until the existing ledger balance is settled and pending payment claims are reviewed. The expiry cron clears unapproved intake details. New guest intake is disabled by default until the owner enables it.

Production hardening: configure infrastructure rate limits and CAPTCHA/abuse monitoring before making public intake links widely available. The migration includes basic lodge/phone request limits, not IP-level bot protection. Restrict payment instructions to public business receiving details; never ask guests for mobile-money PINs or OTPs. No payment provider is connected. A guest's transfer reference is only a claim until reception verifies actual receipt of funds. Retain and protect personal data according to your operational retention policy; the guest ID is a private bearer credential valid for the stay and up to 90 days after checkout.

## Fresh production project (two-role baseline)

For a new, empty production project use `supabase/fresh-install` rather than replaying the legacy platform migration chain. The baseline has only two enum values and omits government/tax/administration endpoints. It is guarded to refuse unknown or nonempty application tables, including a known empty partial bootstrap. Enable pg_cron first, apply the two fresh-install SQL files in order, deploy `create-receptionist`, and run the verification suite. Historical migrations remain for existing installations and historical regression tests; do not run their full chain against the fresh baseline. Manage subsequent migrations against the fresh installation history.

Required hosted Auth settings: allow email signup and email verification, set Site URL to the production frontend origin, and allow the exact `/owner/onboarding` redirect. Configure a production SMTP provider for reliable confirmation delivery. Never put a service key in Vite configuration.

Run `TEST_FRESH_INSTALL=1 npm run test:db -- --maxWorkers=1` to exercise the fresh production schema and the historical checks locally.
