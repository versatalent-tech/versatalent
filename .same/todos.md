# VersaTalent Todos

_Last updated 22 Dec 2026. Full review with ratings: `docs/reviews/2026-12-17-website-review.html` (update it in every feature PR: its change log, scores, lists and figures). Loyalty: `docs/LOYALTY_AUDIT_AND_LAUNCH_PLAN.md`. CRM, documents, artist cards, prospecting and KPIs: `docs/CRM_PORTAL_PLAN.md`. Ticket sales: Admin → Tickets. Creative and availability: `docs/superpowers/specs/`, architecture `docs/SYSTEM_ARCHITECTURE.md`. All migrations up to 070 are on production; 071 is not yet. Tests: `npm run test:e2e` (364 tests) and `npm run test:unit` (226), both run on GitHub for every PR._

## 0. Start earning (top priorities from the 17 Dec review)
Everything below is built and live but has nothing on sale, so the site currently earns from talent bookings only.
- [ ] Creative: publish the packages (all 6 are drafts; the public Packages page says "being finalised") and create the first production days. A full VT Collection day (4 bookings) costs about £1,090 and brings in £2,780; two Collection bookings cover a day. Until then, consider switching off `creative_public` so visitors don't find an empty shop
- [x] Migration 067 (Creative model pay in Payouts) run on the live database (18 Dec 2026)
- [x] Migration 068 (Creative customers in the CRM) run on the live database (20 Dec 2026)
- [x] Migration 069 (one shared portfolio) run on the live database (21 Dec 2026)
- [ ] Migration 071 (who can buy each ticket): run on the live database BEFORE its PR is merged
- [x] Migration 070 (Creative waiting list) run on the live database (21 Dec 2026)
- [x] Cloudflare R2 bucket and access key in Netlify for Creative proofs and final files (21 Dec 2026)
- [x] Garment cover confirmed at £350 per booking and set on the live site (21 Dec 2026)
- [x] Creative booking and garment terms confirmed (21 Dec 2026)
- [ ] Creative go-live blocker: the business address customers send garments to (Admin → Creative → Website → Garments, "Send items to"; still "address to be confirmed")
- [ ] Contingency is set to 13% on the live site (16 Dec): confirm it's intended, as it's added to every Creative day's costs and lowers the margin shown
- [ ] Publish the 14 Mar 2027 event ("VersaTalent VIP – Beyond the Ordinary" is unpublished) and check its ticket limits: 30 tickets in all (5 + 10 + 15), at most £762.50 of sales
- [ ] Founding Membership: decide the terms (section 1) and put it on sale (`founding_on_sale` is off; 30 places at £29.99)
- [ ] Own domain (e.g. versatalent.co.uk) instead of versatalent.netlify.app: needed for trust, search ranking and, later, email. Update `SITE_URL`, the welcome letter template and the membership link in member outreach
- [ ] Privacy-friendly visitor analytics (e.g. Plausible or Netlify Analytics), so marketing can be measured; there's none today (left for now on 21 Dec)


## 1. Decisions waiting (business owner)
Built but switched off until these are made: Founding Membership sales, rewards, referrals. Ticket sales are built and live, but nothing is on sale until ticket types are added.
- [ ] Programme terms and privacy notice approved (drafts at `/membership/terms`; updated 4 Nov with card replacement fees, posting in 7 to 14 working days and 20 points per check-in)
- [ ] Earning rules per ledger (reward share of each award, default 100%)
- [ ] Reward point costs (current values are placeholders), stock and limits. A check-in (20 points since 4 Nov) is worth as much as £40 at the bar. Gold now takes 10 check-ins a year (200 points) and Black about 33 (650): check the tier levels still feel right
- [ ] Points expiry: how many months with nothing earned or spent (Admin → Rewards; off until set). Nothing expires before rewards open, and the clock starts on launch day
- [ ] Rewards launch: when to open them (Admin → Rewards → switch on). Until then they're hidden from members while reward points build up (110 across 5 members on 4 Nov)
- [ ] Opening reward balances: keep the points built up before launch, or start everyone at 0 on launch day
- [ ] Confirm the open figures in the benefit sheet (VAT, card fee, drink cost, card price, guest-pass cost, members' night cost, presale support)
- [ ] Ticket terms approved (draft at `/tickets/terms`), and the ticket lines added to the privacy notice
- [ ] Ticket points rate (VIP → Point Rules → Ticket Points; 1 point per £3, while the till gives 1 per £2). Recommended: no extra bonus for buying on the website; buyers already earn twice (buying and checking in), and a temporary double-points launch offer can be tried later
- [ ] Email provider and owned domain: unlocks automatic member emails, ticket confirmation emails and prospecting v2
- [ ] Pausing team earnings: clearing a manager's or road manager's rate and setting it again counts as a first rate, so they get a share on every booking not yet paid to the talent, including ones made while the rate was cleared. Keep that, or make clearing a pause
- [ ] GitGuardian incident #38257341: check it's marked as a false positive on the GitGuardian dashboard (a random test password in the test helpers). The two December findings (42964710, 42964711) were marked on 15 Dec
- [x] Creative customers join the CRM: each links to a CRM client (migration 068, 20 Dec)
- [ ] Brand enquiries arrive in two inboxes (CRM → Enquiries and Creative enquiries): decide whether they should be one
- [ ] Email: still no provider (decided 9 Dec). It's the one decision that unlocks the most: ticket and booking confirmations, member accounts, renewal reminders, Creative customer emails and prospecting v2

## 2. Check after the latest deploys
- [ ] Faster first visits (21 Dec): in Netlify → Logs → Functions, check `keep-warm` runs every 5 minutes; after a quiet hour, open For Brands and Blog and check they answer in about a second
- [ ] Staff screens (21 Dec): sign in at `/staff/login` on the till device and check the Event day, Rewards and Till tabs and Sign out
- [ ] Redesigned public pages (PR #87, 16 Dec): look through them on your own phone, especially Contact, Join and the membership sign-up, and send one test enquiry from each form (contact, join, brand) to check it reaches Netlify Forms and CRM → Enquiries
- [ ] Creative, once a package and a day are published: make one real low-value booking, pay it, refund it in SumUp, and record the refund
- [ ] Outside calendars: ask one talent to paste their calendar's private iCal link in the portal and check their busy times appear within the hour
- [ ] VIP welcome letters (download checked on the live site 11 Dec): scan a printed letter's QR with a phone to check it opens the member's pass, then print the letters for the members waiting (8 cards still to post on 17 Dec) and post them with their cards
- [ ] Ticket points for members buying with another email: buy a £3+ test ticket with a different email and your membership email in the new box (or tap your card on an Android phone), check the points arrive and your VIP card finds the ticket at the door, then refund it. Also try "Forgot to add your membership?" on a paid order's page
- [ ] Ticket PDFs and door scanning (migration 045 on production 11 Nov 2026): in Admin → Tickets make a PDF for a test order and open it; on the event day page scan its QR with a phone (Android and iPhone), tap a VIP card with and without a ticket, and find and admit a ticket by name
- [ ] New task: CRM → Tasks → New task, give a test talent a to-do (check it reaches their portal and the bell) and link one to a deal (check it shows on the deal page)
- [ ] Fee approvals (migration 044 on production 9 Nov 2026): as a manager, change a test booking's fee, then approve it from the dashboard reminder or Bookings → Fee approvals
- [ ] Team payouts (migration 043 on production 9 Nov 2026): set each manager's and road manager's rate on Bookings → Commission Rates (Team), check the shares on their talents' bookings, pay one from Payouts → Team, and check "Your earnings" on their dashboard
- [ ] Talent notifications (migration 042 on production 8 Nov 2026): add the push keys in Netlify (`docs/NOTIFICATIONS_SETUP.md`) and redeploy. Check the bell in the portal, switch on notifications on an Android phone and an iPhone (from the Home Screen), give a test to-do and change a test booking
- [ ] Phone tap on an Android phone or tablet with NFC (Chrome): open Staff → Event day, Staff → Rewards and the till (Staff POS), press "Tap cards on this device", allow NFC, then hold a member card to the back of the device. iPhones and iPads can't read cards from a website, so use an Android device or a laptop with the USB reader
- [ ] After rewards launch: ask for a reward on a test member's pass (no points taken), then tap the card at Staff → Rewards and "Confirm and give" (points taken then)
- [ ] Member pass with rewards closed: no reward points balance or rewards list; "Points this year" still shows. Admin → Rewards says points are building up for launch
- [ ] Tickets with a membership card: tap a VIP card on a phone; the pass always shows "Buy tickets with your card" (with "No tickets on sale right now" until ticket types are added); the ticket page says "Points go to <first name>"; buy with a different email and check the points reach the card's member; "Not you?" removes the link
- [ ] Public member pass: shows the first name, tier, points and benefits only; points history, check-ins and the email appear only when signed in as the team. Check in a private tab or on a phone never signed in to the admin (on 5 Nov the history showed because the phone was signed in as the team)
- [ ] Instagram posts (phase 1): migration 039 is on production (28 Oct 2026). Admin → Instagram should list the 5 carried-over posts (Deejay WG ×2, Jessica Dias ×2, João Rodolfo ×1); add Antonio Monteiro's and others' posts there, and check the homepage section and a talent profile
- [ ] Tasks for road managers and talents: in "Weekly Meeting DJs", give the actions to Milo Ramos and Deejay WG and add them as tasks; Milo sees them under "Your tasks" on his dashboard, William Goncalves under "Your to-dos" in the portal
- [ ] Booking document: the photo uploaded on 16 Oct is on "Dj set + equipment" (24 Oct), not "Birthday Party"; confirm it's in the right place, or ask to move it
- [ ] Talent profiles show real figures (jobs, events, clients); add earlier work in Admin → Talents → Edit → Profile figures
- [ ] Ticket points: buy a £3+ test ticket with a membership email and check the points arrive, then refund it (the £1 test on 15 Oct paid through SumUp and refunded correctly, but wasn't a member purchase)
- [ ] Event page shows "Buy tickets" for events with ticket types; the external tickets link still shows for events without them
- [ ] Tap an artist card on a phone: talent page with the Book / Save contact (/ Press kit) bar; send a test enquiry and find it in CRM → Enquiries marked "Card tap"
- [ ] Comp cards: Bookings → Talent documents → pick a model → Make a comp card → Choose photos; download it to check, then Save to documents and switch on "Public press kit"
- [ ] Creative waiting list: on a fully booked day the calendar shows "Join the waiting list"; the day's admin page lists the people waiting, and the team is told when a session frees up
- [ ] Creative crew: only the team (admins, managers, road managers, staff) can be picked as crew; VIP members no longer appear
- [ ] Talent calendars: team calendar filtered by a talent shows their events; portal Bookings page shows "Events you're in"
- [ ] Create the first prospecting campaign, add contacts, start it, work "Due today"
- [ ] Set this month's KPI targets (CRM → KPIs, target icon); the nightly snapshots are already running

## 3. To build
- [ ] Waiting lists for sold-out events (Creative production days have one since 21 Dec)
- [ ] Share images with the name and date drawn on (talents, events); structured data for talents and blog posts
- [ ] Images: the Talents page downloads about 2.7 MB on a phone (serve smaller portfolio images)
- [ ] Instagram phase 2: migration 040 is on production (29 Oct 2026). Set up the Meta app and Netlify variables (`docs/INSTAGRAM_SETUP.md`), connect @versatalent in Admin → Instagram, and ask each talent to connect from their portal
- [ ] Instagram phase 3: insights page (engagement by talent, format, content tags, posting time)
- [ ] More tests (Playwright, `e2e/tests`): loyalty at the till (tier boundaries, discounts, till refunds), referrals; CRM (document access rules, prospecting steps and outcomes, KPI figures); bookings and talent calendars; booking documents; staff and guest card taps

## 4. Later
- [ ] Door tickets follow-ups from the review: hide ticket codes from door staff's search results; search shouldn't create ticket rows; orders ticked off before tickets existed can show "0 of n in" once their tickets are made, and the event day count leaves them out; block downloading a refunded order's stored PDF; PDF buttons on the Door list too; show search errors; names in non-Latin scripts print as "?" in the PDF (embed a Unicode font); fetch the PDF logo from a fixed site address; undoing a card-admitted ticket keeps the check-in
- [ ] Notifications follow-ups from the review: switch off phone notifications when a talent signs out; tell talents when a cancelled booking is back on or a booking is un-shared; mark only the shown notifications read; re-subscribe phones after the push keys change; limit phones per talent
- [ ] Team payouts follow-ups from the review: penny rounding in the app's own sum (display is right); a deactivated person given a first rate gets no catch-up shares when reactivated; say how many were skipped when marking paid; record the amount and reference when a payment is undone or a share removed; payment dates near midnight in summer; a stale rates tab can overwrite another admin's changes
- [ ] Fee approvals follow-ups from the review: a manager clearing the commission on a new booking gets the talent's rate instead of none; the waiting box's "now" amount can be out of date until the calendar reloads; money-only saves write an empty audit entry; a proper page for managers who open Fee approvals; only the person who asked can withdraw (decide)
- [ ] AI meeting notes (built, off): privacy notice line about Anthropic, add `ANTHROPIC_API_KEY` in Netlify (Functions scope), redeploy, test one draft
- [ ] Meetings: audio recordings (needs a speech-to-text service), link meetings to bookings, share notes with talents
- [ ] Prospecting v2: send through an email provider, open/reply tracking, one-click unsubscribe
- [ ] KPIs: targets per person or per talent; outstanding invoices once invoicing exists
- [ ] Artist card: choose which profile sections each card shows (e.g. measurements)
- [ ] Artist card: tap and enquiry counts per talent, shown in their portal
- [ ] Artist card: "Recently performed at / next appearance" on the profile
- [ ] Tickets: email the confirmation PDF and order link automatically (needs the email provider)
- [ ] Member accounts (plan in `docs/CRM_PORTAL_PLAN.md` §19): members sign in by email link to see their own points history and check-ins again (needs the email provider)
- [ ] Tickets: per-event age limit (18+) on the form
- [ ] Tickets: discount codes
- [x] Members' tickets: each ticket type has a "Who can buy" choice (Silver, Gold, Black, Founding); others don't see it and can't order it. Tier early access is set by hand with these tickets and their sales start (migration 071, 22 Dec)
- [ ] Tickets: link ticket buyers to CRM contacts / newsletter when they agree to marketing
- [ ] Notifications by email, for talents and the team who don't switch on phone notifications (needs the email provider)
- [ ] Talent portal logins switched off for Claudio Costa and Joao Rodolfo: switch them on if they should get tasks or see bookings
- [ ] Card payments: Solo Lite works through the SumUp app (till → "SumUp app" + transaction code); a SumUp Solo would let the till send amounts straight to the reader

- [ ] Sign the macOS NFC Bridge app so staff don't get a security warning: needs an Apple Developer Program membership (not yet, decided 5 Nov). Until then, staff open it the first time with right-click → Open → Open. Android phones and tablets don't need the Bridge (phone tap)
- [ ] Backups: a longer Neon restore window needs a paid Neon plan (the free plan's 6 hours is already set); staying on free for now

## 5. Housekeeping
- [ ] Next.js 16: a major upgrade, worth planning on its own branch. Next 15 still gets security fixes; recheck `npx bun@1.3.14 audit` monthly
- [ ] Fonts load twice (the root layout and the Creative layout); remove the stale "Inter" comment in `src/app/creative/layout.tsx`
- [ ] The team header (SimpleHeader) has no link to VersaTalent Creative
- [ ] Smoke test: `/membership/terms` once logged a React hydration error (#418) around midnight on 11 Nov; it passed on re-run. Find what renders differently on the server and in the browser

## Completed
### December 2026
- [x] Comp card generator: the team picks a model's cover and up to four photos, and gets an A5 two-sided card in the brand's fonts with their measurements; download it or save it to their documents, where it can be shared to the portal or made the public press kit (21 Dec)
- [x] Creative waiting list for fully booked production days: customers join from the calendar or booking page; the team sees the queue on the day's page, gets told when a session frees up, emails the next person from their own email app and records offers (migration 070, 21 Dec)
- [x] Creative crew list shows only the team: VIP members, talents and customers can no longer be picked as crew (21 Dec)
- [x] Security updates: DOMPurify 3.5.2, Next.js 15.5.31, PostCSS 8.5.35 (overriding the copy inside Next.js) and newer build tools; `bun.lock` refreshed; npm and Bun audits clean (21 Dec)
- [x] Staff screens in the website's look: a staff header with tabs for Event day, Rewards and the Till, the till without the public header and footer, a matching sign-in page (21 Dec)
- [x] Faster first visits: `keep-warm` calls `/api/warm` every 5 minutes so the server stays ready (no database use); Blog cached for an hour and refreshed on save; For Brands refreshed with the home photos (21 Dec)
- [x] Talent portal in the website's look, sharing the team area's theme; matching sign-in page; the notifications panel fits a phone screen (21 Dec, PR #96)
- [x] One shared portfolio: talents' photos and Creative brand productions in one list; a production names its models and shows on their pages once published with consent (migration 069, 21 Dec, PR #95)
- [x] Creative pages found and shared properly: each public Creative page has its own title, description, canonical address and link preview (20 Dec, PR #94)
- [x] Creative joined up with the bookings calendar and the CRM: production days on the bookings calendar, Creative customers linked to CRM clients (migration 068, PR #93)
- [x] Creative money joined up: Creative model pay in Talent Payouts and the model's portal earnings; only active models listed; package images use the website's uploader (migration 067, 18 Dec, PRs #91 and #92)
- [x] Team area restyled in the website's look; search and sharing basics: page titles and descriptions, canonical addresses, a branded default share image, agency and event details for Google, team area hidden from search (17 Dec)
- [x] Review of the whole website with ratings, ideas and earning capacity (17 Dec, `docs/reviews/2026-12-17-website-review.html`)
- [x] Cinematic style on every public page: talents, events, About, Contact, Join, For Brands, Blog and Membership; Creative e2e tests no longer depend on the live switches and contingency (PR #87)
- [x] VersaTalent Creative (packages, production days, booking and payment, quotations, briefs, garments, proofs and final delivery, partnerships) and central talent availability with outside calendars; cinematic home page with the photo picker (migrations 048 to 066, PR #86)
- [x] Personalised VIP welcome letters to post with membership cards: Admin → Membership cards → Letter, or Print letters for the ticked ones; the member's first name and a QR code to their pass on the designed A5 letter (PR #84)
- [x] Sellbird outreach synced into the CRM (Clients and Pipeline) (PR #83)
- [x] Founding early ticket access, and orders cancelled when the buyer leaves SumUp (migration 047, PR #82)
- [x] Admins hear about new members; Notifications link on the dashboard (PR #81)

### November 2026
- [x] Every new member welcomed, and a £0 card fee waived at sign-up (PR #80)
- [x] Notifications for admins, managers and road managers, in the admin and on their phones (PRs #78, #79)
- [x] Instant ticket download on the order page, in the VersaTalent ticket design with the door QR codes (PR #77)
- [x] Customer messages for ticket buyers, with a template library (migration 046, PRs #75, #76)
- [x] Members can add their membership when buying tickets (membership email box, or tapping their card on an Android phone) or afterwards on the order page, so the order earns their points and their card finds it at the door
- [x] Ticket PDFs with one QR code per person (Admin → Tickets → Create PDF), and letting people in on the event day page by QR scan, VIP card (members need a ticket at ticketed events) or Find a ticket (migration 045)
- [x] Till: "Tap cards on this device" links the customer on Android phones and tablets; Rewards link in the till's header; Logout button readable again
- [x] Fee approvals: managers' changes to a booking's fee, commission or currency (and the fee on bookings they create) wait for an admin's approval (migration 044)
- [x] Tasks on their own: CRM → Tasks → New task, for anyone (team, road managers, talents with a portal login), optionally linked to a client or deal
- [x] Team payouts: managers and road managers earn a share of the agency's commission on their talents' bookings; rates, Payouts → Team, and "Your earnings" on their dashboard (migration 043)
- [x] Housekeeping: no lint warnings left (unused code removed, admin images use Next.js `Image`); the talent compare bars now show the real proportions
- [x] Talent notifications: portal bell, phone push, reminders the day before (migration 042)
- [x] Member pass always shows "Buy tickets with your card", with a note while nothing is on sale (PR #61)
- [x] Checked on 5 Nov: the public pass hides points history, check-ins and the email from anyone not signed in as the team
- [x] Door check-in and staff Rewards read cards on Android phones and tablets (Chrome's NFC), as the till already did; no Bridge or computer needed (PR #61)
- [x] Decided: minimum age 18+ for everyone; cards posted within 7 to 14 working days; replacement cards may be charged (new card, set-up and postage)
- [x] Check-in points 50 → 20 (VIP → Point Rules, 4 Nov)
- [x] Netlify deployed `main` up to `7a250cd` (checked 4 Nov)
- [x] Rewards need staff and the card: members ask on their pass (no points taken), staff tap the card and confirm, and the points are taken then; claim codes are no longer shown on the pass (migration 041)
- [x] Reward points expiry (off until a number of months is set); nothing expires while rewards are closed, and everyone gets the full period from launch
- [x] Reward points build up in the background while rewards are hidden
- [x] Tickets bought from a membership card earn that member's points, whichever email is used; the pass lists events on sale; the form never fills in the member's details
- [x] Public member pass shows less: first name only, no points history or check-ins for anyone outside the team

### October 2026
- [x] Tests run on GitHub for every PR and on `main` (NEON_API_KEY Actions secret set; first run passed 29/29)
- [x] Online ticket payments confirmed working with a real £1 test purchase and refund (15 Oct)
- [x] Tasks and meeting action items can go to road managers (dashboard "Your tasks") and talents with a portal login (portal "Your to-dos"); managers only to their own talents
- [x] Test harness: Playwright tests against a temporary database copy and a pretend SumUp, on a production build; 29 tests for tickets, talent profile figures, permissions, the points ledger and page loads; GitHub Actions workflow (`npm run test:e2e`, `e2e/README.md`)
- [x] Fixed: Admin → Tickets could show an older event's orders after switching quickly (found by the tests)
- [x] Ticket sales on the website: ticket types with limits and sale dates, buyer form (Instagram always asked), SumUp payment, points for members, refunds, door list, analysis and CSV export (migration 038, PR #47)
- [x] Talent profile hero shows real jobs, events and clients, with admin additions (migration 037, PR #46)
- [x] CRM phase 4: Prospecting campaigns, due-today queue, outcomes, deals (migration 036, PR #44)
- [x] CRM phase 5: KPIs with targets, trends and nightly snapshots (migration 036, PR #44)
- [x] Artist card buttons: booking enquiry form, save contact, public press kit, link previews (PR #43)
- [x] Card-tap privacy fixes: no user ids from card lookups, member data VIP-only, inactive talents hidden, staff and guest card pages (migration 035, PR #42)
- [x] CRM phase 2b: private documents on bookings, deals and talent profiles, with expiry reminders (migration 034, PR #42)
- [x] V•PRIVILEGE costed benefit sheet committed (PR #41)
- [x] Events shown in talents' calendars, phone feeds and portal (PR #40)
- [x] CRM phase 3b: meetings with notes and action items → tasks; AI drafting built but off (migration 033, PR #39)
- [x] Decided: paid benefits managed in the admin, changes apply to new purchases only
- [x] Decided: one-off £29.99 payment for 12 months, no auto-renewal
- [x] Decided: AI meeting notes later; talent documents uploaded by the team only
- [x] Loyalty stage 4: referrals and member outreach queue without email (migration 032, referrals closed)
- [x] Loyalty stage 3: status and reward ledgers, rewards and claims, till refunds (migration 031, rewards closed)
- [x] Loyalty stage 2: Founding Membership, one-off £29.99 (migration 030, off sale)
- [x] Loyalty stage 1: online sign-up, card delivery and fulfilment queue (migration 029)
- [x] Phone card taps are logged, not counted as check-ins
- [x] Loyalty audit and launch plan
- [x] CRM phases 0–3 and talent payouts
- [x] VIP tiers: yearly requalification, multipliers, member discounts (migration 023)

### Earlier
- [x] Upload NFC Bridge release assets to GitHub (v1.1.0, all 5 platforms)
- [x] Escape apostrophes in JSX strings
- [x] Fix SQL parameter placeholder bug in talents.ts updateTalent function
- [x] Add multi-select talent picker for event creation form
- [x] Auto-complete events as "completed" after their date passes
- [x] Fix admin/nfc page client-side error (NFCCardRegistration.tsx was empty)
- [x] Fix NFC reader CCID protected class browser limitation (v251): WebSocket bridge, simulation mode, clearer errors
- [x] NFC Bridge server documentation, executables for all platforms, GitHub repository
- [x] Remove "VersaTalent in Action" and "Follow Our Artists" sections from homepage
