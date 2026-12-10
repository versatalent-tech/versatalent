# Creative step 3d: dashboards and production control

Date: 10 Dec 2026. Follows 3c (commit 6cbaf3a). Everything stays behind `creative_booking` / `creative_admin`. Nothing goes live until the acceptance criteria are met and the owner approves.

## What 3c left open

- Changing a day's status updates the day's own roster entries only. Booked sessions (their model entries and the bookings themselves) don't follow.
- The day's costing ignores real bookings (`bookings: []`), so minimums can't be judged.
- Customers can't pay a balance, cancel, see a receipt or add the session to a calendar. Admins can't confirm, postpone, cancel or refund at booking level.

## 1. Real bookings in the day's numbers (migration 054 + `creative-days.ts`)

- Feed reserved bookings (paid at least the deposit) into `costProductionDay`: actual revenue from the booking snapshots, models, editing, studio time.
- `checkMinimums` (finance.ts) on real figures: paid bookings, revenue, margin. The day panel shows "Minimum reached" or what is missing.
- **Minimum reached alert:** when a payment makes a day meet its minimums, the admins are notified once (bell and push). Nothing is confirmed automatically.
- **Not reached by the booking deadline:** the hourly job notifies the admins once, with the choices: extend the deadline, postpone, or cancel.
- The day's `auto_confirm` field stays unused in 3d (no automatic confirmation), as the spec allows only by explicit policy.

## 2. Day status reaches its bookings (`creative_day_set_status`)

- **Confirm** (existing checks kept): booking model entries become confirmed; customers see "Confirmed"; admins get a mailto list of affected customers.
- **Cancel:** every live booking is cancelled, holds and model entries released; paid bookings are marked "refund due" until a refund is recorded.
- **Postpone:** see decision below.
- A day with live bookings can't have its date moved directly (same rule as replanning sessions).

## 3. Booking-level actions (admin, audited)

- Cancel one booking (releases its session and models; paid ones become "refund due").
- **Refunds are recorded, not sent:** staff refund in SumUp, then record the amount, full or partial, the SumUp reference and a reason. Refunds can't exceed what was paid, and the same SumUp refund reference can't be recorded twice. (Same pattern as ticket refunds.)
- Resolve a `needs_resolution` booking: move to another free session, or cancel with refund due.
- Record a manual payment (bank transfer etc.) with a reference.

## 4. Customer side

- **Pay the balance** from the booking page (same SumUp flow and checks as the deposit). Overdue balances are listed for the team; no automated reminders (no email service).
- **Receipt:** printable page per booking listing items, payments and refunds; marked "not VAT registered", issued by VersaTalent Management Ltd. Not a VAT invoice.
- **Calendar file** (.ics) for the session, once reserved.
- **Progress indicator:** Reservation submitted, Awaiting confirmation, Confirmed, then later stages greyed out until Phase 4. Cancelled, postponed and refunded shown separately. Payment, reservation and production statuses stay separate fields.
- Customers can't cancel online in 3d; the page explains how to ask (contact link). Their cancellation rights are set out in the terms.

## 5. Tests (end to end, against the pretend SumUp)

Spec A tests covered by the end of 3d: 1, 2, 5–21, 31, 32, 33, 35. Of the rest:
- 3 and 4: enquiries, already covered in 3b.
- 30 (another customer's gallery): galleries come in Phase 5. Until then the same check is made for bookings and receipts.

New tests: balance payment; minimums reached and not reached; confirm reaching bookings; postpone and accept or decline; cancel day and single booking; full and partial refunds with limits and no duplicates; receipt and calendar privacy; a session across the October clock change; booking on an archived package version; existing suites still pass (35).

## 6. Out of 3d

Customer credits (record as a note for now), promotional codes, payment links, automated reminders and emails, uploads, briefs and garments (Phase 4), galleries (Phase 5).

## Decision needed: how postponing works

**A. Offer each booking another session (recommended).** Admin marks the day postponed and offers its bookings a session on another published day (in one go, or booking by booking). Each customer accepts, and the booking moves with its payment, held atomically, or declines and becomes "refund due". Nothing moves without the customer's agreement. The original day stays as a record.

**B. Move the whole day.** Admin moves the day to a new date; sessions, models and bookings shift together; each customer then accepts the new date or declines for a refund. Simpler for customers, but a failed model move blocks the whole day, and customers are moved before they agree.

## Decided (10 Dec 2026): option A, with reply-by dates

- Each offer has a reply-by date: 7 days by default, changeable by staff, never after the new day's booking deadline nor later than 2 days before the offered session.
- While the offer is open, the offered session and its models are held for that customer only. Payment stays on the booking; nothing more is charged.
- The booking page shows the offer with Accept and Decline. Staff see offers awaiting a reply (with mailto links), and can extend or withdraw them.
- No reply by the date: the offer lapses, the held session is released, the booking stays postponed with its money, and the team is alerted once (chase and offer again, cancel with refund due, or wait). Nothing is cancelled or refunded automatically; no credit is forced.
- If the offered day is itself postponed or cancelled, the offer is withdrawn and the team told.
