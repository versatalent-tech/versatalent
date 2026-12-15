# Creative 5d: licences and completion

Date: 11 Dec 2026. The last step of Phase 5 (`2026-12-11-creative-phase-5-content-delivery.md`). It follows 5c (commit 2b8d79c).

## What exists already

- **Package licence text.** Each package version has a licence text, for example "Standard commercial digital usage: six months on your own website and organic social media", or "Individually negotiated" for VT Campaign. The booking's package item keeps a copy.
- **Terms.** Each booking keeps the terms it was booked under. They include the content usage paragraph: six months, website and organic social media, with everything else licensed separately.
- **Usage add-ons.** "Extended image usage" and "Paid advertising usage" are quote-priced add-ons.
- **Payment requests (4d)** collect extra payments from the booking page.
- **Garments (4b).** A remote booking's shipment records when the return was confirmed.
- **Delivery (5c)** records when files were first delivered.

## Licence

- **Created at the first delivery** (migration 062, `creative_licences`, one per booking):
  - what's covered: the package version's licence text. For a quote-based production with no package text, it reads "As agreed in your quotation";
  - the start date: the delivery date;
  - the end date: the start plus `creative.licence_months` (default 6);
  - what isn't covered: paid advertising, extended usage, third-party distribution, print, exclusivity and AI-generated alterations;
  - the licensee: the customer and their brand;
  - the licensor: VersaTalent Management Ltd.
- **Staff (admins and managers)** can change what's covered and the end date, for example for negotiated licences. Each change is recorded with who made it.
- **The customer:**
  - sees a Licence card on the booking page, with "Active until …", or "Ended …" once past;
  - can open a printable licence at `/creative/bookings/[reference]/licence`, laid out for print and "Save as PDF";
  - staff can open the same document.

## Extended usage

- **The customer asks from the Licence card.**
  - They tick what they need: paid advertising, a longer period, print, third-party distribution, exclusivity or AI alterations.
  - They add details: where, how long, and anything else.
  - They can have one open request at a time, and the team is alerted.
- **Staff answer with a price and what will be granted:**
  - a description, and optionally a new end date;
  - this creates a payment request ("Extended usage licence");
  - staff can also grant it at no charge, or decline it with a note.
- **Once paid** (or granted free), the extension appears on the licence, and its end date replaces the old one if it's later.
- **Before payment**, the customer can withdraw the request, which cancels the unpaid payment request.

## Completion

- **A booking is completed** when all of these are true:
  - the content is delivered;
  - the booking is paid in full;
  - no extra payment request is open;
  - for remote bookings, the garments' return is confirmed.
- **When it's checked.** It's stamped (`creative_bookings.completed_at`) when it happens:
  - after delivery;
  - after the garment return is confirmed;
  - by the hourly job, which also catches payments.

  Once stamped, it stays. A later revision doesn't undo it.
- **The journey** ends with Garments returned (remote) and Booking completed.

## Retention

- **Proofs** are removed `creative.proof_retention_days` after delivery (default 90). Their files and rows are deleted, the gallery is closed, and the time is recorded.
- **Finals** are kept until a "keep until" date: delivery plus `creative.final_retention_months` (default 12).
  - For 30 days before that date, the customer's content page and booking page show "Download your files before …".
  - On the date, the files are removed and the page says they've been removed.
  - Staff can move the date. Replacements and new deliveries don't move it.
  - The licence stays after the files go.
- **The hourly job** does the removals and reports counts.

## Migration `062_creative_licences.sql`

- **`creative_licences`**:
  - `booking_id` (primary key);
  - `coverage`, `exclusions`;
  - `starts_on`, `ends_on`;
  - `licensee`;
  - `updated_by`;
  - timestamps.
- **`creative_licence_requests`**:
  - `id`, `booking_id`;
  - `kinds` (text array), `details`;
  - `status` (open, quoted, granted, declined or withdrawn);
  - `price_pence`, `grant_text`, `grant_ends_on`;
  - `request_id` (references `creative_payment_requests`);
  - `staff_note`, `decided_by`;
  - timestamps.
  - A partial unique index allows one open or quoted request per booking.
- **`creative_galleries`** gains `keep_until`, `proofs_removed_at` and `finals_removed_at`.
- **`creative_bookings`** gains `completed_at`.

## Tests

- **Unit tests:**
  - the licence end date (months, and month ends);
  - the completion rule;
  - when the warning shows;
  - the request schemas.
- **End-to-end tests ("Creative licences and completion"):**
  - The licence is made at delivery with 6 months; the printable page shows it to the owner only; staff edit it.
  - Extended usage:
    - asked for, with a second request refused;
    - quoted as a payment request;
    - not on the licence until paid, then on it with the later end date;
    - withdrawing cancels the unpaid request;
    - granted free.
  - Completion is stamped once delivered and paid, waits for the garment return on remote bookings, and the journey shows it.
  - Retention:
    - proofs removed after 90 days;
    - the finals warning shows within 30 days;
    - finals are removed on the keep-until date, with the licence still there;
    - staff move the date.
  - Another customer gets 404; road managers are refused.
