# Creative 5b: selections and paid extra edits

Date: 11 Dec 2026. Second step of Phase 5 (`2026-12-11-creative-phase-5-content-delivery.md`). Follows 5a (commit dd2bfe5, 321 e2e tests passing on GitHub).

## Decisions that apply

- **Deadline:** customers have 7 days to choose. Staff can extend the deadline or reopen the selection.
- **Pricing:** extra photographs cost the cheapest mix of the extra-photo add-ons. For example, 7 extra photographs are £85 + £20 + £20 = £125.

## What exists already

- **Included photographs:** each package version records them, and each booking keeps its version (the snapshot `photos` on the package item).
- **Photo add-ons:** add-ons record the photographs they add (`extra_photos`). The launch set is 1 for £20, 5 for £85, 10 for £160, 15 for £225, 20 for £280 and 30 for £400. Add-ons bought with a booking are on the booking as items.
- **Payment requests (4d):** the customer pays from their booking page, and the payment adds an `extra` item and shows on the receipt.
- **Proof galleries (5a):** a gallery has an open status and a deadline, and each proof has a favourite and a comment.

## Allowance

- **Included** = the package version's photographs, plus the photographs from photo add-ons bought on the booking (add-on `extra_photos` × quantity).
  - Private productions keep the photographs of the package the quote was based on, and staff can change that.
- **Staff can:**
  - set the included number for a booking, which replaces the figure above and is recorded with who changed it;
  - mark proofs as complimentary, which don't count.
- **Paid extras:** photographs paid for through a selection's request are added on top once paid.
- Selection is for photographs only. Video previews are not chosen here: the package's edited videos are delivered as agreed.

## Choosing (customer)

- While the gallery is open, before the deadline, and while the selection hasn't been sent, the customer ticks photographs to edit.
  - The page keeps a running count against the allowance and prices any extra as they go.
- **Sending the selection:**
  - **Within the allowance:** the selection is sent, the editing status becomes `selection_submitted` and the team is told.
  - **Over the allowance, with photo add-ons available for the booking:**
    - The extra count is priced at the cheapest mix that covers it. If a mix that covers more is cheaper, the customer gets the spare photographs to choose and is told so.
    - Sending creates a payment request ("3 additional edited photographs") for that amount, shown on the booking page.
    - The extra editing is authorised only once it's paid.
  - **Over the allowance with no photo add-ons for the booking:** the selection is sent marked "Price to confirm", and staff send a price with a payment request or change the allowance.
- **Changing their mind:** while the extra payment is unpaid and before the deadline, the customer can change their selection. That cancels the unpaid request and lets them choose again.
- **After the deadline:** nothing can be changed. Staff can extend the deadline or reopen.

## Staff (admins and managers)

- **The Proofs section shows:**
  - included, selected, extra and the payment status (none, awaiting payment, paid, price to confirm);
  - each proof's Selected and Complimentary state;
  - a list of the selected references to copy for the editor.
- **Actions:**
  - change the included number;
  - mark a proof complimentary;
  - reopen the selection, which cancels any unpaid extra request and moves the status back to Proof gallery available;
  - extend the deadline.
- **Alerts and email:**
  - The team is alerted when a selection is sent, 24 hours before an unsent selection's deadline, and when the deadline passes unsent, once each, from the hourly job.
  - There's an email link: "Payment for your extra edits".

## Migration `060_creative_selections.sql`

- `creative_proofs`: `selected` and `complimentary`.
- `creative_galleries`:
  - `allowance_override`, `allowance_set_by` and `allowance_set_at`;
  - `selection_submitted_at`;
  - `extra_photos` and `extra_pence`, the photographs and price on the selection's request;
  - `request_id`, referencing `creative_payment_requests`;
  - `price_to_confirm`;
  - `reminded_at` and `lapsed_alerted_at`.

## Pricing (`src/lib/creative/selection.ts`, pure)

- `priceExtras(n, packs)`: the cheapest mix covering at least `n`, using any number of each pack, by dynamic programming. It returns the price, the photographs covered and the lines.
- An add-on's `max_quantity` limits purchases while booking, not this.
- **Packs:** add-ons that are active, priced, have photographs, are allowed for the booking's package and method, and need no approval.

## Tests

- **Unit tests:** pricing (7 → £125; 4 → £80; 9 → the 10-pack at £160, covering 10; none → null), the allowance, and when a selection can change.
- **End-to-end tests ("Creative selections"):**
  - Within the allowance (Spec A tests 23, 27 and 28):
    - sent, locked, team alerted;
    - over the allowance: priced correctly, the request on the booking page, not authorised until paid, paid by card with the mock SumUp, allowance raised;
    - changing their mind cancels the unpaid request;
    - complimentary proofs don't count;
    - the staff override;
    - reopen.
  - Deadlines:
    - after the deadline the customer can't change anything;
    - the hourly reminders fire once.
  - Access:
    - other customers and road managers are refused;
    - hidden proofs and videos can't be selected.
