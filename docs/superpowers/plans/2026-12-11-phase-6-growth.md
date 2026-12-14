# Phase 6: Growth (plan, 11 Dec 2026)

This covers Spec A "Phase 4 — Growth and optimisation" (§18 matching, §19 partnerships, §24 analytics) and Spec B §13 (external calendars). **The supplier portal is out of scope**, as decided on 11 Dec 2026.

The ground rules are the same as before:
- Four steps, each tested before the next starts.
- Everything goes behind a feature switch that is off by default.
- Nothing goes on the live site until you approve it.
- Migrations go on the scratch branch only; migrations 048–062 still wait for your OK.

## Decisions

**Answered by you (11 Dec 2026)**
- **Partnership payments:** staff create a SumUp payment request for each period. The brand pays it from their account page, and the credits are added once it's paid. No cards are stored and nothing is charged automatically.
- **Outside calendars:** each talent pastes their calendar's private iCal link (Google, Outlook or Apple) into the portal. The site reads it every hour and turns it into "busy" blocks with no titles. There's no Google or Microsoft sign-in.

**Defaults I've chosen (all can be changed in settings or per record)**
- **Who sees the reports:**
  - Money reports (revenue, margins, model pay, refunds, supplier costs) are for admins only, as decided in Phase 4.
  - Managers see the operational reports: occupancy, conversion, delivery times and model use, counted in sessions.
- **Where customers come from:**
  - Accounts, availability requests and private-production enquiries get an optional question: "How did you hear about us?" (Instagram, TikTok, Google, word of mouth, a model, an event, other).
  - There's no tracking cookie, so the site doesn't need cookie consent.
- **Matching:** the site only suggests. A suggestion becomes a draft production day, never published by itself. Customers are invited with prefilled email links, because there's no automated email.
- **Seasonal Brand Partnership:**
  - £695 a quarter for 1 VT Collection production credit a quarter (4 a year), on a 4-quarter commitment.
  - Unused credits last 6 months.
  - Partners can book a new day 7 days before it opens to the public.
  - Partnerships stay switched off until you launch them (Spec A §19).
- **Calendar sync:**
  - Events marked "free" in the talent's own calendar are ignored.
  - All-day events block the whole day.
  - It looks 6 months ahead.
  - A clash with work raises a conflict, like time off does. Nothing is cancelled.

## 6a. Reports and analytics

Migration `063_creative_analytics.sql`:
- adds `acquisition_source` to `creative_customers` and `creative_enquiries`;
- adds the indexes the reports need.

The library goes in `src/lib/creative/analytics.ts`, with unit tests. It holds the pure calculations: rates, averages, occupancy, delivery times, and the split between actual and forecast figures.

The repository goes in `creative-analytics.ts` and builds one report per query. Every report can be filtered by date range, customer, package, model, production method and booking status.

**Revenue (admin only)**
- Revenue by package, by production method, by production date and by customer.
- Revenue from add-ons and extra payment requests.
- The average booking value.
- Refund rate.
- Days that have already happened count as **actual**. Upcoming reserved bookings count as **forecast**, shown separately.

**Bookings (managers too)**
- Booking conversion: enquiries to bookings, and holds to paid bookings.
- Reservation to confirmation: reserved bookings whose day was confirmed.
- Cancellation rate.
- Repeat booking rate.
- Where customers came from.

**Production (managers too, without money)**
- Occupancy: sessions booked against sessions offered, per day.
- Model use: sessions and days per model.
- Delivery times: days from the production day to delivery, against the target, with late deliveries listed.

**Money out (admin only)**
- Model pay.
- Supplier expenses.
- Contribution margin per production day.

**Screens and access**
- A Reports page at `/admin/creative/reports`, with a tab per group, plain tables and simple bar charts, and a CSV download for every table.
- The CSV exports are protected against spreadsheet formula injection, as the availability export is.
- The server enforces access: managers asking for a money report get 403.
- Switch: the existing `creative_admin`, with no new switch.

**Tests**
- Unit tests for the calculations.
- One e2e test that seeds known bookings, payments, refunds, costs and deliveries, then checks every figure, the filters, the CSV output and that managers are refused the money reports.

## 6b. Matching suggestions (Spec A §18)

Migration `064_creative_matching.sql`:
- adds `creative_enquiry_days` (enquiry ↔ production day, plus when the customer was invited);
- adds `matched_day_id` on enquiries.

The library, `src/lib/creative/matching.ts`, with unit tests, groups open availability requests by a shared date and weighs:
- preferred dates and ranges;
- weekdays and times;
- the production method (remote counts when the customer said remote is acceptable);
- the package;
- the preferred models, and whether they're free on the schedule;
- the content deadline.

Each suggestion shows:
- the date;
- the requests that fit and why;
- models who are free;
- a suitable package;
- an estimated contribution margin, using the same costing as production days (admins only).

Suggestions are worked out when the page is read, never stored, and are only recommendations.

**Staff actions**
- "Create draft day" from a suggestion builds an unpublished production day with the free models on its roster and the requests linked. Nothing is reserved.
- "Invite": once the day is published, staff get one prefilled email per linked customer with the booking link. Marking it sent sets the request to "invited".
- When a day is published, the team is alerted about open requests that fit it. Each alert links to the request's email link, and only customers who gave permission to be contacted are listed (Spec A §18).

**Where it goes and tests**
- Screens: a Suggestions tab in Enquiries, and a "Matching requests" box on a day.
- Switch: the existing `creative_admin`.
- Tests: unit tests for the scoring, and an e2e test covering a suggestion, a draft day, invitations, the alert on publishing, consent and permissions.

## 6c. Brand partnerships (Spec A §19)

Migration `065_creative_partnerships.sql`.

**Tables**
- `creative_partnership_plans`: offers staff edit, with versions.
  - Name, price and frequency (monthly, quarterly, a seasonal campaign, or a one-off prepaid bundle).
  - Credits per period, the eligible packages and the included deliverables.
  - The commitment length, renewal and cancellation terms, credit expiry in months, and how many days of early booking partners get.
  - A repeat-booking discount.
- `creative_partnerships`: a customer's agreement.
  - A snapshot of the plan, the start date, status (draft → offered → active → ended/cancelled) and when the terms were accepted.
- `creative_partnership_periods`: one row per period.
  - The due date, the amount, the SumUp checkout and when it was paid.
- `creative_partnership_credits`: a ledger.
  - Entries: grant, use, return, expire and adjustment, each with an expiry date.
  - The balance can never go below zero.
- A partnership payment's SumUp checkout is confirmed in `confirmAnyCheckout`, just like booking payments. It's safe to repeat.

**Customers**
- A "Partnership" card in their account: plan, credits left and when they expire, payments due (with Pay), and the terms.
- They accept an offered partnership online, like a quote.
- At checkout, a credit can pay for an eligible package (add-ons are still paid by card). Cancelling or postponing returns the credit under the plan's cancellation terms.
- Partners can book days during the early-booking window before a day opens to everyone.

**Staff**
- A Partnerships page: plans, agreements, and periods due or overdue.
- They create the next payment request, adjust credits with a reason, end an agreement, and copy a reminder email link.
- The hourly job:
  - expires old credits;
  - alerts staff 7 days before a period is due, and again once it's overdue;
  - never charges anything.

**Switch and tests**
- Switch: a new `creative_partnerships` switch, off.
- Tests: unit tests for periods, expiry and the credit ledger, and e2e tests for an offer, paying a period, booking with a credit, returning it on cancellation, expiry, early booking, the switch and permissions.

## 6d. Outside calendars (Spec B §13)

Migration `066_external_calendars.sql`:
- `talent_external_calendars` holds the talent's calendar link, encrypted (a private link works like a password). It also records the last time it was read, the last error and the number of busy blocks.
- Busy blocks are written as `talent_schedule_entries` with source type `external_calendar`, titled "Busy (own calendar)".

**Reading calendars**
- The parser, `src/lib/availability/ical.ts`, is written in-house with no new dependencies, and has unit tests. It handles:
  - VEVENT with DTSTART and DTEND or DURATION;
  - all-day and floating times, and time zones read from their TZID;
  - recurring events with RRULE (DAILY, WEEKLY, MONTHLY and YEARLY; INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY), EXDATE, and RECURRENCE-ID changes;
  - cancelled events, and events marked free (TRANSP:TRANSPARENT);
  - folded lines.
- Fetching is locked down because the address comes from a user:
  - https only, and the private-network blocks also apply after each redirect;
  - 3 redirects at most, a 10-second timeout, 5 MB at most, and text/calendar content only.
- Every hour, each calendar is read and its busy blocks are replaced. Blocks that vanished are released and new ones are added. A clash with work raises a conflict and alerts the team, as time off does.

**Screens**
- Portal: a "My other calendar" section. Talent paste the link, see when it was last read and any error, and can remove it. The link is never shown back in full.
- Admin: the talent's calendar shows these blocks as "Busy (own calendar)". Admins see whether a link is connected and its status, never the link itself.

**Switch and tests**
- Switch: a new `availability_external_calendars` switch, off. It also needs `availability_central`.
- Tests:
  - unit tests for the parser and recurrence, including clock changes;
  - an e2e test with a mock calendar server covering connecting, importing, a change, a removed event, a conflict, the network safety checks and privacy.

## Order and finishing

The steps go 6a → 6b → 6c → 6d. Each one gets:
- unit tests, its own e2e tests and the full suite;
- a browser check on the scratch database (restored afterwards);
- an "as built" note in the assessment doc;
- your OK before committing.
