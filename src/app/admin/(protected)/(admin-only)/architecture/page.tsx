"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  CheckCircle2,
  Clock,
  Database,
  Globe,
  Layers,
  Plug,
  Printer,
  Shield,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { ARCHITECTURE_FIGURES as F, ARCHITECTURE_UPDATED } from "@/lib/architecture/figures";

// The same content as docs/SYSTEM_ARCHITECTURE.md, as a printable page.
// Figures come from src/lib/architecture/figures.ts, which a unit test keeps in line with the code.

// The box's inner width; lines are padded so the right edge lines up whatever the figures are
const W = 71;
const row = (text: string) => `│ ${text.padEnd(W - 2)} │`;
const DIAGRAM = [
  "                  Visitors · customers · talents · team",
  "                                  │",
  "                                  ▼",
  `┌${" NETLIFY ".padStart(39, "─").padEnd(W, "─")}┐`,
  row("Next.js 15 app"),
  row("┌──────────────┐ ┌─────────────┐ ┌──────────────┐ ┌──────────────┐"),
  row("│ Public site  │ │ Admin & CRM │ │ Talent portal│ │ Staff / POS  │"),
  row("│ + Creative   │ │ (team roles)│ │ (artists)    │ │ door, NFC    │"),
  row("└──────────────┘ └─────────────┘ └──────────────┘ └──────────────┘"),
  row(`API route handlers (${F.apiRoutes}), signed-cookie sessions, zod checks`),
  row("Repositories · pure business rules (src/lib)"),
  row(`Netlify Functions: ${F.scheduledJobs} scheduled jobs + ${F.serverFunctions - F.scheduledJobs} background workers`),
  row("Netlify Blobs (uploads) · Netlify Forms (enquiry copies)"),
  `└${"─".repeat(W)}┘`,
  "      │            │             │              │              │",
  "      ▼            ▼             ▼              ▼              ▼",
  " Neon Postgres   SumUp      Cloudflare R2     Instagram     Talents' calendars",
  ` (${F.databaseTables} tables)   (payments)  (Creative media)  (Graph, embeds) · Web Push · Claude`,
].join("\n");

function Section({ icon: Icon, title, children }: { icon: typeof Layers; title: string; children: ReactNode }) {
  return (
    <section className="page print-break p-12 max-w-5xl mx-auto">
      <h2 className="text-3xl font-bold text-gray-900 mb-6 flex items-center gap-3">
        <Icon className="h-8 w-8 text-gold" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto mb-8">
      <table className="w-full text-sm border">
        <thead className="bg-gray-100">
          <tr>
            {head.map((h) => (
              <th key={h} className="p-3 text-left font-semibold text-gray-900">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t align-top">
              {row.map((cell, j) => (
                <td key={j} className={`p-3 ${j === 0 ? "font-medium text-gray-900" : "text-gray-600"}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const FEATURES: { title: string; text: string }[] = [
  {
    title: "Talent management",
    text: "Roster and profiles with portfolios, approval of profile changes made in the portal, bookings with fees, commission and staff shares, fee approval for managers' changes, payouts and earnings, documents, tasks and reminders.",
  },
  {
    title: "Events and tickets",
    text: "Events, ticket types, online orders through SumUp, early access for members, downloadable tickets, cancellations and door sales.",
  },
  {
    title: "Membership and loyalty",
    text: "NFC cards and check-ins, VIP tiers and point rules, rewards and claims, referrals, paid memberships (V•PRIVILEGE: one yearly payment, no auto-renewal), founding members and personalised welcome letters.",
  },
  {
    title: "Point of sale",
    text: "Products, orders and stock; card payments through a SumUp card reader (Cloud API) or the SumUp app.",
  },
  {
    title: "VersaTalent Creative",
    text: "Packages and add-ons, production days and time slots, online booking and payment, enquiries and quotations, briefs, garments, model selection and matching, substitutions, crew and suppliers, proof galleries, revisions and final delivery, usage licences, refunds and costs, brand partnerships with prepaid credits. 50 tables; large media in Cloudflare R2.",
  },
  {
    title: "Central talent availability",
    text: "Every booking, event and Creative assignment writes to one schedule per talent (database triggers mirror the older tables): conflicts, holds during checkout, holidays requested in the portal, buffers and suspensions, and talents' own calendars read hourly.",
  },
  {
    title: "CRM",
    text: "Organisations, contacts, deals, activities, meetings with AI-drafted notes, website enquiries, KPI targets and monthly snapshots, prospecting campaigns and outreach; Sellbird replies arrive by webhook.",
  },
  {
    title: "Content and notifications",
    text: "Blog, newsletter, Instagram embeds and connected accounts' figures, home page photos; in-app notifications and Web Push with rules for who hears about what.",
  },
];

export default function ArchitecturePage() {
  return (
    <>
      <style jsx global>{`
        @media print {
          body {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print {
            display: none !important;
          }
          .print-break {
            page-break-before: always;
          }
          .page {
            page-break-inside: avoid;
          }
        }
        @page {
          size: A4;
          margin: 1cm;
        }
      `}</style>

      {/* Action bar, hidden in print */}
      <div className="no-print fixed top-0 left-0 right-0 bg-black text-white z-50 py-3 px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Image src="/images/versatalent-new-logo.png" alt="VersaTalent" width={500} height={500} className="h-8 w-auto invert" />
          <span className="font-semibold">System Architecture Document</span>
        </div>
        <div className="flex items-center gap-3">
          <Button onClick={() => window.print()} className="bg-gold hover:bg-gold/90 text-black">
            <Printer className="h-4 w-4 mr-2" />
            Print / Save as PDF
          </Button>
          <Button asChild variant="outline" className="border-white bg-transparent text-white hover:bg-white hover:text-black">
            <Link href="/admin">Back to Admin</Link>
          </Button>
        </div>
      </div>

      <div className="bg-white min-h-screen pt-16 print:pt-0">
        {/* Cover */}
        <section className="page min-h-screen flex flex-col justify-center items-center bg-black text-white p-12 print:min-h-[90vh]">
          <div className="text-center max-w-4xl">
            <Image src="/images/versatalent-new-logo.png" alt="VersaTalent" width={500} height={500} className="h-20 w-auto mx-auto mb-8 invert" />
            <h1 className="font-display text-6xl tracking-[0.14em] mb-4">VersaTalent Platform</h1>
            <p className="text-sm font-semibold uppercase tracking-[0.35em] text-gold mb-8">System architecture & technical overview</p>
            <div className="border-t border-white/20 pt-8 mt-8">
              <p className="text-white/60 mb-2">Version 3.0 | Updated {ARCHITECTURE_UPDATED}</p>
              <p className="text-white/60">For shareholders, investors and technical partners. Confidential.</p>
            </div>
            <div className="mt-16 grid grid-cols-2 sm:grid-cols-4 gap-6 text-center">
              {[
                { value: F.apiRoutes, label: `API routes (${F.apiHandlers} handlers)` },
                { value: F.databaseTables, label: "Database tables" },
                { value: F.pages, label: "Pages" },
                { value: F.unitTestFiles + F.e2eTestFiles, label: "Automated test files" },
              ].map((stat) => (
                <div key={stat.label} className="bg-charcoal border border-white/10 rounded-lg p-4">
                  <p className="text-3xl font-bold text-gold">{stat.value}</p>
                  <p className="text-sm text-white/60">{stat.label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <Section icon={CheckCircle2} title="What the platform does">
          <p className="text-lg text-gray-600 mb-8">
            VersaTalent Management Ltd is a talent agency in Leeds. One custom web platform runs both the public website and the
            agency&apos;s operations: talent management, events and experiences, VersaTalent Creative productions, central talent
            availability, and the CRM.
          </p>
          <Table
            head={["", ""]}
            rows={[
              ["API routes / handlers", `${F.apiRoutes} / ${F.apiHandlers}`],
              ["Pages", `${F.pages} (about 46 public)`],
              ["Database tables", `${F.databaseTables} (from ${F.migrations} migration files)`],
              ["Server functions", `${F.serverFunctions} on Netlify, ${F.scheduledJobs} of them scheduled`],
              ["Automated tests", `${F.unitTestFiles} unit test files, ${F.e2eTestFiles} end-to-end test files`],
              ["Framework", "Next.js 15 (App Router), React 18, TypeScript, Tailwind CSS"],
              ["Database", "Neon serverless PostgreSQL"],
              ["Hosting", "Netlify (@netlify/plugin-nextjs), built with Bun"],
              ["Payments", "SumUp: online checkouts, card reader, Tap to Pay"],
              ["Brand", "Bebas Neue headlines, Montserrat body; black, white, charcoal #1F1F1F, champagne gold #D4AF37"],
            ]}
          />
        </Section>

        <Section icon={Layers} title="System diagram">
          <div className="bg-black text-white p-6 rounded-lg font-mono text-xs overflow-x-auto">
            <pre className="whitespace-pre">{DIAGRAM}</pre>
          </div>
        </Section>

        <Section icon={Globe} title="The public website">
          <ul className="space-y-3 text-gray-600">
            <li>
              <strong className="text-gray-900">Home page:</strong> a dark, cinematic page. A one-time striped intro, a fixed
              viewfinder frame with the live UK time, the VERSATALENT wordmark and &ldquo;Unleash your potential&rdquo; over a moving
              strip of portfolio photos, a fanned photo stack, a statement that lights up on scroll, events, featured talents, the six
              business areas, &ldquo;Join the roster&rdquo;, Instagram, brand values, FAQ and a closing section.
            </li>
            <li>
              <strong className="text-gray-900">Home page photos</strong> come from active talents&apos; portfolios. Admins choose up
              to 12 and their order in Admin → Home page photos; otherwise the site picks them, featured talents first.
            </li>
            <li>
              <strong className="text-gray-900">Motion:</strong> headings and marked content fade in as they scroll into view;
              scroll-linked effects read a CSS variable; Lenis smooth scrolling. Only transform, opacity, filter and clip-path animate,
              and everything respects the visitor&apos;s reduced-motion setting.
            </li>
            <li>
              <strong className="text-gray-900">Other pages:</strong> about, talent directory and profiles, events and tickets,
              membership, join, for brands, blog, contact, privacy, and the VersaTalent Creative pages (while switched on).
            </li>
            <li>
              <strong className="text-gray-900">Enquiries:</strong> the contact, join, brand and booking forms send each enquiry to
              both Netlify Forms and the CRM (limited to 5 an hour per IP address).
            </li>
          </ul>
        </Section>

        <Section icon={Users} title="Signed-in areas">
          <Table
            head={["Area", "Who", "Sign-in"]}
            rows={[
              ["Admin (/admin)", "Admins, managers, road managers", "Team login, admin_session cookie"],
              ["Staff / POS (/staff)", "Venue staff", "Staff login, staff_session cookie"],
              ["Talent portal (/portal)", "Talents (artists)", "Talent login, talent_session cookie"],
              ["Creative account (/creative/account)", "Creative customers", "Password, creative_session cookie"],
              ["VIP pass (/vip/[id])", "VIP members", "No password: opened from the link on the member's own NFC card"],
              ["Account setup (/account/setup)", "New team members and talents", "One-time invite or reset link sets their password"],
            ]}
          />
        </Section>

        <Section icon={Camera} title="Feature areas">
          <div className="grid gap-4 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <div key={f.title} className="border rounded-lg p-4">
                <h3 className="font-semibold text-gray-900 mb-1">{f.title}</h3>
                <p className="text-sm text-gray-600">{f.text}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section icon={Database} title="API and database">
          <h3 className="text-xl font-semibold mb-4">
            API routes ({F.apiRoutes} routes, {F.apiHandlers} handlers)
          </h3>
          <Table
            head={["Area", "Routes"]}
            rows={[
              ["Admin: VersaTalent Creative", 89],
              ["Admin: everything else (availability, tickets, talent portal, team, messages, Instagram, settings, home page photos, VIP letters…)", 69],
              ["Staff, POS, NFC, VIP, membership, rewards, referrals, member account", 52],
              ["Creative customers: booking, paying, briefs, garments, account, waiting list", 40],
              ["Public: talents, events, tickets, blog, Instagram, newsletter, uploads, availability, keep-warm", 32],
              ["Talent portal", 27],
              ["CRM, including website enquiries", 26],
              ["Bookings, payouts (including Creative model pay), earnings, rates, tasks, documents and comp cards, calendar, users", 29],
              ["Webhooks (SumUp, Sellbird)", 3],
            ]}
          />
          <p className="text-xs text-gray-500 -mt-6 mb-8">The split by area is as of {ARCHITECTURE_UPDATED}; the totals stay current.</p>

          <h3 className="text-xl font-semibold mb-4">Database ({F.databaseTables} tables)</h3>
          <Table
            head={["Group", "Examples"]}
            rows={[
              ["People and access", "users, auth_tokens, login_attempts, audit_log"],
              ["Talents", "talents, talent_assignments, talent_profile_changes, artist_perks"],
              ["Bookings and money", "bookings, booking_fee_requests, booking_staff_shares"],
              ["Availability", "talent_schedule_entries, rules, settings, conflicts, history, talent_external_calendars"],
              ["Events and tickets", "events, ticket_types, ticket_orders, tickets, checkins"],
              ["Membership and loyalty", "nfc_cards, vip_profiles, vip_points_log, rewards, referrals, paid_memberships"],
              ["Point of sale", "products, pos_orders, inventory_movements"],
              ["VersaTalent Creative", "51 creative_* tables"],
              ["CRM", "organisations, contacts, deals, activities, meetings, prospect_*, kpi_*"],
              ["Content", "blog_posts, newsletter_subscribers, instagram_*"],
              ["Platform", "platform_settings, feature_flags, notifications, push_subscriptions"],
            ]}
          />
          <p className="text-sm text-gray-600">
            Money is stored in pence; schedule overlaps are prevented by a database constraint; settings changes and other sensitive
            actions are written to the audit log. The schema is built by {F.migrations} numbered SQL migration files.
          </p>
        </Section>

        <Section icon={Clock} title="Background jobs">
          <Table
            head={["Function", "When", "What"]}
            rows={[
              ["talent-reminders", "Hourly", "Day-before reminders, releases expired holds, announces new schedule conflicts, deletes old notifications; Creative checks, including telling the team when a session frees up on a day with a waiting list"],
              ["external-calendars (+ background)", "Hourly", "Reads talents' own calendars; off while its switch is off"],
              ["instagram-sync (+ background)", "Daily", "Collects connected Instagram accounts' figures"],
              ["points-expiry", "Daily", "Expires unused reward points and closes stale claims"],
              ["kpi-snapshots", "Daily", "Saves each month's agency KPIs"],
              ["meeting-notes-background", "On request", "Drafts meeting notes with Claude"],
              ["keep-warm", "Every 5 minutes", "Calls /api/warm so the site's server function stays ready after quiet spells; touches no database"],
            ]}
          />
        </Section>

        <Section icon={Plug} title="Third-party services">
          <Table
            head={["Service", "Used for"]}
            rows={[
              ["SumUp", "Online checkouts (tickets, memberships, card requests, Creative bookings), card reader and Tap to Pay. A payment is trusted only after fetching it from SumUp and checking status, amount and currency."],
              ["Neon", "PostgreSQL database"],
              ["Netlify", "Hosting, functions, Blobs (uploaded images and documents), Forms (enquiry copies)"],
              ["Cloudflare R2", "Private storage for Creative proofs and final files; 15-minute signed links"],
              ["Instagram", "Post embeds and connected accounts' figures; tokens encrypted at rest. Messages are never accessed."],
              ["NFC readers", "WebUSB / WebHID or the separate nfc-bridge-server at the till; phones can also tap cards"],
              ["Talents' calendars", "Private iCal links, fetched with a guarded fetcher"],
              ["Web Push", "Phone and browser notifications"],
              ["Anthropic Claude", "Drafting meeting notes from transcripts"],
              ["Sellbird", "Brand and agency outreach; a signed webhook keeps the CRM in step"],
            ]}
          />
          <p className="text-sm text-gray-600">No email service is connected: the site sends no automated email.</p>
        </Section>

        <Section icon={Shield} title="Security and permissions">
          <ul className="space-y-2 text-gray-600 mb-8">
            <li>• Sessions are signed tokens (HMAC-SHA256) in HTTP-only, SameSite=Lax cookies lasting 24 hours, one per area.</li>
            <li>• Passwords are hashed with bcrypt; failed sign-ins are throttled per email (5 in 15 minutes) and per IP address (20).</li>
            <li>• Card details never touch the platform: SumUp handles them.</li>
            <li>• Admin-only pages are guarded by their layout, and every API handler checks the permission it needs.</li>
            <li>• Managers and road managers only see the talents assigned to them.</li>
          </ul>
          <Table
            head={["Permission area", "Admin", "Manager", "Road manager"]}
            rows={[
              ["Dashboard, talents, events, bookings (view)", "✓", "✓", "✓"],
              ["Booking logistics, availability (view, edit)", "✓", "✓", "✓"],
              ["Booking changes, fees, client visibility", "✓", "✓ (fee changes need approval)", ""],
              ["Payouts to talents", "✓", "✓", ""],
              ["CRM and website enquiries", "✓", "✓ (no deleting)", ""],
              ["Creative: running productions", "✓", "✓", "Crew days only"],
              ["Creative: setup and finance", "✓", "", ""],
              ["Rates, team payouts, fee approval, team, portal, settings, venue and content", "✓", "", ""],
            ]}
          />
        </Section>

        <Section icon={SlidersHorizontal} title="Settings and feature switches">
          <p className="text-gray-600 mb-6">
            Admin → Platform settings edits values with defaults, limits and validation; a missing value falls back to its default.
            Feature switches turn whole features on; all start off and fail closed.
          </p>
          <Table
            head={["Switch", "Turns on"]}
            rows={[
              ["availability_central", "Admin Talent Availability and availability checks"],
              ["availability_portal", "Holiday and unavailability requests in the portal"],
              ["availability_external_calendars", "Talents' own calendars"],
              ["creative_admin", "Creative sections in the admin"],
              ["creative_public", "The /creative pages and menu item"],
              ["creative_booking", "Online booking and payment for Creative"],
              ["creative_partnerships", "Brand partnerships and prepaid credits"],
            ]}
          />
        </Section>

        <Section icon={CalendarClock} title="Testing and releases">
          <ul className="space-y-2 text-gray-600">
            <li>
              • <strong className="text-gray-900">{F.unitTestFiles} unit test files</strong> cover the business rules: pricing,
              permissions, schedules, licences, home photos and these figures.
            </li>
            <li>
              • <strong className="text-gray-900">{F.e2eTestFiles} end-to-end test files</strong> run Playwright against a built site
              and a temporary copy of the database, with stand-ins for SumUp, Instagram, R2, Web Push and calendars.
            </li>
            <li>• Netlify builds and deploys from Git; database migrations run separately, after a backup branch is made in Neon.</li>
          </ul>
        </Section>

        <Section icon={AlertTriangle} title="Known gaps before go-live">
          <ul className="space-y-2 text-gray-600">
            <li>• VersaTalent to confirm the Creative terms and the business address. (The R2 bucket and key were added and the £350 garment cover confirmed on 21 Dec 2026; Creative customers joined the CRM with migration 068.)</li>
            <li>• No automated email (a deliberate choice for now).</li>
          </ul>
        </Section>
      </div>
    </>
  );
}
