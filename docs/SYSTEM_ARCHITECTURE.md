# VersaTalent Platform: System Architecture

**Version:** 3.0
**Updated:** 22 December 2026
**For:** shareholders, investors and technical partners. Confidential.

The figures in this document are checked against the code on every unit test
run (`src/lib/architecture/figures.test.ts`). If one drifts, the test fails and
prints the right number; update `src/lib/architecture/figures.ts` and the
table below together.

---

## Contents

1. [What the platform does](#1-what-the-platform-does)
2. [At a glance](#2-at-a-glance)
3. [System diagram](#3-system-diagram)
4. [The public website](#4-the-public-website)
5. [Signed-in areas](#5-signed-in-areas)
6. [Feature areas](#6-feature-areas)
7. [API layer](#7-api-layer)
8. [Database](#8-database)
9. [Background jobs](#9-background-jobs)
10. [Third-party services](#10-third-party-services)
11. [Security and permissions](#11-security-and-permissions)
12. [Settings and feature switches](#12-settings-and-feature-switches)
13. [Testing and releases](#13-testing-and-releases)
14. [Known gaps before go-live](#14-known-gaps-before-go-live)

---

## 1. What the platform does

VersaTalent Management Ltd is a talent agency in Leeds. One custom web platform
runs both the public website and the agency's operations:

- **Talent management**: the roster, profiles and portfolios, bookings, fees,
  commission and payouts, and each talent's own portal.
- **Events and experiences**: events, online tickets, door sales, NFC
  membership cards and check-ins, a VIP loyalty programme and a point of sale.
- **VersaTalent Creative**: fashion and product shoots sold online, from
  enquiry to final delivery, with the agency's models.
- **Central talent availability**: one schedule per talent that every kind of
  work books against, so a talent is never booked twice.
- **CRM and outreach**: clients, contacts, deals, meetings and prospecting.

Brand (see `docs/brand/BRAND.md`): Bebas Neue headlines, Montserrat body text;
black, white, charcoal `#1F1F1F` and champagne gold `#D4AF37`.

## 2. At a glance

| | |
|---|---|
| API routes / handlers | **367** / **481** |
| Pages | **120** (about 46 public) |
| Database tables | **133** (from **69** migration files) |
| Server functions | **9** on Netlify, **6** of them scheduled |
| Automated tests | **35** unit test files, **34** end-to-end test files |
| Framework | Next.js 15 (App Router), React 18, TypeScript |
| Database | Neon serverless PostgreSQL |
| Hosting | Netlify (`@netlify/plugin-nextjs`), built with Bun |
| Payments | SumUp: online checkouts, card reader, Tap to Pay |

## 3. System diagram

```
                     Visitors · customers · talents · team
                                     │
                                     ▼
┌──────────────────────────────── NETLIFY ─────────────────────────────────┐
│  Next.js 15 app                                                          │
│  ┌───────────────┐ ┌──────────────┐ ┌──────────────┐ ┌────────────────┐  │
│  │ Public site   │ │ Admin & CRM  │ │ Talent portal│ │ Staff / POS    │  │
│  │ + Creative    │ │ (team roles) │ │ (artists)    │ │ door, NFC      │  │
│  │ + customer    │ │              │ │              │ │                │  │
│  │   accounts    │ │              │ │              │ │                │  │
│  └───────────────┘ └──────────────┘ └──────────────┘ └────────────────┘  │
│        │  API route handlers (481), signed-cookie sessions, zod checks   │
│        ▼                                                                 │
│  Repositories (src/lib/db/repositories) · pure business rules (src/lib)  │
│                                                                          │
│  Netlify Functions: 6 scheduled jobs + 3 background workers              │
│  Netlify Blobs: admin-uploaded images and documents                      │
└──────────────────────────────────────────────────────────────────────────┘
        │              │              │             │             │
        ▼              ▼              ▼             ▼             ▼
   Neon Postgres     SumUp      Cloudflare R2   Instagram    Talents' own
   (133 tables)    (payments)  (Creative media) Graph API    calendars (iCal)
                                                 + embeds     · Web Push
                                                              · Claude (notes)
```

## 4. The public website

- **Home page** (`src/app/page.tsx`): a dark, cinematic page. A one-time
  striped intro, a fixed viewfinder frame with the live UK time, the
  VERSATALENT wordmark and "Unleash your potential" over a moving strip of
  portfolio photos, a fanned photo stack, a statement that lights up word by
  word on scroll, events, featured talents, the six business areas, "Join the
  roster", Instagram posts, brand values, FAQ and a closing section.
- **Home page photos** come from active talents' portfolios. Admins can choose
  up to 12 and their order (Admin → Home page photos); otherwise the site
  picks them, featured talents first. Rules: `src/lib/talents/home-photos.ts`.
- **Motion system** (`src/components/motion/`): `AutoReveal` fades headings and
  marked content in as they scroll into view; `useScrollVar` writes scroll
  progress to a CSS variable for scroll-linked effects; Lenis smooth scrolling.
  Only transform, opacity, filter and clip-path animate, and everything
  respects the visitor's reduced-motion setting.
- **Other pages**: about, talent directory and profiles, events and tickets,
  membership, join, for brands, blog, contact, privacy, and the VersaTalent
  Creative pages (`/creative`, shown while switched on).
- **Shared layout**: a fixed dark header (80px) and a dark footer, used across
  the public site and the admin.

## 5. Signed-in areas

| Area | Who | Sign-in |
|---|---|---|
| Admin (`/admin`) | Admins, managers, road managers | Team login, `admin_session` cookie |
| Staff / POS (`/staff`) | Venue staff | Staff login, `staff_session` cookie |
| Talent portal (`/portal`) | Talents (artists) | Talent login, `talent_session` cookie |
| Creative account (`/creative/account`) | Creative customers | Password, `creative_session` cookie |
| VIP pass (`/vip/[id]`) | VIP members | No password: opened from the link on the member's own NFC card |
| Account setup (`/account/setup`) | New team members and talents | One-time invite or reset link sets their password |

## 6. Feature areas

**Talent management.** Roster and profiles with portfolios, approval of
profile changes made in the portal, bookings with fees, commission and staff
shares, fee approval for managers' changes, payouts and earnings, documents,
tasks and reminders.

**One shared portfolio.** Every photo and video, from a talent's own work to a
VersaTalent Creative brand production, lives once in `portfolio_items` and can
be linked to several talents (`portfolio_item_talents`). A Creative production
appears on the page of every model in it once it is published with the brand's
consent, and links back to them; admins can put a talent's photo on the Creative
portfolio without uploading it again. `talents.portfolio` is a read-only copy
kept by the database (`refresh_talent_portfolio`); the talent editor saves
through `save_talent_portfolio` (migration 069).

**Events and tickets.** Events, ticket types, online orders through SumUp,
early access for members, downloadable tickets, cancellations, door sales.

**Membership and loyalty.** NFC cards with check-ins, VIP tiers and point
rules, rewards and claims, referrals, paid memberships (V•PRIVILEGE, one
yearly payment, no auto-renewal), founding members, and personalised welcome
letters printed to post with membership cards.

**Point of sale.** Products, orders and stock; card payments through a SumUp
card reader (Cloud API) or the SumUp app.

**VersaTalent Creative** (`src/lib/creative/`, 51 `creative_*` tables).
Packages and add-ons, production days with time slots, online booking and
payment, a waiting list for fully booked days, enquiries and quotations, briefs and files, garments (shipping,
photos, issues), model selection and matching suggestions, substitutions,
crew and suppliers, proof galleries, revisions and final delivery, usage
licences, refunds and costs, brand partnerships with prepaid credits, and the
Creative website content. Large media is stored in Cloudflare R2.

**Central talent availability** (`src/lib/availability/`). Every booking,
event and Creative assignment writes to `talent_schedule_entries` (database
triggers mirror the older tables). Conflicts, holds during checkout, holidays
and unavailable periods requested in the portal, buffers and suspensions, and
talents' own calendars read hourly from a private iCal link.

**CRM.** Organisations, contacts, deals, activities, meetings with AI-drafted
notes, website enquiries, KPI targets and monthly snapshots, prospecting
campaigns and outreach. Sellbird (outreach run on the agency's computer)
reports approved emails and replies by a signed webhook, and Clients and the
Pipeline follow.

**Enquiries.** The contact, join, brand and booking forms send each enquiry to both Netlify Forms and the CRM (`/api/enquiries`, limited to 5 an hour per IP address).

**Content.** Blog, newsletter, Instagram posts shown as embeds, and connected
Instagram accounts with nightly figures.

**Notifications.** In-app notifications and Web Push for the team and talents,
with rules for who hears about what; message templates.

## 7. API layer

All APIs are Next.js route handlers under `src/app/api`. Requests are checked
with zod; responses use one shape (`src/lib/utils/api-response.ts`).

| Area | Routes |
|---|---|
| Admin: VersaTalent Creative | 89 |
| Admin: everything else (availability, tickets, talent portal, team, messages, Instagram, settings, home page photos, VIP letters…) | 69 |
| Staff, POS, NFC, VIP, membership, rewards, referrals, member account | 52 |
| Creative customers: booking, paying, briefs, garments, account, waiting list | 40 |
| Public: talents, events, tickets, blog, Instagram, newsletter, uploads, availability, keep-warm | 32 |
| Talent portal | 27 |
| CRM, including website enquiries | 26 |
| Bookings, payouts (including Creative model pay), earnings, rates, tasks, documents and comp cards, calendar, users | 29 |
| Webhooks (SumUp, Sellbird) | 3 |
| **Total** | **367** |

## 8. Database

Neon serverless PostgreSQL, reached over HTTP with `@neondatabase/serverless`.
The schema is built by numbered SQL files in `src/db/migrations` (001–009) and
`migrations` (010 onwards); **133** tables. Main groups:

| Group | Examples |
|---|---|
| People and access | `users`, `auth_tokens`, `login_attempts`, `audit_log` |
| Talents | `talents`, `talent_assignments`, `talent_profile_changes`, `artist_perks`, `portfolio_items`, `portfolio_item_talents` |
| Bookings and money | `bookings`, `booking_fee_requests`, `booking_staff_shares` |
| Availability | `talent_schedule_entries`, `_rules`, `_settings`, `_conflicts`, `_history`, `talent_external_calendars` |
| Events and tickets | `events`, `ticket_types`, `ticket_orders`, `tickets`, `checkins` |
| Membership and loyalty | `nfc_cards`, `vip_profiles`, `vip_points_log`, `rewards`, `referrals`, `paid_memberships` |
| Point of sale | `products`, `pos_orders`, `inventory_movements` |
| VersaTalent Creative | 51 `creative_*` tables |
| CRM | `organisations`, `contacts`, `deals`, `activities`, `meetings`, `prospect_*`, `kpi_*` |
| Content | `blog_posts`, `newsletter_subscribers`, `instagram_*` |
| Platform | `platform_settings`, `feature_flags`, `notifications`, `push_subscriptions` |

Data rules worth knowing: money is stored in pence; schedule overlaps are
prevented by a database exclusion constraint; settings changes and other
sensitive actions are written to `audit_log`.

## 9. Background jobs

Netlify Functions in `netlify/functions`:

| Function | When | What |
|---|---|---|
| `talent-reminders` | hourly | Day-before reminders, releases expired holds, announces new schedule conflicts, deletes old notifications; Creative checks, including telling the team when a session frees up on a day with a waiting list |
| `external-calendars` (+ background) | hourly | Reads talents' own calendars; off while its switch is off |
| `instagram-sync` (+ background) | daily | Collects connected Instagram accounts' figures |
| `points-expiry` | daily | Expires unused reward points and closes stale claims |
| `kpi-snapshots` | daily | Saves each month's agency KPIs |
| `meeting-notes-background` | on request | Drafts meeting notes with Claude |
| `keep-warm` | every 5 minutes | Calls `/api/warm` so the site's server function stays ready after quiet spells; touches no database |

Scheduled functions only get 30 seconds, so long work runs in background
functions (up to 15 minutes).

## 10. Third-party services

| Service | Used for |
|---|---|
| **SumUp** | Online checkouts (tickets, memberships, card requests, Creative bookings), Solo card reader and Tap to Pay on the POS. A payment is trusted only after fetching it from SumUp and checking status, amount and currency. |
| **Neon** | PostgreSQL database |
| **Netlify** | Hosting, functions, Blobs (uploaded images and documents), Forms (a copy of every website enquiry, alongside the CRM) |
| **NFC readers** | At the till: WebUSB / WebHID, or the separate `nfc-bridge-server` on the till computer (`ws://localhost:9876`); phones can also tap cards |
| **Cloudflare R2** | Private storage for Creative proofs and final files; browsers upload and download directly with 15-minute signed links |
| **Instagram** | Post embeds (oEmbed) and connected accounts' figures (Graph API); tokens encrypted at rest. Messages are never accessed. |
| **Talents' calendars** | Private iCal links, fetched with a guarded fetcher (`safe-fetch`) |
| **Web Push** | Phone and browser notifications (VAPID keys) |
| **Anthropic Claude** | Drafting meeting notes from transcripts |
| **Sellbird** | Brand and agency outreach; its webhook (signed with `SELLBIRD_WEBHOOK_SECRET`) keeps the CRM in step |

No email service is connected: the site sends no automated email.

## 11. Security and permissions

- **Sessions**: signed tokens (`payload.HMAC-SHA256`, `SESSION_SECRET`) in
  HTTP-only, SameSite=Lax cookies lasting 24 hours, one cookie per area.
  Creative customer sessions also carry a version, so changing a password
  signs out other devices.
- **Passwords** are hashed with bcrypt. Failed sign-ins are throttled per email
  (5 in 15 minutes) and per IP address (20).
- **Team roles** (`src/lib/auth/permissions.ts`):

| Permission area | Admin | Manager | Road manager |
|---|---|---|---|
| Dashboard, talents, events, bookings (view) | ✓ | ✓ | ✓ |
| Booking logistics, availability (view, edit) | ✓ | ✓ | ✓ |
| Booking changes, fees, client visibility | ✓ | ✓ (fee changes need approval) | |
| Payouts to talents | ✓ | ✓ | |
| CRM and website enquiries | ✓ | ✓ (no deleting) | |
| Creative: running productions | ✓ | ✓ | crew days only |
| Creative: setup and finance | ✓ | | |
| Rates, team payouts, fee approval, team, portal, settings, venue and content (POS, NFC, VIP, Instagram, home page photos) | ✓ | | |

  Managers and road managers only see the talents assigned to them.
- **Payments**: card details never touch the platform; SumUp handles them.
- **Uploads**: images go through the server to Netlify Blobs; Creative media
  goes straight to a private R2 bucket with short-lived links.
- **Admin pages** are guarded twice: the admin-only layout redirects other
  roles, and every API handler checks the permission it needs.

## 12. Settings and feature switches

Admin → Platform settings edits values in `platform_settings` (defaults,
limits and validation in `src/lib/platform/settings-catalog.ts`). A missing or
unreadable value falls back to its default, so the site keeps working.

Feature switches (`feature_flags`) turn whole features on; all start off and
fail closed:

| Switch | Turns on |
|---|---|
| `availability_central` | Admin Talent Availability and availability checks |
| `availability_portal` | Holiday and unavailability requests in the portal |
| `availability_external_calendars` | Talents' own calendars |
| `creative_admin` | Creative sections in the admin |
| `creative_public` | The /creative pages and menu item |
| `creative_booking` | Online booking and payment for Creative |
| `creative_partnerships` | Brand partnerships and prepaid credits |

The home page photo choice is also stored in `platform_settings`
(key `home.photos`).

## 13. Testing and releases

- **Unit tests** (`npm run test:unit`): Node's test runner over pure business
  rules (pricing, permissions, schedules, licences, home photos and more).
- **End-to-end tests** (`npm run test:e2e`): Playwright against a built site
  and a temporary copy of the database, with stand-ins for SumUp, Instagram,
  R2, Web Push and calendars. The copy is deleted afterwards.
- **Releases**: work happens on branches; Netlify builds and deploys with
  `bun install --frozen-lockfile && bun run build`. Database migrations are run
  separately, after a backup branch is made in Neon.

## 14. Known gaps before go-live

- VersaTalent to confirm the Creative terms and the business address. (The
  R2 bucket and key were added and the £350 garment cover confirmed on
  21 Dec 2026; Creative customers joined the CRM with migration 068.)
- No automated email (a deliberate choice for now).
