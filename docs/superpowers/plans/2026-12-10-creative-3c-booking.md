# VersaTalent Creative, step 3c: customer accounts, booking and payment

Date: 10 December 2026. Branch: `feat/creative-phase-0`. Switch: `creative_booking` (off until every check below passes).

Builds on 3a (catalogue, days, slots, roster, costing) and 3b (public pages, enquiries). The customer dashboard, admin booking actions (confirm, postpone, cancel, refunds) and "minimum reached" alerts are step 3d.

## 1. Customer accounts

**Recommendation: a separate `creative_customers` table, not a new role on `users`.**

`users.email` is unique, and VIP members and talents already have rows there. A customer who is also a VIP member would collide with their own membership record. A separate table keeps customer sign-in apart from every existing login: team, staff, talent portal and VIP.

- **Table `creative_customers`:**
  - Name, email (unique, case-insensitive), phone and a bcrypt password hash.
  - Brand name, website and social handles.
  - Status (active or disabled) and `session_version`.
  - Marketing consent, and when the customer accepted the terms.
- **Sign-in:**
  - The customer has their own cookie (`creative_session`), signed like the existing sessions. It also carries `session_version`, so raising the version signs out every device.
  - Accounts are created and signed into with email and password, during booking or at `/creative/account`.
  - Sign-in reuses the existing limit on failed attempts per email and per connection (`login-throttle`).
  - Signing out on one device and changing the password are both supported.
- **Forgotten password (decided):**
  - An admin creates a one-time reset link from the customer's record and sends it by hand.
  - The link lasts 24 hours, works once, and only a hash of it is stored.
  - Using it raises `session_version`, which signs out every other session, and is recorded in the audit log.
  - The link uses a new table, `creative_customer_tokens`, built the same way as the team's `auth_tokens`.
- **No email verification:** there is no automated email. Anyone could sign up with an email that isn't theirs, but nobody can get into an existing account without its password.
- **Admin:** a Customers tab (admin-only) lists customers and their bookings, and has "Create reset link" and "Disable account".

## 2. Bookings and holds

Migration `053_creative_bookings.sql` adds:

- **`creative_bookings`:**
  - Booking reference: VTC-XXXXXX, unique.
  - Links to the customer, the day and the slot.
  - The package version, and the method: in person or remote.
  - Statuses, kept separate:
    - Reservation: `held`, `reserved`, `needs_resolution`, `cancelled`, `expired`.
    - Payment: `unpaid`, `deposit_paid`, `paid`, `refunded`, `partially_refunded`.
    - Production: follows the day (`awaiting_confirmation`, `confirmed`, …).
  - The hold's expiry time.
  - Totals in pence, the deposit percentage used, the amount due now, the balance and the payment deadline.
  - Collection details (jsonb).
  - Model choices or preferences.
  - The terms the customer accepted (a copy of the text and when they accepted it).
- **`creative_booking_items`:** snapshots of the package and each add-on, in pence. Later price changes never touch them (Spec A tests 18 and 19).
- **`creative_payments`:**
  - One row per SumUp payment page.
  - The SumUp reference is unique, so a payment is only ever recorded once (test 10).
  - Each row stores the amount, its kind (deposit, full or balance) and its outcome.
- **Holding a slot:**
  - Each step happens in one database transaction, with the slot row locked:
    1. Release holds that have expired.
    2. Refuse if the slot is closed or already taken by a live booking.
    3. Otherwise create the booking with a 15-minute hold (`availability.hold_minutes`).
  - A partial unique index on the slot makes a double booking impossible, even if two requests arrive at the same moment (test 6).
  - Models:
    - **Fixed casting or customer choice:** each chosen model gets a `creative_session` entry, made with `schedule_reserve` inside their day entry, as a hold that expires with the booking.
    - **Admin-led casting:** only preferences are stored.
    - A model who isn't on the day's roster, or who is already taken at that time, is refused (tests 5 and 21).
- **Hold expiry:**
  - An expired hold frees the slot at once for the next customer (test 7).
  - It's tidied up the next time anyone books. A scheduled job isn't needed.

## 3. Booking wizard (`/creative/book`)

The steps follow Spec A §10. A booking summary stays on screen throughout, and every step works on a phone and with the keyboard.

1. **Package:** only packages that are published and have a fixed price.
2. **Method:** in person or remote. Choosing private production goes to the existing enquiry form.
3. **Date and session:** only dates that are published and open, with real availability. If nothing suits, there's a link to register availability. A date-first route also works from the calendar's "Book" button.
4. **Models:**
   - **Customer choice:** pick from the models on that day's roster.
   - **Admin-led:** state preferences.
   - **Fixed:** shown for information only.
   - Customers see only the models' public details.
5. **Collection details:** brand, product category, number of outfits, sizes, audience, objectives, usage and formats, entered as text and links. File uploads come with creative briefs in Phase 4, once private storage (R2) is set up.
6. **Add-ons:** only active add-ons that suit this package and method, with a confirmed supplier cost and no extra production time. The total updates as they're chosen.
7. **Review:**
   - Itemised: package, add-ons, VAT ("not VAT registered"), total, deposit, balance and payment deadline.
   - Production status: "not guaranteed until confirmed".
   - What's included, usage rights, and the cancellation and refund terms.
   - The customer must tick to accept the terms.
8. **Sign in or create an account.**
9. **Pay:** a deposit (50% by default; set per date, then per package, then for the whole platform) or the full amount, through SumUp Hosted Checkout.

**Confirmation page** (`/creative/bookings/[reference]`, owner only):
- Shows the reference, what has been paid, and that the production date isn't confirmed yet.
- Clearly distinguishes "payment received" from "production confirmed".
- No automated email. Admins get a bell notification and a mailto link.

## 4. Payment (SumUp Hosted Checkout)

The same pattern as tickets and membership:

- **Starting a payment:** a reference `vtc-<booking>-<attempt>` and a return URL to the existing `/api/webhooks/sumup-online`.
- **When a payment counts:**
  - Only after we read the checkout back from SumUp and it's PAID, for our merchant, with the exact amount, currency and reference.
  - Returning to the success page alone counts for nothing (test 8).
- **Webhook:** `confirmAnyCheckout` gains a Creative branch, and duplicate notices change nothing (test 10).
- **A failed or cancelled payment:**
  - The hold stays until it expires.
  - The customer can try again, which renews the hold if the slot is still free (test 9).
- **Late payment:** a payment arriving after the hold expired tries to hold the slot and models again.
  - If that works, the booking goes ahead.
  - If not, it becomes `needs_resolution` and admins are told. No clashing booking is ever created.
- **Paying before the minimum is reached:** the booking is `reserved` while production stays "awaiting confirmation". The day is never confirmed automatically (test 11).
- **Refunds:** recording refunds against SumUp is part of 3d, alongside postpone and cancel.

## 5. Terms and wording

- A new editable content block, "Booking terms": cancellation, refunds and usage, editable in the Website tab.
- Each booking keeps a copy of the text the customer accepted.
- I'll draft a starting text based on the spec:
  - The six-month usage licence (website and organic social).
  - A full refund if VersaTalent can't confirm the production.
  - Credits only if the customer agrees.
- **Please review that text before switching booking on.**

## 6. Tests

- **Unit tests:** deposit and balance arithmetic, which deposit setting wins, and hold expiry.
- **End-to-end (added to `e2e/tests/creative.spec.ts`), against the pretend SumUp:**
  - The Spec A tests: 1, 2, 5, 6, 7, 8, 9, 10, 11, 19 and 21.
  - Customer sign-up, sign-in limits and reset links (single use, expired, signs out other sessions).
  - One customer can never see another's booking.
  - Booking stays hidden while `creative_booking` is off.
- **Browser check:** the full journey on desktop and on a phone, on the scratch database.

## 7. Order of work

1. Migration 053, applied on the scratch database branch first.
2. Customer accounts, sign-in and admin reset links.
3. Holds and the booking repository, with the concurrency test.
4. The wizard pages.
5. The SumUp payment, webhook and late-payment handling.
6. Tests, then the browser check.
7. Ask before committing.

Nothing touches the live database. Migrations 048–053 go to production only with your OK at release.
