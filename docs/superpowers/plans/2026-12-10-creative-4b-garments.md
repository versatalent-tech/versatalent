# Creative step 4b: garment tracking for remote productions

Date: 10 Dec 2026. Follows 4a (commit 34bc976). Part of Phase 4. Everything stays behind `creative_booking` and `creative_admin`. Migration 056 goes on the scratch branch only.

## Decided

- **Liability:** VersaTalent covers up to a cap per booking, draft £500 and editable. Above the cap, the customer insures the items. The terms text is a draft for the owner to review.
- **Which bookings:** garment tracking is for remote bookings only. In-person customers bring their own items.
- **Uploads:** photos go to the private document store, as in 4a: JPEG, PNG or WebP only, 5 MB each, judged by their content, downloaded only by the booking's customer or Creative staff.
- **No automated email:** the customer sees every stage on their booking page, and staff get prefilled `mailto` texts for the shipping instructions, garments received, an issue found, and garments returned.
- **Return charge:** shown to the customer as configured. Asking for it as a payment comes with 4d's extra payment requests.

## 1. Settings (admin, Website tab: new "Garments" block)

- **Where items go:** the address to send them to (VersaTalent's business address; never a model's or a staff member's home) and the shipping instructions.
- **Deadline:** items are due this many days before the day (default 5), unless the day sets "Garments due".
- **Charges and cover:**
  - the return charge, default £0 (to be set);
  - the liability cap per booking, default £500;
  - the liability terms text, a draft for the owner to review.

## 2. Migration 056

- **`creative_garments`.**
  - *Registered by the customer:* name, SKU, size, colour, quantity, declared value (pence), handling notes, order.
  - *Recorded by staff:* quantity received, condition (good, marks, damaged), condition notes, storage location, used in production.
- **`creative_garment_shipments`**, one per booking:
  - the inbound courier and tracking;
  - when the customer sent the items;
  - the terms they accepted (a copy of the text, and when);
  - the expected delivery date;
  - when the items were received, and by whom;
  - for the return: packaging, courier, tracking, when it was sent back, and when its arrival was confirmed.
- **`creative_garment_issues`:** the documented process for damage, loss or missing items. Each issue records:
  - the booking, and the item if it's about one;
  - its kind: damaged, lost, missing or other;
  - what happened, and when it was found;
  - the declared value at the time;
  - the outcome: pending, repair, replace, compensate or no action;
  - the agreed amount;
  - its status: open, then agreed, then closed;
  - notes, and who recorded each step.
- **`creative_garment_photos`:** the customer's product photos and staff condition photos, linked to an item or an issue.

## 3. Rules

- **Status of a booking's garments**, worked out from the records rather than stored:
  - not registered;
  - awaiting shipment;
  - on the way;
  - received;
  - issue found (an open issue, a missing quantity, or a damaged item);
  - being returned;
  - returned.
- **Customer changes:** customers can add, change and remove items until staff mark the parcel received. After that, only staff can change items.
- **Marking the parcel sent:**
  - at least one item must be registered;
  - the customer gives the tracking number and accepts the garment terms;
  - if the declared total is above the cap, the page says plainly that the customer must insure the difference.
- **Receiving:** staff record what arrived for each item. A shortfall is shown as missing and can open an issue in one click.
- **Returns:** staff record the packaging, courier and tracking, then confirm when the items have arrived back.
- **Issues:** an issue can't be closed without an outcome. An agreed amount can't be more than the item's declared value unless staff give a reason.

## 4. Customer side

- **Booking page:** a "Your garments" card on remote bookings, showing the status, the deadline, and the next step.
- **`/creative/bookings/VTC-…/garments`:**
  - the shipping address and instructions, and the deadline;
  - the items, with photos, and the declared total against the cap;
  - "I've sent them", with the tracking number and the terms;
  - once received, what arrived and its condition;
  - any issue, with its outcome;
  - the return tracking.
- **Progress bar:** remote bookings also show "Garments received" and, once delivered, "Garments returned".

## 5. Admin side

- **Bookings panel:** a "Garments" section on remote bookings. From it, staff can:
  - set the expected delivery date;
  - receive the parcel, with each item's quantity, condition, notes and storage location, plus condition photos;
  - mark items used in production;
  - record the return, then confirm its arrival;
  - open, update and close issues.

  It also offers the `mailto` texts.
- **Bookings list filters:** "Garments due", "Garments received" and "Garment issues".
- **Day page:** a garment count, such as "Garments: 2 received, 1 on the way, 1 not sent".

## 6. Alerts (bell and push, to admins)

- When the customer marks the parcel sent: once per booking.
- From the hourly job, once per booking: garments not marked received by their deadline.

## 7. Tests

- End to end:
  - a customer registers, changes and sends items, accepting the terms, with a warning over the cap;
  - staff receive the parcel with a missing item, then record a condition photo, an issue (opened, agreed with an amount, closed) and the return, and the customer's page shows each stage;
  - customers can't change items once received;
  - in-person bookings have no garment tracking;
  - privacy (other customers, photo downloads);
  - the late-garments alert and its dedupe;
  - the settings save;
  - filters and day counts.
- Unit: the status rules and the cap and declared-total sums.
