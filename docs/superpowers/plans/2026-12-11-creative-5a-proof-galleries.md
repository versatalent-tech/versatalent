# Creative 5a: media storage and proof galleries

Date: 11 Dec 2026. First step of Phase 5 (`2026-12-11-creative-phase-5-content-delivery.md`). Follows 4e (commit 20e084e, 319 e2e tests passing on GitHub).

## Decisions that apply

- **Storage:** a local S3-compatible stand-in for development and tests. The owner adds the R2 bucket and API token before go-live.
- **Uploading:** admins and managers upload proofs and open galleries. Road managers don't.
- **Deadline:** the customer gets 7 days to choose once the gallery opens. Choosing itself comes in 5b.

## Storage (`src/lib/services/`)

- **`s3-presign.ts`:** pure S3 Signature v4 query signing using Node's `crypto`, with no SDK.
  - Unit-tested against AWS's published example.
  - Signs `host`, plus `content-type` and `content-length` for uploads. A presigned upload therefore only accepts the declared type and size.
- **`media-storage.ts`:**
  - **Configuration:**
    - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET`, with region `auto` and a path-style endpoint.
    - `MEDIA_S3_ENDPOINT` points at the stand-in, and only a `127.0.0.1` or `localhost` address is accepted, the same guard as `SUMUP_API_BASE`.
    - Missing settings give a clear "Media storage isn't set up yet" (503) on uploads. Nothing else breaks.
  - **Functions:**
    - `uploadUrl(key, type, size)`: valid for 15 minutes.
    - `viewUrl(key)` and `downloadUrl(key, filename)`: valid for 15 minutes.
    - `headObject(key)` and `readObjectStart(key, bytes)`: let the site check what arrived.
    - `deleteObjects(keys)`.
- **Stand-in:** `e2e/mocks/s3.mjs` on port 4013.
  - It keeps objects in memory and checks each signature and expiry with the same signing code, run with `--experimental-strip-types`.
  - It handles CORS preflight. Playwright and the scratch preview start it.
- **Live R2 setup** (for the owner, documented in the as-built note): a private bucket with a CORS rule allowing PUT and GET from the site's origin. No public access.

## Migration `059_creative_galleries.sql`

- **`creative_bookings.editing_status`:**
  - Values: `not_started`, `editing`, `proofs_ready`, `selection_submitted`, `final_review` and `delivered`; default `not_started`.
  - It is separate from the payment and reservation statuses. 5a uses the first three.
- **`creative_galleries`:** one per booking, keyed on `booking_id`.
  - `status`: `draft`, `open` or `closed`.
  - `opened_at`, `opened_by`, `selection_due_at`, `created_at` and `updated_at`.
- **`creative_proofs`:**
  - Identity and storage: `id`, `booking_id`, `number` (unique per booking, giving the reference `VTC-XXXXXX-001`), `kind` (`image` or `video`), `filename`, `content_type`, `size_bytes`, `width`, `height`, `object_key` and `thumb_key`.
  - State and order: `status` (`uploading` or `ready`), `hidden`, `position`.
  - Customer input: `favourite`, `comment` and `comment_at`.
  - Audit: `uploaded_by` and `created_at`.
- **Cleanup:** deleting a booking removes its gallery rows. Stored objects are deleted by the app.

## Rules

- **Uploading a proof:**
  1. Staff register the file and get an upload URL. The row is `uploading`.
  2. The browser PUTs the file to that URL.
  3. Staff confirm. The site then checks what arrived:
     - the object exists, with the declared size and type;
     - images are JPEG or WebP, at most 2,000 px on the long edge and 3 MB, checked by reading the file with `sharp`;
     - videos are MP4, MOV or WebM (checked by their first bytes), at most 500 MB.
  4. A file that fails these checks is deleted along with its row.
  - Rows left `uploading` for a day are removed by the hourly job.
- **Previews are made in the browser.** For images it creates the 2,000 px preview and a 600 px thumbnail, both with a tiled "VERSATALENT · PROOF · reference" watermark. The original never leaves the editor's computer in this step. Video previews are uploaded as exported.
- **Editing status:**
  - The first proof moves `not_started` to `editing`.
  - Opening the gallery needs at least one visible ready proof and the production day marked completed. It sets `selection_due_at` (7 days by default, and staff can change it) and moves the booking to `proofs_ready`.
  - Closing the gallery moves the booking back to `editing`.
- **Customers:**
  - Customers see only an open gallery on their own booking. Hidden and uploading proofs never appear.
  - Images get 15-minute view links. The page refreshes them before they expire.
  - Customers can mark favourites and leave one comment per proof (up to 1,000 characters) while the gallery is open. A comment alerts the Creative team, with one alert per proof per change.
- **Who can see a gallery:**
  - its customer;
  - staff with `creative.manage` (admins and managers).
  - Road managers and other customers get 403 or 404. Nothing is listable from storage.

## API

- **Staff** (`/api/admin/creative/bookings/[id]/gallery`, `creative.manage`):
  - `GET`: the gallery and every proof, with view links.
  - `PATCH { action: open | close, selection_due_at? }`.
  - `POST proofs { kind, filename, content_type, size, width?, height?, thumb? }`: returns the upload URLs.
  - `POST proofs/[proofId]/confirm`.
  - `PATCH proofs/[proofId] { hidden?, position? }`.
  - `DELETE proofs/[proofId]`.
- **Customer** (`/api/creative/bookings/[reference]/gallery`):
  - `GET`.
  - `PATCH proofs/[proofId] { favourite?, comment? }`.

## Screens

- **Admin booking panel, "Proofs" section:**
  - drag in or choose files, with progress for each file;
  - a grid with the reference, hide, remove and move earlier or later;
  - customers' favourites and comments;
  - open and close the gallery, with the deadline;
  - a "Your proofs are ready" email link.
- **Customer booking page:** a "Your proofs" card while the gallery is open, with the deadline. It links to `/creative/bookings/[reference]/proofs`:
  - a grid and a large view, with a heart button and a comment box on each proof;
  - videos play inline with downloads turned off;
  - a note that proofs are watermarked previews.
- **Progress bar:** "Editing in progress" and "Proof gallery available" come after Production completed.

## Tests

- **Unit tests:**
  - the SigV4 example vector;
  - upload signing that includes the type and size;
  - proof references;
  - the editing-status rules.
- **End-to-end tests ("Creative proof galleries"):**
  - Uploading:
    - staff upload an image proof and a video preview through the stand-in;
    - an oversized or wrong-type upload is refused and cleaned up;
    - a hidden proof isn't shown to the customer.
  - Opening the gallery:
    - it is refused before the day is completed;
    - once open, the customer sees proofs, their view links work and expire, and they can favourite and comment (which alerts the team);
    - after closing, the customer's view is gone.
  - Access:
    - another customer, a road manager and a signed-out visitor are refused (Spec A test 30);
    - a tampered or expired storage link is refused by the stand-in.
  - The progress bar stages.
- Full Creative, availability and notification suites, then a browser check on scratch (upload in the browser, watermark visible, customer view on a phone).
