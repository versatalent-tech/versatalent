# Creative step 4c: running the day

Date: 10 Dec 2026. Follows 4b (commit 9a7cc65). Part of Phase 4. Everything stays behind `creative_admin`. Migration 057 goes on the scratch branch only.

## What exists already

- The roster (`creative_production_roster`) copies each model's pay terms when they're added to a day: hourly rate, commission, usage policy and amount, direct engagement, and paid minutes.
- `finance.ts` has the spec's formulas: `modelPay` and `photographyCost`, with the £500 photography and £282 model pay examples as unit tests. `costProductionDay` gives the day's estimate.
- Bookings record how models were cast:
  - `chosen`: the customer picked them by name;
  - `fixed`: the day's set cast;
  - `preferences`: the team casts.

  Named and fixed models are linked in `creative_booking_models`.
- The portal's "I can't make it" report saves an emergency block over the work's time, and the team is told.

## Decided here (defaults; the owner can change them)

- **Whose approval is needed.** As the Phase 4 plan says, the customer is asked only when they chose the model by name (`chosen`). A fixed cast is set by the team, so a swap there applies straight away and shows on the customer's page. Bookings cast by preference aren't tied to a model, so a roster change doesn't touch them.
- **Call sheet access.** A call sheet can be opened by admins, and by team members assigned to that day as crew. The wider role rules come in 4e.
- **Phone numbers.** A crew member's phone appears on the call sheet only if they've agreed to share it (ticked on their assignment).

## 1. Migration 057

- **`creative_assignments`:** crew on a day.
  - Who: a supplier, a team user (`users`), or a name.
  - Role: photographer, videographer, editor, stylist, hair and make-up, runner, production manager or other.
  - Start and end times.
  - The agreed fee.
  - Status: proposed, booked or cancelled.
  - A phone number, with "share on the call sheet".
  - Notes.
- **`creative_expenses`:** the day's cost lines.
  - Category, description, supplier, amount.
  - Stage: estimated, committed or actual.
  - A receipt (optional) in the private store.
  - Who recorded it.
  - The assignment it came from, if any.

  Booking an assignment adds or updates a committed line for its fee. Cancelling the assignment removes that line, unless it has already been marked actual.
- **Model pay confirmation:** new columns on the roster.
  - The confirmed gross pay, commission, usage payment and net pay, and the number of customers used.
  - When the pay was confirmed, and by whom.
- **`creative_substitutions`:** a model who can't do a day, and what happens about it.
  - The outgoing roster line and model, and the reason: they reported they can't make it, or staff took them off.
  - Status: open or resolved.
  - The replacement.
  - A note on how it was resolved.
- **`creative_substitution_bookings`:** each affected booking.
  - Whether the customer's approval is needed (a model chosen by name).
  - Status:
    - waiting for a decision;
    - asked, with a reply-by date and time;
    - accepted, or declined;
    - swapped (no approval needed);
    - resolved another way (moved, refunded or cancelled through the existing tools).

## 2. Rules (pure, unit tested)

- **Expense totals by stage:**
  - Estimated is the existing estimate.
  - Committed is the committed and actual lines, plus model pay (confirmed where confirmed, otherwise the estimate for each model on the roster).
  - Actual is the actual lines plus confirmed model pay.
- **Contribution:**
  - expected contribution = net revenue − committed costs;
  - actual contribution = net revenue − actual costs.
- **Model pay for the day:** `modelPay` with the roster's terms and the number of paid bookings. Confirming it saves the figures, and later changes to the terms don't change a confirmed figure until it's confirmed again.
- **Who needs approval:** bookings cast `chosen` with the outgoing model, yes; `fixed`, no (swapped straight away); `preferences` aren't affected.

## 3. Substitution flow

- **Flagged when:**
  - a model on a Creative day reports they can't make it (the hourly job and the report itself both check);
  - staff take a model off the roster while bookings use them.
- **Each flag:**
  - lists the affected bookings;
  - suggests replacements, models who are free first (eligible, not on the day, nothing in the central schedule at that time);
  - alerts the team.
- **Choosing a replacement:** staff pick one, and the replacement is added to the roster.
  - Fixed casts: the swap applies straight away, and the booking page shows the new model.
  - Models chosen by name: the customer is asked on their booking page and accepts or declines. They can reply until a set date and time. Accepting swaps the model on their booking. Declining leaves the booking for staff to move or refund with the existing tools, and the team is told.
  - Nothing is swapped without a person deciding. Every step is in the audit log.

## 4. Call sheet

`/admin/call-sheets/[dayId]`, printable. It shows:

- the day, address and access notes;
- the schedule (setup, sessions, breaks, pack-down);
- the crew with roles and times, plus phone numbers only where shared;
- the models;
- for each session:
  - the brand;
  - the package;
  - in person or remote;
  - the approved brief summary (objectives, shot list, must-haves);
  - for remote bookings, the garments and where they're stored.

No customer names, emails or phone numbers, and no models' addresses or contact details. Admins and crew assigned to the day can open it; anyone else gets a "not found" page.

## 5. Admin

- **Day page, new sections:**
  - Crew (assignments).
  - Expenses (lines by stage, receipts).
  - Model pay (worked out per model, confirmed, with the rate edit already there).
  - A finance panel showing estimated, committed and actual side by side, with expected and actual contribution.
  - Substitutions.
  - A "Call sheet" link.
- **Bookings panel:** a substitution notice on affected bookings.

## 6. Customer

The booking page shows a replacement question: "{model} can no longer take part. We'd like {replacement} instead." The customer can accept, or decline (then the team gets in touch to move or refund them). Team-cast swaps simply show the new model.

## 7. Tests

- **Unit:**
  - totals by stage and both contributions;
  - model pay for the spec's example (£282) and a direct engagement;
  - who needs approval.
- **End to end:**
  - assignments to committed costs, and cancelling them;
  - expenses with a receipt, and the totals;
  - model pay confirmed, making it actual;
  - call sheet access (assigned crew yes, other staff no) and what it leaves out;
  - an emergency report flagging bookings, with a named model needing the customer's yes and a team-cast booking just swapped;
  - a declined replacement;
  - alerts.
