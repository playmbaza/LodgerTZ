# LodgeLedger TZ — Guest self-service verification

- TypeScript typecheck and Vite production build: passed (dependency annotation and bundle-size warnings are non-fatal).
- ESLint: passed.
- Unit tests: 5 passed.
- PostgreSQL/PGlite database regression tests: 27 passed. Includes the two-role cutover, multi-guest operations, public QR submission, idempotent check-in approval, cross-lodge isolation, payment-claim verification, immutable receipt, rejection of unpaid checkout, actual checkout and room cleaning state.
- Playwright browser tests: 7 passed using headless Chromium, including a mobile (390px) guest flow, no staff dashboard, Guest ID lookup, payment submission, and actual PDF download. Browser API responses used a mocked Supabase endpoint; database RPC behavior was separately exercised against PGlite.
- Edge function syntax checks: 5 retained functions passed.
- Production Supabase Auth/Edge integration and real payment-provider settlement have not been deployed or tested. Payment verification is manual; a provider integration requires a separate implementation.
- Before production use: run database migration on staging, test actual Auth, owner QR creation, reception accounts and guest submissions, and configure public intake rate limiting/CAPTCHA and deployed payment instructions.

The original archive contained only Git objects; the source was recovered from commit 8ea17b8 and updated with the two-role and guest self-service changes.
