# Creative 5c: final delivery

Date: 11 Dec 2026. The third step of Phase 5 (`2026-12-11-creative-phase-5-content-delivery.md`). It follows 5b (commit 00e1bf5, 323 e2e tests passed on GitHub).

## Scope

- **Uploading finals.** Staff (admins and managers) upload the finished files at full resolution with no watermark.
  - Each final can be linked to the proof it comes from. A file whose name contains a proof's reference (for example `VTC-2QV4RQ-003.tif`) is linked automatically.
- **Quality review before release.** Customers see nothing until an admin or manager approves.
  - "Send for review" alerts the team, and the journey shows Final quality review.
  - "Approve and deliver" releases every approved file, and the journey shows Content delivered.
- **Customer downloads.**
  - Each file downloads through a 15-minute link, signed only for the booking's customer.
  - "Download all" builds a ZIP in the browser from fresh links, so large files never pass through the site.
- **Revisions.**
  - A customer can ask for a revision with a comment, about one file or the whole set. They can have one open request at a time, and the team is alerted.
  - Staff reply. A replacement file is uploaded linked to the original, and the original stays visible until the replacement is approved. On approval the original is deleted.
- **Staff email.** Staff get a "Your content is ready" email link.

## Rules

- **Accepted files.**
  - Images: JPEG, PNG, TIFF or WebP, up to 200 MB.
  - Video: MP4, MOV or WebM, up to 5 GB, which is R2's limit for a single upload.
  - Up to 500 finals per booking.
  - The site checks each upload before it counts: its size, its declared type, and its first bytes. Anything that doesn't match is deleted.
- **Delivery waits for the production day to be marked completed** (found in the browser check).
- **Delivery waits for payment.** "Approve and deliver" is refused while:
  - the booking isn't paid in full;
  - the payment for extra edits is unpaid, or its price is still to be confirmed.

  This is a default I chose, because a delivered file can't be taken back. It's easy to change.
- **Who can do what.**
  - Uploading, removing, linking, sending for review, approving and answering revisions: admins and managers. Road managers can't.
  - The approver is recorded. Self-approval is allowed for now, because the team is small.
- **Cleanup.** Uploads not confirmed within a day are removed by the hourly job.

## Migration `061_creative_finals.sql`

- **`creative_finals`**:
  - `id`, `booking_id`, `number` (unique per booking), `filename`, `content_type`, `size_bytes`, `object_key`;
  - `status` (uploading or ready);
  - `proof_id` (references `creative_proofs`, set to null when the proof is deleted);
  - `replaces_id` (references `creative_finals`, set to null when that final is deleted);
  - `approved_at` and `approved_by`;
  - `uploaded_by`;
  - `first_downloaded_at`;
  - timestamps.
- **`creative_galleries`** gains:
  - `review_requested_at` and `review_requested_by`;
  - `delivered_at` and `delivered_by`.
- **`creative_revision_requests`**:
  - `id`, `booking_id`;
  - `final_id` (null when the request is about the whole set);
  - `comment` (up to 2,000 characters);
  - `status` (open or answered);
  - `answer`, `answered_by` and `answered_at`;
  - `created_at`.
  - A partial unique index allows one open request per booking.

## Code

- **`src/lib/creative/delivery.ts`** (pure functions):
  - the type and size rules and the upload schemas;
  - `sniffFinal` (from the first bytes);
  - `matchProofNumber` (finds a proof reference in a filename);
  - `deliveryBlocked` (the payment rules above).
- **`src/lib/creative/zip-writer.ts`**: a ZIP writer with no dependencies. It stores files without compressing them (photos and videos are already compressed), uses data descriptors so files can be streamed, and switches to ZIP64 above 4 GB.
- **Downloading all.**
  - Chrome and Edge stream the ZIP straight to disk.
  - Other browsers build it in memory up to 2 GB. Above that, the page asks the customer to download the files one by one.
- **`src/lib/db/repositories/creative-finals.ts`**:
  - staff: the delivery view, register, confirm, link, remove, send for review, approve, answer a revision;
  - customer: the delivery view, a download link, ask for a revision;
  - the hourly cleanup.
- **Routes.**
  - Staff, under `api/admin/creative/bookings/[id]/finals`:
    - `GET` the delivery view;
    - `POST` register an upload;
    - `PATCH` with `request_review` or `approve`;
    - `/[finalId]`: `PATCH` to change the linked proof, `DELETE`;
    - `/[finalId]/confirm`: `POST`;
    - `/revisions/[revisionId]`: `PATCH` with the answer.
  - Customer, under `api/creative/bookings/[reference]/content`:
    - `GET` the delivery view;
    - `/[finalId]/link`: `POST` for a download link;
    - `/revisions`: `POST` a request.
- **Screens.**
  - Staff: a Finals section after Proofs, with uploads, a checklist of chosen proofs against finals, review, approve, revisions and the email link.
  - Customer: a "Your content" card on the booking page, and `/creative/bookings/[reference]/content`.
  - The journey gains a "Final quality review" stage.

## Tests

- **Unit tests:**
  - the ZIP writer: parse the archive back and check its CRCs, including a ZIP64 case;
  - `sniffFinal`, `matchProofNumber` and `deliveryBlocked`.
- **End-to-end tests ("Creative final delivery", Spec A tests 29 and 30):**
  - Upload, confirm and link a final. A fake file is refused and deleted.
  - Customers see nothing until the set is approved.
  - Approval is refused while the booking isn't paid in full, then delivers once it is.
  - The download link works, and the downloaded bytes match the upload.
  - Another customer gets 404 on the view, the link and revision requests. A road manager is refused.
  - Revisions:
    - asked for once;
    - a second open request is refused;
    - staff answer it;
    - a replacement stays hidden until approved, and the original's files are deleted after approval.
  - The team alerts, and the journey's editing status.
