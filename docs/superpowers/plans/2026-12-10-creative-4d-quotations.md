# Creative 4d: private quotations and extra payment requests

Date: 10 Dec 2026. Follows 4c (commit 6dccc4c, 312 e2e tests passing on GitHub). Part of `2026-12-10-creative-phase-4-production-operations.md`. Behind the Creative flags; migration on the scratch branch only until the owner approves.

## Migration 058 (`058_creative_quotations.sql`)

- `creative_quotations`: one per quote.
  - Reference `VTQ-XXXXXX`, the enquiry it came from (optional), the package it's based on (a "from"-priced private package, such as Private Collection).
  - The customer's name, email and brand, and the customer account once they open it signed in with that email.
  - Status: draft, sent, accepted, declined, expired, withdrawn.
  - Whether models are held while it waits (ticked by default), and the booking and private day it created.
- `creative_quotation_versions`: each version is kept as it was.
  - Date, start and end times (UK), studio, in person or remote, models.
  - Photography and video requirements, deliverables, usage rights.
  - Itemised lines (description, quantity, unit price), a discount, the reservation payment (a percentage) and the balance.
  - Expiry, terms.
  - Internal costs (supplier lines) that only staff see, for the margin.
  - Worked-out subtotal, total and reservation amount, so the customer always sees exactly what was sent.
  - Sent, accepted and declined times, and the decline reason.
- Private days: `creative_production_days.quotation_id`. A quote's day is never published, so it never appears on the public pages.
- Booking items gain kinds `quote_line` and `extra`; payments gain kind `extra` and a link to the request.
- `creative_payment_requests`: booking, reason, amount, due date, status (open, paid, cancelled), the payment that paid it, who asked and when.
- `creative_booking_hold` accepts an unpublished day when it belongs to a quote (otherwise unchanged).
- `creative_payment_received` handles `extra` payments:
  - the request is marked paid;
  - the amount is added to the booking as an `extra` line, and to the total and the amount paid, so balances and refunds keep adding up;
  - a request paid twice is flagged for a refund, like an overpaid booking.
- `creative_quote_accept(...)` does the acceptance in one locked step (below).

## Rules

- **Drafts and versions.**
  - A draft can be changed freely.
  - Once sent, any change makes a new draft version.
  - Sending a new version replaces the old one for the customer, who always sees the latest sent version.
- **Holds.**
  - When a quote is sent with "hold models" ticked, each quoted model gets a hold in the central schedule for the quoted times, until the expiry.
  - If a model isn't free, sending stops and says who.
  - A new version, a decline, a withdrawal or acceptance releases the old holds.
  - Unticked: nothing is held.
- **Expiry.**
  - After the expiry date the customer can't accept.
  - The hourly job marks the quote expired (the holds run out on their own).
  - Staff can send a new version with a later date.
- **Accepting** (signed in, with the quote's email, the latest version, not expired) does all of this in one step:
  - creates a private production day with one session at the quoted times, the quoted studio and method;
  - adds the quoted models to the day, which reserves them provisionally in the central schedule;
  - creates the booking at the quoted price: the quote lines and discount as its items, the quote's terms, team cast with the quoted models, held for payment;
  - returns the booking. The customer goes to its page to pay the reservation payment through SumUp, as in 3c.
  - The day stays open, not confirmed, until staff confirm it (Spec A §5C).
  - If a model is no longer free, nothing is created and the customer is told to contact us; the team is alerted.
- **Declining:** a reason is optional. The team is alerted, and the holds are released.
- **Amendments after acceptance:**
  - Staff make a new version, and the customer accepts it again. The booking's lines, discount, total and reservation amount are updated.
  - The date, times, studio, method and models are locked once accepted. Those changes go through the day page (moving the day, roster, substitutions), as for any booking.
  - The total can't go below what's already been paid (refund first).
- **Margin:** total minus internal costs, as a percentage. Staff only. A warning shows below the target margin; it doesn't block anything.
- **Not VAT registered:** the quote page and its printout say "VersaTalent Management Ltd is not VAT registered. No VAT is charged."
- **Extra payment requests:**
  - On any reserved booking, staff ask for an amount with a reason and a due date. Presets: "Return postage for your garments" (the garment return charge) and "Additional edit"; otherwise free text.
  - The customer pays from their booking page through SumUp.
  - A request is paid once only. Staff can cancel it while it's unpaid.
  - Paid requests show on the receipt with the payment.

## Customer

- `/creative/quotes/[reference]`: sign in or create an account. Only an account with the quote's email can see it, and anyone else gets "not found".
  - It shows the latest sent version: what's included, lines, discount, total, reservation payment and balance, expiry, terms, and the VAT line.
  - Buttons: Print, Accept (ticking the terms), and Decline.
  - Once accepted, it links to the booking.
- Booking page: a "Payment requested" card per open request, with a Pay button, and paid requests listed under payments.
- Receipt: extra lines and their payments.

## Admin

- **Quotations list** (`/admin/creative/quotes`): status, customer, date, total, expiry. "New quotation" starts a blank quote, or one from an enquiry (name, email, brand and dates copied).
- **Quote editor:**
  - the fields above, with lines and internal costs;
  - the live total, reservation amount and margin;
  - Save, Send (holds, then a `mailto` with the link), Withdraw;
  - the version history;
  - once accepted, links to the booking and the day.
- **Enquiry:** a "Create quotation" button. When the quote is sent, the enquiry is marked quoted.
- **Booking panel:** "Extra payment requests": add a request (reason, amount, due), with a `mailto` to tell the customer, and cancel one.
- **Team alerts:** quote accepted, quote declined, a model no longer free on acceptance, an extra payment received.

## Tests

- Unit tests: quote totals (lines, discount, reservation amount and rounding, balance) and margin.
- End-to-end:
  - Draft → send (holds made, mailto) → the customer must sign in with the right email → amend before acceptance (new version, old holds released) → accept → a booking and a private, unpublished, unconfirmed day with the models reserved → pay the reservation payment → reserved.
  - Decline, and expiry (accepting refused after expiry; marked expired by the hourly job).
  - A model taken elsewhere before acceptance: refused, nothing created.
  - An amendment after acceptance: the booking's total changes; date and models are locked; the total can't drop below what's paid.
  - Extra payment request: paid once only, shown on the receipt; cancelled requests can't be paid; staff only.
  - The quote page and printout never show internal costs or margin.
