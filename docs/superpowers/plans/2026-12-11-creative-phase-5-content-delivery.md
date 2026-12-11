# Creative Phase 5: content delivery

Date: 11 Dec 2026. Follows step 4e (commit 20e084e). Covers Spec A Phase 3 ("Content delivery") and section 14 ("Photography and video proofing"), with the journey stages after Production completed. Everything stays behind the Creative feature flags. Nothing goes live until this phase's acceptance tests pass and the owner approves. Migrations stay on the scratch Neon branch until the owner approves them for production.

## What Spec A asks for

- **Proofs:** after the production, admins or authorised production staff upload proof images and video previews.
  - Watermarked, at preview resolution only, each with a unique reference.
  - The customer marks favourites, comments, and selects images by an approval deadline.
- **Allowances:** the package's included edited photographs are selected free. For example, VT Collection includes ten.
  - Selecting more prices the extra photographs, and the customer pays before the extra editing is authorised.
  - Admins can override the allowance, give complimentary images or make a bespoke quote.
- **Delivery:** final photographs and videos as secure downloads, singly or the whole gallery.
  - Files are kept in private object storage, never the database.
  - Download links are time-limited.
  - Watermarks are not treated as protection against copying.
- **Journey:** Editing in progress, Proof gallery available, Final quality review, Content delivered, Garments returned (remote only), Booking completed.
- **Licences:** the standard licence is six months on the customer's own website and organic social media. Paid ads, extended usage, print, exclusivity and AI alterations need separately agreed permission and pricing.
- **Acceptance tests (Spec A):**
  - 23: extra photograph charges are calculated correctly.
  - 27: a customer selects more than their allowance.
  - 28: the extra editing payment is collected.
  - 29: final content is delivered securely.
  - 30: a customer tries to open another customer's gallery.

## What exists already

- **Packages:** versions record the included photographs and videos and the licence text. Bookings keep the version they were bought on, so the allowance is the one agreed.
- **Add-ons:** extra-photo add-ons give a number of photographs with a price (1 for £20, 5 for £85, 10 for £160, 15 for £225, 20 for £280, 30 for £400).
- **Extra payment requests (4d):** a reason and an amount, paid by card from the booking page, shown on the receipt.
- **Private small files (Netlify Blobs):** up to about 5 MB, served through routes that check who's asking. Netlify Functions can't carry large media (bodies are limited to about 6 MB).
- **Team access (4e):** admins, managers and road managers, with the server checking each request.
- **Server image processing:** `sharp` is already a dependency.

## Decisions (11 Dec 2026)

- **Storage:** build and test against a local S3-compatible stand-in; the owner adds the Cloudflare R2 bucket and API token before anything goes live.
- **Uploaders:** admins and managers upload proofs and finals and open galleries. Road managers don't.
- **Selection deadline:** 7 days after the gallery opens; staff can extend it or reopen the selection.
- **Extra photos:** priced at the cheapest combination of the extra-photo add-ons (7 extra = £85 + £20 + £20 = £125).

## Ground rules

- No automated email: staff use prefilled `mailto:` links ("Your proofs are ready", "Payment for extra edits", "Your content is ready"). Customers see everything on their booking page.
- **Large files never pass through the site.** The browser uploads straight to R2 with a short-lived presigned URL, and downloads use presigned URLs that expire after 15 minutes. The site checks who's asking before it signs anything.
- **Proof previews are made in the uploader's browser.** It scales the image down to a long edge of 2,000 pixels and draws the watermark before upload, so the full-resolution original never reaches the customer's side. Video previews are uploaded as the editor exports them, at preview quality, and are labelled "Preview".
- Editing, proofing and delivery have their own status field on the booking, separate from payment and production.

## Steps

Each step gets its own plan, migration, tests and push, like 4a–4e.

### 5a. Media storage and proof galleries

- **R2 storage layer.**
  - Presigned PUT and GET URLs, signed with the S3 v4 scheme.
  - Uploads are registered, then confirmed once the file is there (size and type checked with a HEAD request).
  - Objects are deleted when their record goes.
  - Dev and e2e use a local S3-compatible stand-in, like the mock SumUp.
- **Galleries.**
  - One gallery per booking.
  - Staff upload proofs: watermarked images, plus video previews up to 500 MB.
  - Each proof gets a reference (`VTC-XXXXXX-001`).
  - Staff can reorder, hide or remove proofs, then open the gallery to the customer with a selection deadline.
- **Customer side.**
  - The gallery is on the booking page: a grid, a large view, favourites and a comment per proof.
  - Only that booking's customer and Creative staff can see it.
- **Statuses.**
  - `editing_status`: not started, editing, proofs ready, selection submitted, final review, delivered.
  - The journey shows Editing in progress, then Proof gallery available.
  - The team is alerted when a customer comments.

### 5b. Selections and paid extra edits

- The customer selects proofs up to the allowance free, and the page keeps a running count.
- **Going over:**
  - The extra count is priced from the extra-photo add-ons, at the cheapest combination. With none, the price is per photograph.
  - Submitting creates an extra payment request.
  - The extra editing is "authorised" only once it's paid.
- **Staff can:**
  - change the allowance;
  - mark proofs complimentary;
  - reopen a selection;
  - quote instead (bespoke).
- After the deadline, the selection is locked (staff can reopen). The team is told on submission and when the deadline is near.

### 5c. Final delivery

- **Upload:** staff upload the final edited files: full resolution, no watermark, linked to the selected proofs.
- **Final quality review:** an admin or manager approves the set before the customer sees it.
- **Customer downloads:**
  - each file through a 15-minute link;
  - "Download all" as a ZIP, built in the browser from those links so no large file passes through the site.
- **Revisions:** the customer can ask for one with a comment; staff answer and replace files.
- The journey shows Final quality review, then Content delivered.

### 5d. Licences and completion

- **The licence** comes from the package version, on the booking: what's covered, the start (delivery date), the end (six months by default), and the terms text.
  - The customer sees it on the booking page and in a printable licence document.
  - Extended usage (ads, print, exclusivity, longer periods) is asked for from the booking and quoted with an extra payment request; once paid, it's added to the licence.
- **Journey:** Garments returned (remote) and Booking completed, set when everything is delivered, paid and returned.
- **Retention:** proofs are deleted a set time after delivery (default 90 days). Finals are kept for 12 months, then the customer is warned on their page before they're removed.

## Not in Phase 5

- Automated email or SMS.
- Server-side video transcoding.
- Watermarking video.
- Partnerships, analytics and supplier portals: Phase 6.

## Needed from the owner

- A Cloudflare account with an R2 bucket and an API token, before any step goes live. Until then everything runs against the local stand-in and the scratch database.
