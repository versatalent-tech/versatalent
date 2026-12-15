# VersaTalent Creative + Central Talent Availability — assessment and roadmap

Date: 9 December 2026. Repository: `versatalent-tech/versatalent` (`main` @ 0634411, clean).

Two specifications, treated as one project:

- **Spec A — VersaTalent Creative:** packages, production days, booking, payments, dashboards, finance, proofing, partnerships.
- **Spec B — Central talent availability:** a single schedule for every model across the whole platform. It is the scheduling foundation for Spec A and for existing gigs and events.

No code has been written yet. This document is the assessment and plan that both specs ask for before any structural change.

---

## 1. What exists today

| Area | Current state |
| --- | --- |
| Framework | Next.js 15 App Router, React 18, TypeScript, Tailwind 3 + shadcn/Radix, zod, react-hook-form, date-fns, recharts |
| Hosting | Netlify (`@netlify/plugin-nextjs` v5), built with bun |
| Database | Neon Postgres. Raw SQL through `@neondatabase/serverless`: the `sql` tagged template, `sql.transaction([...])` over HTTP, and a `Pool`. No ORM. Numbered migrations in `migrations/`, the latest being `047_founding_presale.sql` |
| Auth | Our own HMAC-signed cookies (`src/lib/auth/session.ts`) for admin, staff, team (`manager`, `road_manager`) and talent (`artist`, in `/portal`). There are login throttling, `auth_tokens` and `audit_log` tables |
| Permissions | `src/lib/auth/permissions.ts`: a map from role to permission, checked on the server in route handlers. A manager's data is scoped to the talents assigned to them |
| Payments | SumUp Hosted Checkout for memberships and tickets, and the SumUp Cloud API for the POS. SumUp webhooks are **not signed**, so a payment counts only after we read the checkout back from SumUp and check its status, merchant, amount, currency and reference. The tests use a mock SumUp |
| Holds | Ticket orders hold stock with `hold_until`. The capacity check and the hold happen in one atomic SQL statement (`renewHold`) |
| **Talent gigs** | `bookings` (026) has one row per talent: `talent_id`, `event_id`, `starts_at`/`ends_at` (timestamptz), `status` (hold, confirmed, completed, cancelled), `talent_response`, `location`, `call_time`, fee and commission snapshots |
| **Talent unavailability** | `talent_availability` (026) stores **dates only** (`starts_on`/`ends_on`), with `kind` set to unavailable or tentative. It has no times, buffers, recurrence or approval |
| **Events** | `events` has `start_time` and a nullable `end_time`, and records who takes part as `talent_ids TEXT[]`. That is a real assignment list, but it has no per-talent times and no foreign keys |
| Talent portal | Sign-in, profile changes waiting for approval, bookings with accept/decline, iCal feeds, notifications |
| Notifications | In-app bell (portal and team) and Web Push. **The site does not send email at all** |
| Files | Netlify Blobs for admin images, and a private store for documents |
| Tests | A Playwright end-to-end suite that runs against a throwaway Neon branch and the mock SumUp. No unit-test runner |
| Brand | Gold `#D4AF37` is set up in Tailwind. The master logo is `public/versatalent-new-logo.png`. The site font is Inter, not Bebas Neue or Montserrat |

## 2. How the two specs fit together (overlaps and conflicts resolved)

| Topic | Spec A says | Spec B says | Resolution |
| --- | --- | --- | --- |
| Model availability | Per Creative production, plus model blackout dates | One central calendar for the whole platform; Creative must not get its own | **One central schedule** (§3). Creative never stores availability of its own; it writes entries into the schedule and reads from it |
| Overlap prevention | "Prevent overlapping model assignments" | The same, platform-wide, with buffers and shared-day sessions | A Postgres exclusion constraint on work commitments, plus a check for buffers and personal blocks before anything is saved |
| Checkout holds | Configurable expiry | 15 minutes by default, released automatically, reconciled if payment is late | One hold mechanism (`creative_holds`). It writes `hold` entries to the schedule and has a sweeper that releases expired ones |
| Model profile data | Creative eligibility, measurements and rates | Profile status, suspension, buffers | One `talent_creative_profiles` row per talent (Creative fields), plus scheduling fields (buffers, suspended, approval policy) on a new `talent_schedule_settings` table |
| Model portal | Phase 4 "model portals" | Availability self-service now | Build on the **existing** `/portal`. Availability self-service comes in Phase 2 of the roadmap; Creative call sheets come later |
| Notifications | Email templates | Bell + push + email | Bell and push already exist. Add email (a new integration) and one template table for both specs |
| Waiting list | Availability requests | Interest in a model or date | One `creative_interest_requests` table with an optional model and date |

## 3. The central schedule (Spec B core)

### 3.1 Data model

New table `talent_schedule_entries`, the single source of truth:

| Column | Notes |
| --- | --- |
| `id`, `talent_id` (FK `talents`) | |
| `starts_at`, `ends_at` (timestamptz), `all_day` | All-day and multi-day entries are stored as Europe/London midnight-to-midnight instants |
| `prep_minutes`, `travel_before_minutes`, `travel_after_minutes` | Defaults come from global settings, then the talent's own settings |
| `blocked_range` | Generated `tstzrange(starts_at − prep − travel_before, ends_at + travel_after)` |
| `category` | `creative_production`, `creative_session`, `external_booking`, `event`, `fashion_show`, `rehearsal_fitting`, `holiday`, `personal`, `unavailable`, `admin_block`, `travel`, `hold` |
| `status` | `provisional`, `confirmed`, `hold`, `pending_approval`, `rejected`, `released`, `cancelled` |
| `source_type`, `source_id` | e.g. `booking` / `bookings.id`, `event` / `events.id`, `creative_assignment`, `creative_hold`, `manual`, `portal_request`, `external_calendar`. **Unique** on (`source_type`, `source_id`, `talent_id`), so updates never create duplicates |
| `parent_entry_id` | A Creative customer session points to the model's production-day entry (Spec B §7) |
| `recurrence_rule_id` | FK to `talent_schedule_rules` (weekly patterns, expanded on the server for the requested window) |
| `location`, `internal_note`, `private_reason` | Never returned by public APIs |
| `approval_status`, `created_by`, `approved_by`, timestamps | |
| `needs_review`, `review_reason` | Set when an event has no end time or no clear assignment |

Supporting tables: `talent_schedule_rules` (recurring patterns), `talent_schedule_settings` (buffers, suspension, whether a talent's changes need approval), `talent_schedule_conflicts` (affected entries, bookings, customers, financial impact, suggested replacements, resolution, audit trail) and `talent_schedule_history` (before and after of every change, alongside `audit_log`).

### 3.2 Integrity rules (enforced in Postgres, not only in code)

1. **No overlapping work.** An exclusion constraint (`btree_gist`) on `talent_id` with `blocked_range &&`, applied to work categories whose status is `confirmed`, `provisional` or `hold`, **excluding** entries that have a `parent_entry_id`. A production-day entry blocks external work. Customer sessions inside it are checked against each other by a second exclusion constraint scoped to the parent entry. This is how several customers can book the same model in separate sessions of one shared day (Spec B §7, tests 10–12).
2. **Personal blocks** (holiday, personal, unavailable) are *not* under the hard constraint, because a model must always be able to report emergency unavailability. Saving one that overlaps work creates a `talent_schedule_conflicts` row instead (Spec B §10–11, test 19).
3. **Unknown means unavailable to customers.** A talent with no `talent_creative_profiles` row, a suspended talent, or a talent not on the production's roster is never selectable.

### 3.3 Keeping existing data in sync (backward compatible)

- **`bookings`**: Postgres triggers on insert, update and delete upsert or release the matching schedule entry (`source_type = 'booking'`). Because it's a trigger, every existing code path, including the portal and the CRM, stays in sync without being edited. `hold` maps to provisional, `confirmed` to confirmed, and `cancelled` releases the entry.
- **`events`**: a trigger expands `talent_ids` into one entry per talent, using `start_time`–`end_time`. When `end_time` is null, it uses a configurable default duration and sets `needs_review`. Rescheduling updates the entries and runs conflict detection. A talent removed from the event has their entry released.
- **`talent_availability`**: a one-off backfill copies existing rows into the schedule as all-day entries, and a trigger keeps the two in step. The existing screens and API keep working unchanged and can be moved onto the new tables later.
- Before any constraint is switched on, a **pre-flight report** lists overlaps that already exist in today's bookings and events. They become conflict records for an admin to resolve, rather than the migration failing on live data.

### 3.4 Availability API

`src/lib/availability/` holds `isAvailable(talentIds, interval)`, `availableTalentsFor(productionSlot)`, `compatibleDates(talentIds, package)` and `detectConflicts(entry)`. All of it runs on the server and uses Europe/London for display.
Public responses contain only `{ talentId, status: 'available' | 'unavailable' }`, never a reason, location or another customer's booking (Spec B §14, test 21).

## 4. Creative on top of the schedule (Spec A)

Unchanged from the first assessment, except that every model reservation goes through §3.

- **Catalogue:** `creative_packages` and `creative_package_versions` (an immutable snapshot that each booking references), `creative_addons`, `creative_locations`, `creative_suppliers` and their rates.
- **Production days:** `creative_production_days`, `creative_time_slots`, and `creative_production_roster`, the models assigned to the day under a casting policy: fixed, guaranteed or admin-led. Each roster row owns one `creative_production` schedule entry, and each customer session is a child `creative_session` entry.
- **Bookings:** `creative_bookings`, with separate payment, production, editing and shipping statuses; `creative_booking_items` (snapshots in pence); `creative_booking_amendments`; `creative_holds` (15 minutes by default, configurable); `creative_payments` (unique reference, so a duplicate webhook does nothing); `creative_refunds`; `creative_credits`.
- **Finance:** a profitability library in pence that implements the spec's formulas exactly, so model commission is never counted twice. Default target margin 25%, warning at 20%.
- **Later phases:** briefs, garments, quotations, galleries, licences, partnerships.

**Late payment** (Spec B §8, test 16): when a verified payment arrives after its hold has expired, the system tries to put the hold back atomically. If that succeeds, the booking goes ahead. If the slot or model has gone, the booking is set to `payment_received_needs_resolution`, an admin conflict record is raised, and the customer is offered another slot or a refund. A conflicting assignment is never created.

## 5. Gaps and architectural concerns

1. **No customer accounts.** Recommendation: passwordless email sign-in creating a `customer` user. Booking and quotation links also carry a signed token, as ticket orders already do.
2. **No email.** Recommendation: Resend, with a verified sending domain. Until it's set up, emails are logged as `not_sent` rather than dropped silently.
3. **Large media.** Netlify Functions limit request and response bodies to about 6 MB, and Netlify Blobs has no signed public URLs. Recommendation: Cloudflare R2 with presigned upload and download URLs for proof galleries and finals (Phase 5). Small images can stay on Blobs.
4. **Transactions.** `sql.transaction` over HTTP can't read and then decide, so holds use single conditional statements, the existing `Pool` (`BEGIN … FOR UPDATE`), and the exclusion constraints as the final backstop. The concurrency tests (Spec A test 6, Spec B test 13) fire parallel requests at the real database.
5. **`events.talent_ids` is an untyped array.** Keep it for compatibility and mirror it into the schedule with a trigger. A proper `event_talents` join table can follow later without breaking anything.
6. **Existing overlaps** may already be in live data, so the pre-flight report in §3.3 runs before any constraint goes on.
7. **Fonts.** Bebas Neue and Montserrat are scoped to `/creative` and Creative documents, so existing pages don't change.
8. **VAT** status is unconfirmed. It is stored per package; the default is "not VAT-registered" and flagged in the admin until someone confirms it.
9. **Unit tests.** The finance and interval logic needs fast unit tests. Recommendation: Node's built-in `node:test`, or Vitest at the cost of one dev dependency.
10. **External calendars** (Spec B §13): the schema allows for `source_type = 'external_calendar'` busy blocks with no titles. The Google and Outlook sync itself is deferred to Phase 6.
11. **Migrations** are run on a Neon branch first, then on production (`snowy-tooth` / `production` / `neondb`), checking afterwards that the tables exist.

## 6. Consolidated roadmap

Each step is a separate PR behind a feature flag. Each passes its Playwright and unit tests on a Neon branch before it merges, and **nothing reaches the live site until that phase's acceptance tests pass**. All existing e2e specs (events, tickets, membership, portal, bookings) run on every PR as the regression gate (Spec A test 35, Spec B test 25).

**Phase 0 — Foundations (no visible change)**
- 0.1 Pre-flight overlap report against a copy of live data, read-only.
- 0.2 Unit-test runner. `src/lib/time/` (Europe/London, DST) and `src/lib/money/` (pence).
- 0.3 Settings and feature-flag tables. New permissions: `availability.view`, `availability.edit`, `creative.manage`, `creative.finance`, `creative.production`.

*Phase 0 as built (branch `feat/creative-phase-0`):*
- Pre-flight: no clashes in live data; 27 events need review flags, only 1 of them upcoming ([results](2026-12-09-availability-preflight-results.md)).
- Unit tests: `npm run test:unit` uses Node's built-in runner with TypeScript stripping, so nothing new is installed and `bun.lock` is unchanged. It needs Node 22 or later. CI runs it in `.github/workflows/unit.yml`. Unit-tested modules have no imports outside their folder and import with explicit `.ts` paths.
- `src/lib/time/` (Europe/London conversion, clock changes, half-open intervals, buffers), `src/lib/money/` (pence, basis points, deposits, allocation, VAT, margin).
- Migration `048_platform_settings_and_flags.sql`, `src/lib/platform/settings-catalog.ts`, `src/lib/db/repositories/platform-settings.ts`. All flags start off.
- Permissions: `availability.view` (admin, manager, road manager); `availability.manage`, `settings.manage` and `creative.*` (admin only, until the Finance and Production Staff roles are added in Phase 3).

**Phase 1 — Central availability (Spec B core)**
- 1.1 Migration: schedule tables, constraints, backfill, triggers on `bookings`, `events` and `talent_availability`. Conflict records for anything the pre-flight report found.
- 1.2 Availability library and conflict detection, with unit tests (Spec B tests 3–6, 17–18, 23–24).
- 1.3 Admin **Talent Availability**: day, week and month views, per-model calendar, roster matrix, conflicts list, bulk updates, buffers, suspension, history, export. A warning lists the affected bookings before any change is saved.

*Phase 1 as built:*
- Migration `049_talent_schedule.sql`:
  - Tables: schedule entries, rules, per-talent settings, conflicts and history.
  - Database protections: `btree_gist` exclusion constraints, a per-talent advisory lock, and a trigger that works out each entry's blocked time including buffers.
  - Sync triggers on `bookings`, `events` and `talent_availability`. Existing screens keep working unchanged.
  - Backfill: it runs again safely. Tested on a branch copy: 5 bookings, 44 event placements and 4 unavailable periods loaded, with 0 conflicts.
- Manager override is kept. A booking a manager saves anyway over a clash is mirrored, not refused, and it shows as a conflict to resolve. Only new work reserved through the schedule (`schedule_reserve`) is refused outright. Holidays and blocks are always saved, and they flag the work they overlap.
- `src/lib/availability/model.ts`: availability checks, rule expansion, day states and public redaction. Unit-tested; 62 unit tests pass in total.
- `scripts/sql/test-talent-schedule.sql`: 16 database behaviour checks, run by the e2e suite on its copy.
- API under `/api/admin/availability/*`:
  - Returns 404 `FEATURE_OFF` until `availability_central` is on.
  - Managers are scoped to their talents.
  - Private reasons are returned only to admins.
- Pages:
  - `/admin/availability`: roster (day, week and month), model calendar, conflicts, a review list, add with a clash check first, entry detail with history, buffers and suspension, recurring restrictions, CSV export.
  - `/admin/platform-settings` (admin only).
- E2E: `e2e/tests/availability.spec.ts` covers the feature switch, permissions, privacy, a three-way concurrent booking race, buffers, holiday-over-work conflicts, CSV formula safety, the page itself and the SQL checks.
- Known limits, to be handled in Phase 2:
  - Clashes with recurring restrictions are checked when work is reserved, not recorded as conflicts afterwards.
  - Conflict notifications are not built yet.
  - Holds have no cleanup job; they are released when the schedule is read and ignored once expired.

**Phase 2 — Portal self-service**
- Holidays and unavailability, recurring preferences, emergency reports, accepting or declining provisional entries, and per-talent "needs approval" settings. Conflicts are flagged and notified (Spec B §10, §12).

*Phase 2 as built:*
- Migration `050_talent_schedule_portal.sql`:
  - Per-talent `request_approval` setting: platform default, always, when it conflicts, or never.
  - Talent replies on entries, an emergency flag, and `notified_at` on conflicts.
  - `schedule_portal_time_off`: takes the talent's lock and decides approval in the same step.
  - `schedule_rule_affected_work`: the bookings in the next 12 months that a recurring restriction would cover.
  - `schedule_claim_unnotified_conflicts`: hands out each conflict for announcing exactly once.
- Portal `/portal/availability`, behind `availability_portal` (which also needs `availability_central`). With either switch off, the old "Days off" page is shown unchanged.
  - Talents can add time off, all day or timed. They see a check first, saying how many bookings it overlaps and whether it will need approval.
  - Talents can withdraw time off, reply yes or no to provisional work, report "I can't make it" on upcoming work, and add, stop or withdraw regular restrictions.
  - Talents see when they're busy, but never the team's titles, locations or notes for work. Their own notes are stored as private reasons, which only admins see.
- Approval follows the decision on 9 Dec 2026: time off waits for approval only when it overlaps work. An emergency report is always saved straight away. A regular restriction waits only if it covers bookings in the next 12 months.
- Notifications (bell and push), in `src/lib/notifications/schedule-*.ts`:
  - Requests, emergencies (marked urgent) and replies go to admins and the talent's managers and road managers.
  - Decisions and provisional work go to the talent. Provisional work is only announced while the portal part is switched on.
  - Each new conflict is announced once, straight after the change that caused it. A booking saved anyway counts too.
- The hourly job now releases expired holds and announces any conflict that wasn't announced yet. While Talent Availability is switched off, conflicts are marked as seen without being announced, so switching it on doesn't send a backlog.
- Admin:
  - Regular restrictions waiting for approval appear under To review, with the number of bookings they affect and Approve/Reject.
  - Talent replies and emergencies show on entries.
  - "Time off they add in the portal" is set in each talent's settings.
  - Notification links open the right tab.
- Tests:
  - `scripts/sql/test-talent-schedule-portal.sql` (9 database checks).
  - 9 portal end-to-end tests in `e2e/tests/availability.spec.ts`. They cover approval both ways, manager limits, withdrawal clearing the clash, privacy, emergencies, replies, restrictions, the per-talent setting and the switch.
  - Message unit tests.

**Phase 3 — Creative MVP (Spec A Phase 1, built on Phase 1)**
- 3.1 Catalogue: packages with versions, add-ons, locations, model Creative profiles, seeds.
- 3.2 Production calendar: days, slots, roster and casting policy, confirmation rules, per-day profitability.
- 3.3 Public pages: landing, packages, calendar, models, how it works, private production, interest requests. Real content only, with honest empty states.
- 3.4 Booking wizard, date-first **and** model-first, with live availability, greyed-out unavailable cards, and checks repeated at every critical step.
- 3.5 Holds, SumUp deposit and full payments, late-payment reconciliation, customer sign-in, email confirmations.
- 3.6 Customer dashboard. Admin confirm, postpone, cancel and refund, with notifications.

*Phase 3 plan (10 Dec 2026).* Four steps, each tested before the next begins. Everything stays behind its feature flag.

- **3a — Catalogue, production days and costing** (`creative_admin`)
  - Migration `051_creative_catalogue.sql`:
    - Packages with immutable versions, add-ons, locations, Creative model profiles.
    - Production days with time slots, a model roster and cost estimates.
    - Seed data: the six launch packages, the add-ons, the Leeds studio, and the photo and video supplier rates.
    - Seeded figures the spec marks as unconfirmed are flagged "to confirm".
  - Each roster model is reserved through `schedule_reserve` as a `creative_production` entry, so a model can never be double-booked.
  - `src/lib/creative/finance.ts`: a pure, unit-tested costing library implementing the spec's formulas (Spec A tests 22–25).
  - Admin `/admin/creative`: packages (create, edit, duplicate, archive, publish), add-ons, locations, model profiles, and production days with roster, slots, status and a profitability panel.
  - **As built (10 Dec 2026).** All of the above, plus:
    - Session planning around setup, changeovers, breaks and pack-down; correct across clock changes (`src/lib/creative/slots.ts`).
    - Moving a day moves its sessions and every model together, or nothing if a model isn't free.
    - Model pay terms are snapshotted when a model is added to a day.
    - Margin scenarios per package for 1..n bookings, and the booking count that reaches the target margin.
    - Confirming needs at least one model, and a recorded reason when the margin is below the warning level or nothing is paid yet. A day is never confirmed automatically.
    - Publishing needs an opened day, planned sessions and chosen packages.
    - Tests: unit tests for costing and slots; `scripts/sql/test-creative-catalogue.sql`; `e2e/tests/creative-admin.spec.ts` (13 tests, all passing).
    - Payment fee (2.5%) and contingency (0%) are platform settings marked unconfirmed.
- **3b — Public pages** (`creative_public`)
  - `/creative` and its pages: packages, calendar, models, how it works, private production.
  - Content (FAQs, testimonials, portfolio, hero) is edited in the admin. Sections with no real content are hidden rather than filled.
  - Brand fonts (Bebas Neue, Montserrat) apply to `/creative` only.
  - Private production enquiries and availability or waiting-list requests are stored for admins, and the team is told through the bell.
  - **As built (10 Dec 2026).** Migration `052_creative_public.sql`: editable page content, FAQs, testimonials and portfolio (publishing needs recorded consent, enforced in the database), `creative_enquiries` for private production and availability requests, and featured models.
    - Pages: `/creative`, `/packages`, `/calendar`, `/models`, `/how-it-works`, `/portfolio`, `/private-production`, `/availability`. Hidden (404) until `creative_public` is on; the site menu shows "Creative" only then. Booking pages come in 3c (built as `/creative/book` and `/creative/account`).
    - Public statuses come from real figures (`src/lib/creative/public-status.ts`): with booking off an open day shows "Awaiting confirmation"; "Limited availability" only when 2 or fewer sessions are left.
    - Enquiries: validated, a hidden bot field, 5 an hour per connection; admins get a bell notification. They never reserve anything. Admin inbox with date filters and overlapping availability requests; replies by hand (mailto).
    - Admin "Website" tab edits every content block. Public queries select only public fields: no rates, commission, notes or addresses.
    - Tests: `e2e/tests/creative.spec.ts` (3a and 3b in one file, run in order, 21 tests); unit tests for public statuses.
- **3c — Customer accounts, booking and payment** (`creative_booking`)
  - Users get a new `customer` role, with its own cookie, password sign-in and throttling.
  - Admin reset link: 24 hours, single use, stored as a hash. Using it signs out the customer's other sessions and is recorded in the audit log.
  - Booking wizard:
    - Date-first and model-first.
    - Each slot and model is held for 15 minutes using `schedule_reserve` with a `creative_session` inside the day.
    - Package and price snapshots are taken from the package version.
  - Payment, deposit or full, through SumUp Hosted Checkout:
    - A payment counts only once it has been read back from SumUp, with idempotent references.
    - The webhook reuses `confirmAnyCheckout`.
    - Late payment either re-holds the slot or marks the booking `needs_resolution`.
  - *3c as built (10 Dec 2026), plan in `docs/superpowers/plans/2026-12-10-creative-3c-booking.md`:*
    - Changed from the plan: customers have their own `creative_customers` table, not a role on `users`, because `users.email` is unique and members and talents already have rows there. The session role `customer` uses its own `creative_session` cookie and carries a session version, so disabling an account or resetting its password signs out every session.
    - Migration `053_creative_bookings.sql`: customers, reset tokens, bookings (`VTC-XXXXXX`), item snapshots, models, payments.
      - At most one held or reserved booking per session (partial unique index); a booked session can't be deleted, so a booked day can't be replanned.
      - `creative_booking_hold`: checks the day is still open, holds the session and each chosen model for 15 minutes (`schedule_reserve`, inside the model's roster entry). It can be renewed 4 times at most.
      - `creative_payment_received`: counts each SumUp payment once. Paid in time: reserved, and model entries become provisional (confirmed if the day is). Paid late: holds the session again if it is free, otherwise `needs_resolution` for the team. Payments never confirm the production day.
      - Draft booking terms seeded into the website content (editable in admin Website). **They need the owner's review before launch.**
    - Customer pages: `/creative/book` (wizard: package, method, date and session, models, collection details, extras, review, account, payment), `/creative/account`, `/creative/account/reset`, `/creative/bookings/VTC-…`. Prices are worked out on the server only; supplier costs never reach the public.
    - Sign-ups are limited to 5 per connection every 15 minutes, wrong passwords to 5 per email, bad reset links to 5 per connection. None of these count against team sign-ins.
    - Admin: Bookings (read-only, "needs you" first) and Customers (search, one-time password link, disable or enable) tabs. Admins are notified of each reservation or problem payment.
    - Not in 3c: paying the balance, refunds, postponing, cancelling and confirming days (3d); uploads (Phase 4).
    - Tests: 9 end-to-end tests in `e2e/tests/creative.spec.ts` (switch, accounts and throttling, deposit and full payment against the pretend SumUp, duplicate webhooks, privacy between customers, model holds, late payment, hold renewals, reset links, disabling); 9 pricing unit tests.
- **3d — Dashboards and production control**
  - Customer dashboard: bookings, statuses, amounts paid and due, pay the balance, printable confirmation, and a calendar file.
  - Admin:
    - Bookings: confirm a production (never automatic), postpone, cancel, and refunds recorded against SumUp.
    - Notifications on the bell and push for the team. Customers see status on screen; staff email them by hand with `mailto:` links.
    - "Minimum reached" alerts.
  - End-to-end tests for Spec A tests 1–21, 30–33 and 35.
  - *3d as built (10 Dec 2026), plan in `docs/superpowers/plans/2026-12-10-creative-3d-production-control.md`:*
    - Postponing follows option A, decided 10 Dec 2026. Postponing a day makes its paid bookings `postponed`, releases their models, keeps their money and drops unpaid holds. Staff then offer each customer another session with a reply-by date.
      - The reply-by date defaults to 7 days ahead at 18:00 and can be changed. It must fall before the new day's booking deadline and at least 2 days before the session.
      - While an offer is open, its session and models are held and nobody else can book that session.
      - When the customer accepts, the booking moves with everything paid. When they decline, it is cancelled with a refund due.
      - With no reply, the hourly job lapses the offer: the session is freed, the booking stays postponed with its money, and admins are told. Nothing is cancelled or refunded automatically, and no credit is forced.
      - If the offered day is itself postponed or cancelled, the offer is withdrawn.
    - Cancelling a day cancels every booking on it, frees the models and shows the money paid as refunds due. Staff can also cancel a single booking with a reason, which the customer sees.
    - Refunds are made in SumUp and recorded on the site with SumUp's reference. A booking can't be refunded more than was paid, and the same reference can't be used twice. Staff can also record money received another way, never more than the total.
    - Confirming a day turns its bookings' model time to confirmed. A day with live bookings can't be moved: postpone it instead.
    - Admins are told when a day reaches its minimum (once), when an open day passes its booking deadline short of the minimum (once), and when an offer is accepted, declined or lapses. Note that "Some costs are not confirmed" keeps a day short of its minimum until the supplier rates are confirmed.
    - Customer pages:
      - A progress bar.
      - Paying the balance online.
      - Offers, with accept and decline.
      - The postponed, cancelled and refund-due states.
      - A printable receipt from VersaTalent Management Ltd, saying it is not VAT registered.
      - A calendar file (`.ics`, in UTC).
      - The receipt and calendar file are for the booking's owner only.
    - Admin:
      - The Bookings panel has cancel, record refund, record payment, offer, change reply-by and withdraw.
      - New filters: refund due, waiting for a reply, balance to pay, and postponed. The list can also be filtered by day.
      - The day page shows its bookings and whether it has reached its minimum, and warns before you postpone or cancel a day that has bookings.
    - Migration `054_creative_production_control.sql`.
    - Not in 3d: customer credits (only if a customer asks; deferred), and emails (staff send them by hand).
    - Tests: 10 end-to-end tests in "Creative production control":
      - two customers booking the same session at once;
      - remote production, and models taken off a day;
      - minimums, and confirming a day;
      - a day short of its minimum at the deadline;
      - postpone, then offer, accept, decline, lapse, extend and withdraw;
      - refunds and their limits;
      - cancelling a day;
      - the balance and staff-recorded payments, plus privacy;
      - archived packages;
      - the night the clocks go back.

      Also 2 calendar-file unit tests. All 43 Creative end-to-end tests pass.

**Phase 4 — Production operations (Spec A Phase 2)**
- Briefs, garments, suppliers and expenses, quotations with versions, call sheets, balance payments, substitution workflow (Spec B §11).
- Plan and decisions: `docs/superpowers/plans/2026-12-10-creative-phase-4-production-operations.md`.
  - *4a as built (10 Dec 2026), plan in `docs/superpowers/plans/2026-12-10-creative-4a-briefs.md`:*
    - Migration `055_creative_briefs.sql`:
      - `creative_briefs` holds the working copy, its status, the staff comment, `unlocked_until` and the change request.
      - `creative_brief_versions` holds each submission, numbered and never edited, with its decision.
      - `creative_brief_files` records the reference files.
      - `creative_production_days.brief_deadline` is new.
      - `creative_brief_due()` returns the day's deadline, or 7 days before the day at the same UK clock time.
    - Briefs exist for reserved and postponed bookings. They start from the answers given at booking. Customers save drafts and send versions; staff approve or ask for changes, and a comment is required to ask for changes. A later change becomes a draft, and the approved version stays what the team works from.
    - The brief locks at its deadline. Customers can then send a change request; staff can reopen it until a chosen time, and lock it again.
    - Files:
      - up to 10 per booking, 5 MB each;
      - JPEG, PNG, WebP or PDF, judged by their content, so an HTML or SVG file renamed as an image is refused;
      - stored in the private document store;
      - downloaded only, never shown inline, and only by the booking's customer or Creative staff.
    - Customer pages:
      - a brief card on the booking;
      - `/creative/bookings/VTC-…/brief` (the form, files, history, and a change request once locked);
      - a progress bar that now includes "Creative brief approved".
    - Admin:
      - a brief section in the booking panel (content, what changed, files, approve or send back, reopen or lock);
      - "Brief to review" and "Brief not sent" filters;
      - "Creative briefs due" on the day form;
      - brief counts on the day page.
    - Team alerts: a brief sent (once per version); a change request; and, from the hourly job, a brief not sent within 3 days of its deadline (once per booking).
    - Tests:
      - 3 end-to-end tests in "Creative briefs": the version flow, deadline and reopening, and files and privacy;
      - 4 unit tests (`src/lib/creative/brief.test.ts`).
  - *4b as built (10 Dec 2026), plan in `docs/superpowers/plans/2026-12-10-creative-4b-garments.md`:*
    - Migration `056_creative_garments.sql`:
      - `creative_garments` holds the customer's items (name, SKU, size, colour, quantity, declared value each, handling notes) and what staff recorded (quantity received, condition, notes, storage location, used in production).
      - `creative_garment_shipments` holds, per booking: the inbound courier and tracking, when the items were sent, a copy of the accepted garment terms, the expected date, receipt and who recorded it, and the return (packaging, courier, tracking, sent, arrival confirmed).
      - `creative_garment_issues` is the documented process for damage, loss or missing items: kind, what happened, declared value, outcome, agreed amount, a reason when above the declared value, status open → agreed → closed, and staff notes.
      - `creative_garment_photos` holds product, condition and issue photos.
      - `creative_garments_due()` returns the day's "Garments due" date, or the configured number of days before the day (default 5) at the same UK clock time.
      - New site content `garment_terms`: the address, instructions, deadline days, return charge, cover per booking (draft £500) and the terms (a draft for the owner to review).
    - Remote bookings only. Customers can add, change and remove items, and add photos, until staff mark the parcel received. Marking it sent needs at least one item, a tracking number and accepting the terms. The page shows the declared total against the cover, and any amount above it that the customer must insure.
    - The status is worked out from the records: not registered, waiting to be sent, on the way, received, issue, being returned, returned. A shortfall or damaged item counts as an issue until an issue is recorded and closed for it.
    - An issue can't be agreed or closed without an outcome. Compensation needs an amount, and an amount above the declared value needs a reason.
    - Photos follow the brief-file rules, images only: the private store, judged by content, download only, and only for the booking's customer or Creative staff. Storage locations, issue notes and who recorded things are staff only.
    - Customer pages:
      - a "Your garments" card on remote bookings;
      - `/creative/bookings/VTC-…/garments` (where to send, items, photos, sent, condition on arrival, issues and outcomes, return tracking);
      - the progress bar adds "Garments received" and "Garments returned" for remote bookings.
    - Admin:
      - a Garments section in the booking panel (expected date, check-in table, condition photos, items used, issues, return, and `mailto` texts for how to send, received, issue found and returned);
      - "Garments not received", "Garments with us" and "Garment issues" filters;
      - garment counts on the day page;
      - a "Garments (remote productions)" block in the Website tab for the settings.
    - Team alerts: items sent (once per booking); and, from the hourly job, items not received by their deadline (once per booking).
    - The return charge is shown to customers. Asking for it as a payment comes with 4d's extra payment requests.
    - Tests:
      - 3 end-to-end tests in "Creative garments": the full flow with issues and the return; in-person bookings and the late alert; the settings;
      - 6 unit tests (`src/lib/creative/garments.test.ts`).
  - *4c as built (10 Dec 2026), plan in `docs/superpowers/plans/2026-12-10-creative-4c-running-the-day.md`:*
    - Migration `057_creative_running_the_day.sql`:
      - `creative_assignments`: crew for a day (a supplier, a team member or someone else), role, times, agreed fee, proposed / booked / cancelled, phone and whether they agreed to share it.
      - `creative_expenses`: cost lines by category and stage (estimated, committed, actual), with an optional private receipt. A booked crew member keeps one linked line.
      - Model pay columns on the roster: paid bookings, gross, commission, usage and net as confirmed, with who confirmed and when.
      - `creative_substitutions` and `creative_substitution_bookings`: a model who can't do a day, the bookings using them, and each booking's state (pending, asked, accepted, declined, swapped, sorted).
      - `creative_booking_swap_model()`: swaps a model on a booking in one locked step, releasing the old session and reserving the new one in the central schedule.
    - Costs: booking a crew member makes their fee a committed line; changing the fee follows it, and cancelling removes it, unless the line is already actual. Estimated lines are planning notes and aren't counted as committed.
    - Model pay: gross = hourly rate × paid hours, less commission (none for direct engagement), plus the usage payment per paid booking (or the agreed amount when negotiated). It's a committed cost as worked out, and an actual cost once staff confirm it. If the figures change after confirming, the new amount is shown beside it.
    - The finance panel shows estimated (the day's costing), committed and actual costs, with expected and actual contribution and margin.
    - Receipts: PDF or images up to 5 MB, judged by content, kept in the private store, download only, admin only.
    - Substitutions:
      - flagged when a model reports "I can't make it" in their portal (straight away, and again from the hourly job as a backstop), when staff take a model with bookings off the day, or when staff press "Can't make it" (e.g. after a phone call). The team is alerted once.
      - Replacement options list eligible models, free ones first.
      - Choosing one adds them to the day and takes the outgoing model off it. Team-cast ("fixed") bookings are swapped at once. Customers who chose the model by name are asked on their booking page until a reply-by time; nothing changes for them unless they accept. A decline alerts the team, who record how it was sorted (moved, refunded…). Bookings with preferences only aren't affected.
    - Call sheet at `/admin/call-sheets/[day]`, printable: date, studio, crew, models, running order, and each session's brief and garments. Admins and the day's crew (team members on it, not cancelled) only. Customers' names and contact details are never on it; crew phone numbers only where they agreed.
    - Admin: a "Running the day" area on the day page (substitutions, costs, crew, expenses, model pay) and a "Call sheet" link. Managers and road managers get access in 4e.
    - Tests:
      - 5 end-to-end tests in "Creative running the day": crew and expenses with receipts; model pay; the call sheet and who can open it; a model who can't make it with customers who chose them (one accepts, one declines); a fixed cast swapped straight in;
      - 4 unit tests (`src/lib/creative/running.test.ts`).
  - *4d as built (10 Dec 2026), plan in `docs/superpowers/plans/2026-12-10-creative-4d-quotations.md`:*
    - Migration `058_creative_quotations.sql`:
      - `creative_quotations` (reference VTQ-XXXXXX, the customer's email, the package it's based on, status, whether models are held) and `creative_quotation_versions` (production details, price lines, internal costs, discount, reservation payment, expiry, terms; sent, accepted and declined times).
      - `creative_payment_requests`: extra payments asked of a customer on a booking (reason, amount, optional due date; open, paid or cancelled). Payments of kind `extra` point at their request.
      - `creative_quote_accept()`: accepts a version in one locked step. The first acceptance creates a private, unpublished production day with one session, adds the models, and makes a booking held for payment. Later acceptances are amendments: they replace the quoted lines and totals, and are refused if the new total is below what's been paid.
      - `creative_payment_received()` handles extra payments: a request is counted once; a second payment for the same request is flagged for a refund.
    - Quotes are drafted and versioned. Saving after sending makes a new version, which the customer sees only once it's sent. Sending holds the models in the central schedule until the expiry (if the quote is set to hold them) and releases the previous version's holds; a model who isn't free stops the send and is named.
    - Only a customer signed in with the quote's email can see it. Internal costs and the margin are never shown to customers. The quote page is printable and states that VersaTalent Management Ltd is not VAT registered.
    - Accepting needs the terms ticked. If a model was booked elsewhere meanwhile, nothing is created and the team is told. Declines (with an optional reason) and acceptances alert the team. The hourly job marks quotes expired.
    - After acceptance, the date, times, studio, method and models are locked on the quote (they change on the day page); price changes go to the customer as an amendment. The private day stays unconfirmed until staff check the studio, crew and models.
    - Extra payment requests on a reserved, postponed or needs-resolution booking, with ready-made reasons ("Return postage for your garments", filled with the return charge, and "Additional edit"). Staff tell the customer with an email link; the customer pays by card from the booking page; the payment adds an item to the booking and shows on the receipt. Open requests can be cancelled.
    - Admin: a "Quotations" tab (list, and an editor with live totals and margin), "Create quotation" on private production enquiries, and extra payment requests in the booking panel. Customer: the quote page, "Payment requested" on the booking page, and quotes on the account page. Discounts now show on the receipt and the admin booking.
    - Tests:
      - 3 end-to-end tests in "Creative quotations": the full life of a quote (holds, versions, who can see it, acceptance, payment, amendment, locked fields, a total below what's paid); declined, expired, a model lost before acceptance and a send blocked by a busy model; extra payment requests (paid once, on the receipt, cancelled, staff only);
      - 4 unit tests (`src/lib/creative/quotes.test.ts`).
  - *4e as built (11 Dec 2026), plan in `docs/superpowers/plans/2026-12-10-creative-4e-team-access.md`:*
    - No migration. Permissions: a new `creative.setup` (admin only) for packages, add-ons, models, studios and suppliers, website content, day setup (create, edit, slots, duplicate, publish, open, close, postpone, cancel) and customer resets; `creative.finance` (admin only) now covers payments, refunds, cancelling and moving bookings, expenses, model pay and paid hours. Managers get `creative.view`, `creative.manage` and `creative.production`; road managers get `creative.production`.
    - Managers: days, bookings, briefs, garments, crew, substitutions, quotations, enquiries, customers (read only), every call sheet and money owed. They can confirm a day and mark it completed. The server strips costings, scenarios, break-even, day prices and margins, model rates, takings, refunds and a quote's internal costs and margin from what it sends them (`src/lib/creative/access.ts`). A manager's quote save keeps the admin's internal costs. A confirmation that needs a margin check answers "An admin needs to confirm this day" without figures.
    - Road managers: "My productions" (`/admin/productions`) lists the days they're crew on (from 14 days back), with the call sheet and the remote bookings' garments: receiving, condition, photos, use on the day, the return and reporting an issue, without customer contact details, item edits or issue outcomes. Everything else in Creative answers 403; taken off the crew, the day disappears.
    - Money owed (`/admin/creative/money-owed`): balances (due by the payment deadline, or 7 days before the session) and unpaid extra payment requests, each overdue, due within 7 days or later, with a prefilled reminder email link; admins also see refunds due. Nothing is sent automatically.
    - Screens: the Creative pages managers use moved to the team area; setup tabs show to admins only; the team home links managers to Creative and road managers to My productions while Creative is on. The customer's progress now ends Ready for production (confirmed, brief approved, paid in full and, for remote bookings, garments received), then Production completed; Content delivered stays for Phase 5.
    - Tests:
      - 4 end-to-end tests in "Creative team access" (managers without money; road managers limited to their crew days; money owed for each role; the progress bar), and earlier tests updated where managers are now allowed;
      - unit tests for the permissions and `src/lib/creative/money-owed.test.ts`.
  - *Phase 5 plan: `docs/superpowers/plans/2026-12-11-creative-phase-5-content-delivery.md` (5a proof galleries, 5b selections and paid extra edits, 5c final delivery, 5d licences and completion). Decisions (11 Dec 2026): a local storage stand-in until R2 is set up; admins and managers upload; 7 days to choose; extra photos at the cheapest mix of the photo add-ons.*
  - *5a as built (11 Dec 2026), plan in `docs/superpowers/plans/2026-12-11-creative-5a-proof-galleries.md`:*
    - Storage: `src/lib/services/s3-presign.ts` signs S3 v4 links with Node's crypto (no SDK; checked against AWS's published example) and `media-storage.ts` uses them for R2. Files go straight between the browser and the bucket; links last 15 minutes, uploads only accept the declared type and size, and the site signs nothing before checking who's asking. Development and tests use `e2e/mocks/s3.mjs`, which checks signatures with its own code.
    - Migration `059_creative_galleries.sql`: `creative_bookings.editing_status` (separate from payment and reservation), `creative_galleries` (one per booking: draft, open, closed; selection deadline) and `creative_proofs` (reference `VTC-XXXXXX-001`, image or video, stored keys, hidden, order, favourite, comment).
    - Staff (admins and managers): a Proofs section in the booking panel. Photos are scaled to 2,000 px and watermarked ("VERSATALENT · PROOF · reference", tiled) in the editor's browser, so originals never leave their computer; video previews (MP4, MOV, WebM, up to 500 MB) go as exported. The site checks each upload before it counts (size, type, real image dimensions, video signature) and deletes anything that doesn't match; uploads never finished are removed by the hourly job after a day. Staff reorder, hide and remove proofs, open the gallery once the day is completed (deadline 7 days by default) and close it, with a "proofs ready" email link.
    - Customer: a "Your proofs" card on the booking page and `/creative/bookings/[reference]/proofs` with a grid, a large view, favourites and a comment per proof (the team is alerted). Only that booking's customer and Creative staff see it; other customers, road managers and visitors are refused. The progress bar adds Editing in progress and Proof gallery available.
    - **Before go-live (owner):** in Cloudflare, create a private R2 bucket (no public access) with a CORS rule allowing `PUT` and `GET` from the site's address and the `Content-Type` header, and an R2 API token with read and write on that bucket only. Then set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` in Netlify. Without them, staff see "Media storage isn't set up yet" and nothing else changes.
    - Tests:
  - *5b as built (11 Dec 2026), plan in `docs/superpowers/plans/2026-12-11-creative-5b-selections.md`:*
    - Migration `060_creative_selections.sql`: proofs gain `selected` and `complimentary`; galleries record staff's allowance change, the sent selection, its extra payment request, paid extras kept through a reopen, and the reminder flags.
    - Allowance: the package's photographs plus photo add-ons bought with the booking, or what staff set instead; complimentary proofs don't count; paid extras are added on top. Videos aren't chosen.
    - Customers tick photographs on the proofs page with a running count and price. Going over is priced at the cheapest mix of the booking's eligible photo add-ons (`src/lib/creative/selection.ts`; 7 extra = £125, 9 extra = the 10-pack at £160 with one spare to choose). Sending creates an ordinary payment request, paid on the booking page; editing status becomes "selection submitted" and the team is alerted. With no eligible photo add-ons it's sent as "price to confirm" for staff. Customers can take a selection back while its payment is unpaid and before the deadline; after the deadline nothing changes.
    - Staff: a Selection box in Proofs (state, counts, payment, set or clear the included number, reopen, change the deadline, a payment email link, copy the chosen references for the editor) and a complimentary toggle on each photo. The hourly job alerts the team once 24 hours before an unsent deadline and once when it passes; a new deadline resets both.
    - Found in the browser check: private productions start with 0 included (the quote's lines don't give a number), so the Selection box warns staff to set it before opening; ticks show at once and late replies are ignored, so quick taps on a slow connection aren't lost.
  - *5c as built (11 Dec 2026), plan in `docs/superpowers/plans/2026-12-11-creative-5c-final-delivery.md`:*
    - Migration `061_creative_finals.sql`: `creative_finals` (full-resolution files, linked to their proof, approval, replacements, first download), delivery dates on `creative_galleries`, and `creative_revision_requests` (one open per booking).
    - Staff (admins and managers): a Final files section after Proofs. Files (JPEG, PNG, TIFF, WebP up to 200 MB; MP4, MOV, WebM up to 5 GB) go straight to storage and are checked by size, type and first bytes; a file named after its proof (`VTC-XXXXXX-003…`) is linked automatically, and chosen proofs without a final are listed. "Send for review" alerts the team (journey: Final quality review); "Approve and deliver" releases the files (Content delivered) and is refused until the production day is marked completed, the booking is paid in full and any extra edits are paid. A replacement stays hidden until approved, then the old file is deleted. Change requests are answered from the same section; there's a "Your content is ready" email link.
    - Customers: a "Your content" card on the booking page and `/creative/bookings/[reference]/content`, with a 15-minute link per file and "Download all": a ZIP made in the browser (`src/lib/creative/zip-writer.ts`, stored, streamed, ZIP64 checked with a 4.4 GB archive), saved straight to disk in Chrome and Edge, or built in memory up to 2 GB elsewhere. Only the booking's own customer gets anything; other customers get 404.
      - 2 end-to-end tests in "Creative proof galleries": uploads straight to storage and their checks (wrong type, size or dimensions, a file dressed as a JPEG, never uploaded, links that are changed or reused), managers allowed and road managers refused, ordering, hiding, removal and the hourly clean-up; the customer's view (not before the day is completed or the gallery opened, hidden proofs left out, signed links, favourites, comments and the team alert, other customers and visitors refused, closing);
      - unit tests: `src/lib/services/s3-presign.test.ts` and `src/lib/creative/gallery.test.ts`.
  - *5d as built (11 Dec 2026), plan in `docs/superpowers/plans/2026-12-11-creative-5d-licences-completion.md`:*
    - Migration `062_creative_licences.sql`: `creative_licences` (one per booking), `creative_licence_requests` (extended usage; one open or priced at a time), `keep_until`, `proofs_removed_at` and `finals_removed_at` on galleries, and `completed_at` on bookings.
    - Licence: made at the first delivery. Coverage is the package's licence text, or for a booking made from a quotation the accepted version's usage rights (found in the browser check; "As agreed in your quotation" if left blank). Staff are reminded to check a quoted booking's end date, since the period is in the quote's own words, it starts on the London delivery date and runs `creative.licence_months` (6). Licensor VersaTalent Management Ltd; standard exclusions. Customers see a Content licence card on the booking page and a printable page at `/creative/bookings/[reference]/licence` ("Print or save as PDF"). Staff (admins and managers) change the coverage and end date in a "Licence and completion" section; the date can't go before the start.
    - Extended usage: customers ask for paid advertising, a longer period, print, third-party use, exclusivity or AI alterations, with details; the team is alerted. Staff price it (an ordinary payment request, "Extended usage licence"), grant it free, or decline with a reason. A priced request joins the licence once paid (and its end date if later); the customer can withdraw while unpaid, which cancels the payment request; a payment request staff cancel withdraws it too.
    - Completion: a booking is marked completed once its content is delivered, it's paid in full, no extra payment is open and, for remote bookings, the garments' return is confirmed. Checked at delivery, when the return is confirmed, and hourly (payments arrive by webhook). Shown as "Booking completed" on the customer's journey and to staff.
    - Retention: proofs are removed `creative.proof_retention_days` (90) after delivery (the gallery closes); final files are kept until `keep_until`, delivery plus `creative.final_retention_months` (12), which staff can move. Customers are warned from 30 days before; after removal the content page says so and change requests stop. The licence stays.
    - Tests: 2 end-to-end tests in "Creative licences and completion"; unit tests in `src/lib/creative/licence.test.ts`.

**Phase 5 — Content delivery (Spec A Phase 3)**
- R2 storage, proof galleries, selection allowances, paid extra edits, secure downloads, licences.

**Phase 6 — Growth (Spec A Phase 4 + Spec B §13)**
- Partnerships, matching suggestions, advanced analytics, supplier portal, external calendar sync.
- *Scope and decisions (11 Dec 2026):* no supplier portal. Partnership periods are paid by staff-issued SumUp payment requests (no stored cards, nothing charged automatically). Outside calendars connect by each talent's private iCal link, read hourly into untitled busy blocks. Plan in `docs/superpowers/plans/2026-12-11-phase-6-growth.md`; four steps, 6a to 6d.
  - *6a as built (11 Dec 2026):*
    - Migration `063_creative_analytics.sql`: `acquisition_source` on customers and enquiries, from an optional "How did you hear about us?" question on sign-up and both enquiry forms (no tracking cookie), plus indexes for the date filters.
    - Reports page `/admin/creative/reports` with three groups. **Revenue and costs** (admins only): revenue by package, production method, production date and customer, split into actual (the session has happened) and forecast; additional services (add-ons and paid extras); average booking value and refund rate; model compensation (confirmed pay, otherwise what it works out at); supplier expenses by stage; contribution margin per production day (actual costs for completed days, committed costs otherwise), using the same figures as Running the day. **Bookings** (managers too, without money): checkout, enquiry and quotation conversion, reservations on confirmed days, cancellations, repeat customers, completions, and where customers came from. **Production** (managers too): occupancy per day, model utilisation, and delivery times against each package's target with late and overdue bookings listed.
    - Filters: production date range (London days, up to six years), customer, package, model, method and booking status. Every table downloads as CSV (pounds and percentages, a total line, text guarded against spreadsheet formulas). Managers get 403 for money reports from the API, not only on screen; road managers can't open reports.
    - Tests: unit tests in `src/lib/creative/analytics.test.ts`; 1 end-to-end test in "Creative reports" (every figure for a known set of bookings, refunds, an extra, a cancellation and a late delivery; filters; CSV; manager and road manager limits; the enquiry answer saved).
  - *6b as built (14 Dec 2026):*
    - Migration `064_creative_matching.sql`: `creative_enquiry_days` (a request linked to a day, and when staff marked the customer invited) and `matched_day_id` on enquiries. Suggestions themselves are never stored.
    - Matching (`src/lib/creative/matching.ts`): open availability requests (new, in review, invited) are grouped by dates between 7 and 180 days ahead that each would accept. A named date scores 3; a date inside their range 2, plus 1 on a weekday they chose; ready before their content deadline 1 (the package's delivery time, 14 days if none), otherwise left out; their package 1; each preferred model free on the schedule 1. Requests for a private production are left out. The day's hours come from the times they chose (mornings, afternoons, otherwise a full day); the methods from theirs (remote added when they said remote would work); the package is the one most asked for.
    - Suggestions tab in Enquiries: each date with the requests and why they fit, the free models (asked-for ones first, and asked-for ones who aren't free), any day already planned that date, and for admins an estimated contribution: one booking per request at the package price, with the same costing as days and the costs of the latest day that isn't cancelled.
    - "Create draft day" (admins): an unpublished draft with the reference day's studio, crew and costs, the suggested models on the roster (held provisionally in the schedule like any day's models) and the requests linked. No customer is reserved.
    - "Matching requests" box on each day: linked requests, and other requests that fit and may be contacted. Once the day is open and published, each has a prefilled email with the booking link that staff send from their own mailbox, then "Mark invitation sent" (the request becomes "Invited"). Permission: an open request is the customer asking about dates; a closed one only if they agreed to news about production dates; spam never. Others can be linked but not invited.
    - Publishing a day alerts admins once (bell and push) when waiting customers fit it, linking to the day's box.
    - Tests: unit tests in `src/lib/creative/matching.test.ts`; 1 end-to-end test in "Creative matching suggestions" (a suggestion with its reasons and the deadline and closed requests left out, a draft day, invitations, the alert on publishing once, consent, managers without money or draft days, road managers without access, and both screens).
  - *6c as built (14 Dec 2026):* brand partnerships, behind the `creative_partnerships` switch (off). Admins only: they involve money.
    - Migration `065_creative_partnerships.sql`: plans (edited as new versions), agreements (each keeps a snapshot of the plan as offered, so later edits never change it; one offered or active agreement per customer), periods (due date, amount, scheduled / requested / paid / waived), payment pages, credits (one row each: available, held, used, expired or void, so a balance can't go below zero) and a credit history (grant, hold, release, use, return, forfeit, expire, adjust, each with who and why). Bookings gain `credit_id` and `credit_value_pence`; days gain `public_booking_from`. The rule that a booking's total is above £0 now allows £0 when a credit pays for it.
    - Plans: monthly, quarterly, seasonal or a prepaid bundle (a single payment); price and credits per period, the packages a credit pays for, commitment, renewal and cancellation terms, the cancellation notice for a credit to come back, how long credits last, early-booking days and a discount on card bookings. Defaults in the form: £695 a quarter, 1 credit, 4 quarters, credits last 6 months, 7 days early, 14 days notice.
    - Agreements: staff create a draft for a customer and offer it, which fixes the terms and plans the committed payments. The customer reads the terms in their account and accepts (admins are alerted). "Add a period" renews; "End" stops further payments, and paid credits last until they expire.
    - Payments: nothing is charged automatically. Staff press "Request payment" on a period; the customer then sees "Pay" in their account and pays at SumUp Hosted Checkout. Each payment is read back from SumUp and counted once (the webhook and the return to the account page both check it), granting that period's credits. Staff get a reminder email to send themselves for a requested payment. The hourly job alerts admins a week before a payment is due and once it's overdue.
    - Credits: at checkout, a partner can use a credit for a package their plan covers. Add-ons are still paid by card; with none, the session is reserved at once. The soonest-expiring credit is held with the session, and follows the booking: used when reserved, freed if the hold runs out or it's cancelled first. A used credit comes back (with at least 30 days left to use it) when we cancel or postpone the day, or the customer cancels with the plan's notice; otherwise it's forfeited. Partners paying by card get the plan's discount on the package. Staff can add or remove credits with a reason (never more than there are). The day's costing counts a credit's value as income.
    - Early booking: a day can have an "Opens to everyone" time. Until then only partners (that many days earlier) see it in the booking form; the public calendar shows "Booking opens …" with a link for partners.
    - Screens: a Partnerships tab for admins (payments to request or chase, agreements, the agreement's payments, credits and history, plans); a Partnership card in the customer's account (accept, credits left and when they expire, payments to make, the terms); the credit option and partner price in the booking form.
    - Not yet: partnership income isn't in the reports; waiving a period is in the data model but has no button.
    - Tests: unit tests in `src/lib/creative/partnerships.test.ts`; 1 end-to-end test in "Creative brand partnerships" (the switch, admins only, plan rules, offer and acceptance, terms fixed when offered, a payment requested, paid and counted once, early booking refused to others, a credit booking reserved at once, no credit left, the partner price, a credit returned and one forfeited, adjustments, expiry and the overdue alert once, ending, and the audit trail).
  - *6d as built (14 Dec 2026):* talents' own calendars by private iCal link, behind the `availability_external_calendars` switch (off; it also needs `availability_central`, and the portal part needs `availability_portal`).
    - Migration `066_external_calendars.sql`: `talent_external_calendars` (one per talent: the link encrypted, its host, last read and last attempt, last error, failures in a row, busy times found, warnings), `external_calendar_apply` (adds or updates each busy time and releases ones that are gone, from yesterday on; earlier ones stay as history) and `external_calendar_remove`, plus the switch. Busy times go through `schedule_upsert_mirrored` / `schedule_release`, so they block bookings and clashes with work become conflicts like any time off; the hourly `announceNewConflicts` tells the team.
    - Reading (`src/lib/availability/ical.ts`, no new dependency): events with start and end or duration; all-day, UTC, time-zone (IANA, Windows and prefixed names) and floating times (as London time); repeats daily, weekly, monthly and yearly with interval, count, until, weekdays (with "last Friday" style), month days, months and positions, kept at the same local time across clock changes; skipped dates and changed or cancelled single occurrences. Cancelled and "free" events are left out. Only times come out: titles, places and notes are never read into the database. The next 365 days, up to 2,000 busy times.
    - Each busy time is stored as "Busy (own calendar)", category personal, confirmed, keyed by the calendar, the event and its original start, so a moved event updates in place.
    - Safety (`src/lib/availability/safe-fetch.ts`): https (or webcal) only, the standard port, no passwords in the link; every address the name resolves to must be public (private, local, link-local, cloud metadata and IPv4-in-IPv6 forms are refused) and the connection uses the checked address; redirects followed by hand, at most 3, each checked again; 10 seconds, 5 MB, text/calendar only. A talent gets 10 connection tries an hour. The tests' calendar host is allowed only through `EXTERNAL_CALENDAR_TEST_ORIGIN`, which is set only by the test run.
    - The link: AES-256-GCM with a key derived from `SESSION_SECRET` (or `EXTERNAL_CALENDAR_KEY` if set). It is never sent back to anyone; screens show only its host. If the session secret changes, talents paste their link again.
    - Hourly: `netlify/functions/external-calendars.mts` (scheduled) starts `external-calendars-background.mts` with a token derived from the session secret. Calendars not read in 50 minutes are read, four at a time. A failed read keeps the last busy times and shows the error.
    - Portal, Availability: "My other calendar": how to find the link (Google, Outlook, Apple), connect, last read and any error, the next busy times (kept out of "Coming up" so a daily repeat can't fill it), "Read now" (at most every 2 minutes), change link, disconnect (its busy times are removed).
    - Admin, Availability, a talent: busy times show as "Busy (own calendar)" from "Talent's own calendar"; a "Their own calendar" panel shows whether one is linked, its host, last read, busy times and errors, with "Read now" and (admins) "Disconnect". Only the talent can connect one.
    - Tests: unit tests in `src/lib/availability/ical.test.ts` and `safe-fetch.test.ts`; end-to-end tests in "Talents' own calendars" with a pretend calendar host (`e2e/mocks/calendar.mjs`): the switch; unsafe or non-calendar links refused (plain http, private addresses, redirects to them, too many redirects, web pages, wrong content, errors, too big, too slow) with nothing saved and the hourly limit on tries; connecting, times only and the link encrypted, a clash with work announced, privacy from other talents and managers, a change read again (a moved event updated in place, removed ones released, the clash cleared), a failed hourly read keeping busy times, the portal section, and disconnecting.

## 7. Decisions (answered 9 Dec 2026)

1. **Customer sign-in: email and password.** Passwords are hashed with bcrypt, as for team and portal logins, with rate-limited sign-in. With no automated email (decision 2), a forgotten password can't be reset by an emailed link; see the open question below.
2. **Email: no new provider.** Email stays as it is today: staff send it from their own mail app via `mailto:` links. There is no automated email. Customers get confirmations on screen, with a printable confirmation and a calendar file. The team is told through the in-app bell and web push. Any later move to automated email would be a separate decision.
3. **VAT: not registered.** Services are provided by **VersaTalent Management Ltd**, whose name goes on quotations, invoices, receipts and terms. Prices are shown without VAT. The `creative.vat_registered` setting is off and confirmed; switching it on later adds VAT to new quotes only.
4. **Media storage: Cloudflare R2 (confirmed).** Private bucket. Downloads use expiring signed links, so egress is free. The Cloudflare account and API keys are needed at the start of Phase 5.
5. **Holiday approval: only when it overlaps work.** `availability.holiday_approval = when_conflicting`.
6. **Events with no end time: 4 hours, flagged for review.** `availability.default_event_minutes = 240`.

**Password resets (decided):** an admin creates a one-time reset link from the customer's record and sends it by hand. The link expires after 24 hours and works once. Only a hash of the token is stored. Using the link signs out the customer's other sessions, and every reset is recorded in the audit log. Built in Phase 3 alongside customer accounts.
