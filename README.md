# LodgeLedger TZ — Owner & Reception

A lodge operations application for Tanzania. Two account types, one sign-in screen, and no government, TRA or system administrator portal.

## Owner
- Register with an email and password, sign in immediately without email confirmation, then create the first lodge.
- Dashboard: rooms, occupancy, booked revenue, payments and guest nights.
- Add rooms, set nightly rates, guest capacity and extra guest charge.
- View the guest stay ledger (guest identity documents remain reception-only).
- Review monthly summaries and recent cash shift reconciliations.
- Create receptionist sign-ins and suspend/restore their lodge access.
- Edit lodge contact details.

## Reception
- Assigned-lodge dashboard and room board.
- Multi-guest check-in, checkout, guest register, reservations.
- Collect partial/full payments, issue internal receipts and manage cash shifts.
- No owner settings or staff management access.

## Local development
1. Install Node.js 20+ and run `npm ci`.
2. Copy `.env.example` to `.env.local` and supply the Supabase URL and publishable key.
3. Follow [Supabase setup](supabase/README.md), then run `npm run dev`.
4. Verify with `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:db` and `npm run build`.

## Upgrade notes
This is a source-code delivery, not a deployment. The final forward migration disables legacy system administrator, government and TRA accounts, removes their API access, and preserves historical database records. It does not erase existing lodges, guests, stays, or payments. Keep a database backup before applying it. The former approval process is replaced with immediate owner self-registration without email confirmation; neither the entered email address nor lodge details are verified as proof of ownership or business authenticity.

Older migrated database objects are retained for upgrade compatibility, not exposed as active portals. Historical compliance/tax functions are disabled. Existing approved owner and receptionist memberships remain the authority for lodge access.

The public homepage starts with guest check-in, guest-ID lookup for checkout/payment/receipts, and a separate staff login. Check-in opens the camera to scan the lodge QR; the lodge is identified directly, without any public lodge search. Existing lodge QR links open guest details directly.

## Guest self-service (QR)
Owner opens **Guest QR**, enables guest check-in, and can download/print the lodge QR or copy the public link. Optional public payment instructions can be configured there. Guests scan it with their camera, enter their details, choose an available room and nights, then receive a random private Guest ID. No account or dashboard is required. Reception sees a live-updating **Guest requests** inbox and verifies the identity and room before approval. The guest can open Check Out / Payment on the homepage, enter the Guest ID and submit payment details or request checkout. Only reception can verify actual funds, record payments, issue an internal receipt, and approve checkout after the balance is settled. Guest receipts download as PDF.

This is **manual payment confirmation**, not a payment gateway: guests pay using the lodge's real payment instructions. Never record payment based only on an unverified guest submission. Service is opt-in per lodge; disabling new check-ins does not prevent existing guests from accessing their receipts and requesting checkout. Guest codes are bearer secrets; instruct guests to keep them private. Pending requests expire after two hours and their intake details are purged by a scheduled job. Public QR check-in covers one primary guest; reception can add accompanying guests afterward.
