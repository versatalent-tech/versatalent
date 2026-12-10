# Creative step 4a: creative briefs and references

Date: 10 Dec 2026. Follows step 3d (commit 087da06). Part of Phase 4 (`2026-12-10-creative-phase-4-production-operations.md`). Everything stays behind `creative_booking` and `creative_admin`. Migration 055 goes on the scratch branch only.

## Decided

- The brief deadline is 7 days before the production day unless the day sets its own. After it, the brief locks, and staff can unlock it until a time they choose.
- Uploads go to the existing private document store (Netlify Blobs; on a local machine, a git-ignored folder):
  - up to 10 files per booking, 5 MB each;
  - JPEG, PNG, WebP or PDF, checked by their content, not their name;
  - always downloaded, never shown inline.
- No automated email. The customer sees everything on their booking, and staff get the alerts on the bell, plus prefilled `mailto` texts.
- Team access stays admin-only until step 4e.

## 1. Migration 055

- **`creative_production_days.brief_deadline`.** When it is empty, the deadline is 7 days before the day.
- **`creative_briefs`**, one per booking:
  - the working content (jsonb);
  - a status: `draft`, `submitted`, `changes_requested` or `approved`;
  - the staff comment;
  - `unlocked_until`;
  - the customer's change request and when it was made;
  - timestamps.
- **`creative_brief_versions`.** Each submission is numbered 1, 2, 3 and so on, and keeps the content as sent plus the decision (approved or changes requested): who made it, when and why. Versions are never edited.
- **`creative_brief_files`.** Filename, type, size, storage key, an optional caption, who uploaded it and when.

## 2. Rules (in the repository, checked on the server)

- A brief exists once a booking is reserved or postponed. It isn't available on held, expired or cancelled bookings.
- It starts from the answers given at booking (objectives, usage, look and feel, audience, references, preferences).
- **Editing.**
  - The customer can save a draft any number of times while the brief is open.
  - The brief is open before the deadline, or while staff have unlocked it.
  - Changing an approved brief starts a new draft. The approved version stays the one the team works from until the new one is approved.
- **Submitting.** Submitting creates the next version. Staff then approve it or ask for changes with a comment, and the customer sees the comment.
- **After the deadline.** The customer can send a change request, a short message the team is alerted to, and staff can unlock the brief.
- **Files.** Files follow the same open and locked rule. Files are never shared between bookings, and other customers can't see them.

## 3. Customer side

- The booking page gets a "Creative brief" card:
  - its status;
  - the deadline;
  - the team's comment, if there is one;
  - a link to the brief.
- The progress bar becomes: Reservation submitted, Awaiting confirmation, Production confirmed, Creative brief approved, Production day, Content delivered. Stages are ticked as they're done, so a brief approved before the day is confirmed shows correctly.
- `/creative/bookings/VTC-…/brief` is the brief form. It holds:
  - objectives;
  - style and mood;
  - the shot list;
  - must-have shots;
  - products or outfits, in order;
  - usage (channels and period);
  - audience;
  - dos and don'ts;
  - notes;
  - links.

  It also has file uploads with captions, save and submit buttons, and the version history. Once the brief locks it becomes read-only, with a box for requesting a change.

## 4. Admin side

- **Bookings panel.** A "Creative brief" section shows:
  - the status and deadline;
  - the current content;
  - what changed since the approved version;
  - files to download;
  - the versions.

  From it, staff can approve, ask for changes with a comment, unlock until a date, and lock again.
- **Filters.** The bookings list gains "Brief to review" and "Brief missing".
- **Day form.** It gets a "Creative briefs due" date, with a hint showing the default.
- **Day page.** A brief count, such as "Briefs: 2 approved, 1 to review, 1 missing".

## 5. Alerts (bell and push, to admins)

- When a brief is submitted (once per version), and when a change is requested after the lock.
- From the hourly job, once per booking: briefs not yet submitted 3 days before the deadline.

## 6. Tests

- End to end:
  - a draft is filled from the booking;
  - saving, then submitting as version 1;
  - asking for changes, then version 2 is approved;
  - changing after approval keeps the approved version;
  - the deadline lock, the change request, then staff unlock and lock again;
  - files: the type is checked by content, there is a 5 MB and 10-file limit, and another customer gets a 404 for the download;
  - the alerts and their dedupe;
  - the progress bar;
  - a cancelled booking can't be edited.
- Unit: the deadline and open-or-locked rules, including the October clock change.
