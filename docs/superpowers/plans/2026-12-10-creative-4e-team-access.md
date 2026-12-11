# Creative 4e: team access and money owed

Date: 10 Dec 2026. Follows 4d (commit cc1b27d, 315 e2e tests passing on GitHub). Last step of Phase 4 (`2026-12-10-creative-phase-4-production-operations.md`).

## Decided (10 Dec 2026)

- **Managers** run productions: briefs, garments, quotations, call sheets, assignments. They don't see refunds, margins or model pay.
- **Road managers and staff** see only the call sheets and garments for the days they're assigned to.
- **Admins** keep full access.
- Every check is made on the server. Hiding a button is never the only protection.

## Roles in detail

### Permissions

The existing permissions stay. One new one, `creative.setup`, covers the catalogue and day setup.

| Permission | Who | Covers |
|---|---|---|
| `creative.view` / `creative.manage` | admin, manager | Running productions (below) |
| `creative.setup` (new) | admin | Packages, add-ons, studios and suppliers (changes), model profiles, website content, creating and editing days (dates, prices, costs, slots), publishing, postponing and cancelling days, customers' reset links |
| `creative.finance` | admin | Refunds, recorded payments, cancelling bookings, moving bookings (offers), expenses and receipts, model pay, the finance panel, costings and margins, quote internal costs and margins, refunds due |
| `creative.production` | road manager (and admin, manager) | Call sheets and garments, only for days where they're on the crew |

### What a manager can do

- **Overview, days and bookings:** see production days and their sessions, roster, briefs and garments. They can't see costs, prices, margins, break-even figures or takings.
- **Models and crew:** add and remove models on a day, book crew and handle substitutions. Crew fees are shown, because managers agree them.
- **Confirming:** confirm a day and mark it completed. If confirming needs a margin override, an admin has to do it, and the manager is told so without being shown the margin.
- **Bookings:** see bookings without the refunds. They can answer briefs, handle garments and raise extra payment requests.
- **Quotations:** create, edit, send and withdraw them. Internal costs and the margin are hidden, and a manager's save keeps the internal costs an admin entered.
- **Also:** enquiries, customers (read only, no reset links or disabling), call sheets for every day, and money owed (balances and unpaid requests, not refunds).
- **Not allowed:** a model's paid hours (they set model pay), and moving, cancelling or refunding bookings.

### What a road manager can do

- **"My productions" page** (`/admin/productions`): the days they're on as crew, with a call sheet link. It shows each remote booking's garments by brand and reference only, with no customer details.
- **Garments on those days:** record receiving, item condition, photos, use on the day and the return, and report an issue they find (a description, no amounts).
- **Not allowed:** adding, editing or deleting items, deciding an issue's outcome and amount, customers' contact details, and everything else in Creative (403).
- **Taken off the crew:** the day and its garments disappear for them.

## Money owed (`/admin/creative/money-owed`)

Worked out from existing data, so no migration is needed.

- **Balances:** reserved and postponed bookings with a balance left. They're marked overdue when the payment deadline has passed (or 7 days before the day if there's no deadline), and "due soon" within 7 days.
- **Extra payment requests:** still open, marked overdue after their due date.
- **Refunds due:** admins only. Bookings where a refund is owed (`refund_due`).
- **Each line has:** a reminder `mailto` with prefilled text, and a link to the booking.
- **Not included:** automated reminders.

## Customer journey

The progress bar runs:

1. Reservation submitted
2. Awaiting confirmation
3. Production confirmed
4. Creative brief approved
5. Garments received (remote bookings only)
6. Ready for production
7. Production completed
8. Content delivered (Phase 5)
9. Garments returned (remote bookings only)

**Ready for production** is ticked when all of these hold:
- the day is confirmed;
- the brief is approved;
- the balance is paid;
- the garments have arrived (remote bookings only).

## How it's built

- **Permissions:** `permissions.ts` gains `creative.setup`. Managers get `creative.view` and `creative.manage`; road managers get `creative.production`. Each route's permission is updated according to the tables above.
- **Removing hidden data:** the server leaves out what a role can't see, using `creative-access.ts` helpers:
  - day detail and lists: no costing, scenarios, break-even, price and cost fields, or takings;
  - running the day: crew, substitutions and suppliers only;
  - booking detail: no refunds or refund amounts;
  - quotes: no internal costs or margin;
  - catalogue defaults: no commission or margin.
- **Road manager checks:** garment routes call `creativeGarmentContext(bookingId, action)`. Admins and managers pass. Road managers pass only for their crew days and the allowed actions.
- **Pages:**
  - Pages managers use move from `(admin-only)/creative` to `(protected)/creative`, with a layout that needs `creative.view`. That covers the overview, days, bookings, customers, enquiries, quotes and money owed.
  - Setup pages stay admin-only: packages, add-ons, models, studios, website.
  - The URLs don't change.
  - The Creative tabs show each role only its own pages.
  - The admin home links managers to Creative and road managers to "My productions".

## Tests

- **Unit tests:** the permission map, and the money owed rules (due, overdue, refund).
- **End-to-end tests ("Creative team access"):**
  - **Manager:**
    - can see days, but no costing;
    - can see a booking, but no refunds;
    - quotes have no internal costs, and saving keeps the admin's costs;
    - refused (403) on refunds, expenses, model pay, packages, day editing and publishing;
    - confirming needs an admin when the margin is low.
  - **Road manager:**
    - sees only their own days on "My productions";
    - can handle garments on an assigned day;
    - refused (403) on another day's garments and on bookings, quotes and days.
  - **Money owed:** balances, overdue, open requests, refunds for admins only, and the mailto text.
  - **Journey:** Ready for production, then Production completed.
- **Then:** the full Creative, availability and notification suites.
