# Creative Phase 4: production operations

Date: 10 Dec 2026. Follows step 3d (commit 087da06, 301 e2e tests passing on GitHub). Covers Spec A Phase 2 ("Production operations") and the substitution workflow from Spec B. Everything stays behind the Creative feature flags. Nothing goes live until this phase's acceptance tests pass and the owner approves. Migrations stay on the scratch Neon branch until the owner approves them for production.

## What exists already

- **Suppliers and rates.** Suppliers, studios and rates (`creative_suppliers`, `creative_supplier_rates`, `creative_locations`) feed each day's *estimated* costing (`costProductionDay`).
- **Enquiries.** Private-production enquiries (`creative_enquiries`) arrive and are answered by hand with `mailto:` links.
- **Bookings.** Bookings with payments, refunds, balances, offers and postponing (3c, 3d).
- **Private file storage.** `document-storage.ts` keeps files in a private Netlify Blobs store, served only through a route that checks who's asking. It suits briefs, references and garment photos under about 5 MB each; large media waits for R2 in Phase 5.
- **Talent schedule.** The central talent schedule, with emergency "can't make it" reports from the talent portal.
- **Access.** Creative admin is admin-only (the `(admin-only)` route group).

## Ground rules (from earlier decisions)

- No automated email: customers see everything on their booking page, and staff get prefilled `mailto:` links. The spec's email templates become editable `mailto` texts.
- The company is not VAT registered: quotations and receipts say so.
- Money is stored as integer pence. SumUp takes every card payment; refunds are made in SumUp and recorded here.
- Payment, production, brief, garment and editing statuses are separate fields, so a booking can never show contradictory states.

## Steps

Each step gets its own plan, migration, tests and push, like 3a–3d.

### 4a. Creative briefs and references

- One brief per booking. It captures:
  - objectives, mood and style;
  - shot list and must-have shots;
  - products or outfits, with their order;
  - the usage the content is for (channels, period);
  - the model preferences already given at booking;
  - notes.
- Customers upload reference images and files: up to 10 files of 5 MB each per booking, in JPEG, PNG, WebP or PDF. They are private, so only the customer and staff see them.
- **Brief deadline:** set per production day; the default is 7 days before the day. After it, the brief is locked, and the customer asks for a change instead. Staff can unlock it.
- Staff approve the brief or send it back with a comment. The approved version is kept: a later change makes a new version, and history is shown.
- Journey stages on the customer's progress bar: Creative brief required, then Creative brief approved.
- Team alerts: brief submitted, and briefs still missing 3 days before the deadline (hourly job, once).

### 4b. Garment tracking (remote productions)

- **Customer side:** customers register each item (name, SKU, size, colour, quantity, declared replacement value, photos, handling notes) and the courier tracking number. They see the shipping address and instructions, the delivery deadline and the liability terms. Items can be changed until staff mark them received.
- **Staff side:** staff record:
  - the expected and actual delivery dates;
  - the quantity received per item;
  - each item's condition, with photos;
  - missing items;
  - the storage location;
  - the items used in the production;
  - the return packaging, return tracking and return confirmation.
- **Exceptions:** a documented damage or loss report covering what happened, when, photos, the declared value, the outcome (repair, replace, compensate, none) and the amount agreed. Each report has a status running open, then agreed, then closed.
- **Settings:** shipping address, instructions, return charge, delivery deadline (days before the day) and liability terms text. They are editable in admin; the return charge is an add-on.
- Statuses: Awaiting garments, Received, Issue found, Returned. The customer's page shows each one, and staff get a `mailto` text for each.

### 4c. Running the day: assignments, expenses, call sheets, substitutions

- **Production assignments.** Each supplier and staff member on a day has:
  - a role (photographer, videographer, editor, stylist, runner, production manager);
  - times;
  - an agreed fee;
  - a status: proposed, booked or cancelled.

  Booking a supplier makes its cost *committed*.
- **Expenses.** Each expense line on a day is estimated, committed or actual, with a category from the spec's list, the supplier, the amount, a receipt file (optional) and who recorded it. The day's finance panel shows estimated, committed and actual side by side, with expected and actual contribution. The margin warning and the override with a recorded reason stay as they are.
- **Model pay:**
  - gross fee = rate × paid hours;
  - commission is a percentage;
  - usage payments can be commissioned, uncommissioned or negotiated;
  - direct engagement means no commission.

  Each model's pay is worked out per day, and once confirmed it becomes the day's actual model cost.
- **Call sheet.** A printable page per day listing:
  - the address and access notes;
  - the schedule (setup, sessions, breaks, pack-down);
  - the crew with their roles and times;
  - the models;
  - for each session: the customer's brand, package and approved brief summary, and which garments.

  Phone numbers appear only for crew who agreed to share them. Model home addresses and customers' personal details never appear. Staff assigned to the day can open it.
- **Substitution.** When a model on a Creative day reports they can't make it (the portal's emergency report), or staff take them off, every affected booking is flagged:
  - Staff pick a replacement from models who are free, with the free ones suggested first.
  - Where the customer chose that model by name, the customer is asked to accept the replacement, or to move or take a refund. This is the same accept and decline pattern as 3d's offers.
  - Where the team casts, the swap just shows on the customer's page.
  - Nothing is swapped without a person deciding.

### 4d. Private quotations and extra payment requests

- From an enquiry, staff build a quotation. It covers:
  - the customer;
  - the proposed date and times;
  - the location;
  - the models;
  - photography and video requirements;
  - deliverables and usage rights;
  - itemised lines and a discount;
  - the reservation payment and balance;
  - the expiry date;
  - the terms.

  The supplier costs behind it give an internal margin that only staff see.
- **Sending a quotation:**
  - It is sent by a `mailto` link to a private page for the customer, who has to sign in or create an account.
  - The customer sees it and can print it; the printed page carries "not VAT registered".
  - The customer then accepts or declines it online.
- **Versions.** Each change after sending makes a new version, and the customer always sees the latest. An accepted version can't be edited: an amendment makes a new version that the customer accepts again.
- **Accepting.**
  - **What it creates:** the booking (fixed price from the quote) and a private production day with the quoted models and times.
  - **The pay link:** the customer pays the reservation payment through SumUp, as in 3c.
  - **No automatic confirmation:** the private day is held, not confirmed, until staff check the studio, suppliers and models and confirm it (Spec A §5C).
  - **Holds:** models are held provisionally from sending until the quote expires, or released straight away if staff choose.
- **Extra payment requests.** Staff can ask a customer for a further amount on any booking (an extra edit, return postage, a change). The request has a reason, an amount and a due date. The customer pays it with SumUp from their booking page, and it shows on the receipt.

### 4e. Team access and balance follow-up

- **Roles** (decision below). Every check is enforced on the server, never by hiding buttons.
- **Balances.** A "Money owed" view lists:
  - balances due and overdue;
  - unpaid extra payment requests;
  - refunds due.

  Each line has a prefilled reminder `mailto`. No automated reminders (no email service).
- **Journey.** The customer's progress bar runs through to Ready for production, then Production completed. The later stages (proofs, delivery) come in Phase 5.

## Out of scope for Phase 4

- Proof galleries, selections, finals, licences: Phase 5, with R2.
- Supplier and model portals beyond what the talent portal already has: Phase 6.
- Real emails or SMS: separate decision, no email service yet.
- Paying models and suppliers. Phase 4 records what's owed. Paying it through the existing staff-payout system could come later if wanted.

## Tests (Spec A 22–29 and 34 where they apply; regression gate stays all suites)

- Briefs: deadline lock, staff unlock, versions, other customers can't see files, file type and size limits.
- Garments: registering, receiving with condition, an exception from report to closed, returns, and the customer's page at each stage.
- Expenses: estimated, committed and actual totals; model pay rules (commissioned, uncommissioned, direct engagement); the spec's worked examples (£500 photography, £282 model pay) as unit tests.
- Call sheet: only assigned staff can open it; no customer emails, phone numbers or home addresses on it.
- Substitution: an emergency report flags bookings; a named model needs the customer's yes; casting by the team doesn't.
- Quotations: versions, expiry, accept then pay, which creates a booking and a held (not confirmed) private day; declined; an amendment after accepting.
- Extra payment requests: paid once only; shown on the receipt.
- Roles: each role reaches only what it should.

## Decisions needed before 4a

1. **Who on the team uses Creative.** Today only admins do.
2. **Garment liability.** A cap on the declared value VersaTalent accepts, and whether customers must have their own insurance.
3. **Brief deadline default.** 7 days before the production day, unless the day sets its own.
4. **Quotation holds.** Whether models stay held while a quote is waiting for an answer.

## Decided (10 Dec 2026)

1. **Team access:**
   - Managers run productions: briefs, garments, quotations, call sheets, assignments. They don't see refunds, margins or model pay.
   - Road managers and staff see only the call sheets and garments for the days they're assigned to.
   - Admins keep full access.
2. **Garment liability:** VersaTalent covers up to a cap per booking, editable, with a draft of £500. Above the cap, the customer insures the items. The terms text needs the owner's review.
3. **Brief deadline:** 7 days before the production day by default, editable per day. After it the brief locks, and staff can unlock it.
4. **Quotation holds:** staff choose per quote. It's ticked by default, holding the models provisionally until the quote expires.
