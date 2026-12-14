"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, CalendarDays, Handshake, FileText, Globe, Inbox, PoundSterling, LayoutDashboard, MapPin, Package, PlusSquare, Users, Ticket, UserRound } from "lucide-react";
import { SimpleMainLayout } from "@/components/layout/SimpleMainLayout";
import { AdminBackLink } from "@/components/admin/AdminBackLink";
import { api, errorMessage } from "@/components/crm/shared";
import type { CreativeAddon, CreativeLocation, CreativeModel, CreativePackage, CreativeSupplier } from "@/lib/db/repositories/creative-catalogue";

const TABS: { href: string; label: string; icon: typeof CalendarDays; setup?: true; partnerships?: true }[] = [
  { href: "/admin/creative", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/creative/days", label: "Production days", icon: CalendarDays },
  { href: "/admin/creative/packages", label: "Packages", icon: Package, setup: true },
  { href: "/admin/creative/addons", label: "Add-ons", icon: PlusSquare, setup: true },
  { href: "/admin/creative/models", label: "Models", icon: Users, setup: true },
  { href: "/admin/creative/places", label: "Studios & suppliers", icon: MapPin, setup: true },
  { href: "/admin/creative/bookings", label: "Bookings", icon: Ticket },
  { href: "/admin/creative/money-owed", label: "Money owed", icon: PoundSterling },
  { href: "/admin/creative/customers", label: "Customers", icon: UserRound },
  { href: "/admin/creative/enquiries", label: "Enquiries", icon: Inbox },
  { href: "/admin/creative/quotes", label: "Quotations", icon: FileText },
  { href: "/admin/creative/partnerships", label: "Partnerships", icon: Handshake, partnerships: true },
  { href: "/admin/creative/reports", label: "Reports", icon: BarChart3 },
  { href: "/admin/creative/website", label: "Website", icon: Globe, setup: true },
];

export interface CreativeViewer {
  role: string;
  /** Catalogue, website and day setup (admins) */
  setup: boolean;
  /** Refunds, costs, margins and model pay (admins) */
  money: boolean;
  /** Brand partnerships: admins, while the switch is on */
  partnerships?: boolean;
}

let viewerCache: Promise<CreativeViewer | null> | null = null;

/** What the signed-in team member may do in Creative; null while loading. The server checks every request regardless. */
export function useCreativeViewer(): CreativeViewer | null {
  const [viewer, setViewer] = useState<CreativeViewer | null>(null);
  useEffect(() => {
    viewerCache ??= api<CreativeViewer>("/api/admin/creative/viewer").catch(() => null);
    viewerCache.then(setViewer);
  }, []);
  return viewer;
}

/** Page frame for VersaTalent Creative admin: header, title, actions and section tabs */
export function CreativeShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const viewer = useCreativeViewer();
  const tabs = TABS.filter((t) => (!t.setup || viewer?.setup) && (!t.partnerships || viewer?.partnerships));
  const isActive = (href: string) => (href === "/admin/creative" ? pathname === href : pathname.startsWith(href));
  return (
    <SimpleMainLayout>
      <section className="bg-gradient-to-br from-black via-gray-900 to-black pt-10 md:pt-12">
        <div className="container mx-auto px-4">
          <AdminBackLink />
          <div className="flex flex-col gap-4 pb-6 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-gold">VersaTalent Creative</p>
              <h1 className="mb-1 text-3xl font-bold text-white md:text-4xl">{title}</h1>
              {subtitle && <div className="text-gray-300">{subtitle}</div>}
            </div>
            {actions && <div className="flex flex-shrink-0 flex-wrap gap-2">{actions}</div>}
          </div>
          <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Creative sections">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={isActive(tab.href) ? "page" : undefined}
                  className={`flex items-center gap-2 whitespace-nowrap rounded-t-md px-4 py-2 text-sm font-medium transition-colors ${
                    isActive(tab.href) ? "bg-gray-50 text-black" : "text-gray-300 hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </section>
      <div className="min-h-[60vh] bg-gray-50 py-6">
        <div className="container mx-auto px-4">{children}</div>
      </div>
    </SimpleMainLayout>
  );
}

export interface CatalogueData {
  packages: CreativePackage[];
  addons: (CreativeAddon & { warning: string | null })[];
  locations: CreativeLocation[];
  suppliers: CreativeSupplier[];
  models: CreativeModel[];
  defaults: {
    hourlyPence: number;
    commissionBp: number;
    usagePence: number;
    depositBp: number;
    targetMarginBp: number;
    warningMarginBp: number;
    vatRegistered: boolean;
  };
  flags: { public: boolean; booking: boolean };
}

/** The whole catalogue, with a reload; `off` when Creative admin is switched off */
export function useCatalogue() {
  const [data, setData] = useState<CatalogueData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState(false);
  const load = useCallback(async () => {
    try {
      setData(await api<CatalogueData>("/api/admin/creative/catalogue"));
      setError(null);
    } catch (err) {
      const message = errorMessage(err);
      if (/not switched on/.test(message)) setOff(true);
      else setError(message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, off, reload: load };
}

export function FeatureOff() {
  return (
    <div className="rounded-lg border bg-white p-6 text-sm text-gray-700">
      VersaTalent Creative is switched off. Turn on <strong>Creative administration</strong> in{" "}
      <Link href="/admin/platform-settings" className="underline">
        Platform settings
      </Link>
      .
    </div>
  );
}

// Money and percentages: stored as pence and basis points, edited as pounds and percent

export function gbp(pence: number | null | undefined, opts: { whole?: boolean } = {}): string {
  if (pence === null || pence === undefined) return "—";
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: opts.whole && pence % 100 === 0 ? 0 : 2,
  }).format(pence / 100);
}

export const pct = (bp: number | null | undefined) => (bp === null || bp === undefined ? "—" : `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 1)}%`);

export const poundsText = (pence: number | null | undefined) => (pence === null || pence === undefined ? "" : (pence / 100).toFixed(2));
export const percentText = (bp: number | null | undefined) => (bp === null || bp === undefined ? "" : String(bp / 100));

/** "" → null; otherwise pence (throws on nonsense so the form can say so) */
export function toPence(text: string, label: string): number | null {
  const t = text.trim().replace(/^£/, "").replace(/,/g, "");
  if (t === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) throw new Error(`${label}: enter an amount like 299 or 299.50`);
  return Math.round(Number(t) * 100);
}

export function toBp(text: string, label: string): number | null {
  const t = text.trim().replace(/%$/, "");
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error(`${label}: enter a percentage from 0 to 100`);
  return Math.round(n * 100);
}

export function toInt(text: string, label: string, { min = 0, max = 100000 } = {}): number | null {
  const t = text.trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label}: enter a whole number from ${min} to ${max}`);
  return n;
}

export const METHOD_LABELS: Record<string, string> = { in_person: "Attend in person", remote: "Remote", private: "Private" };

export const DAY_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  open: "Taking reservations",
  confirmed: "Confirmed",
  closed: "Booking closed",
  postponed: "Postponed",
  cancelled: "Cancelled",
  completed: "Completed",
};

export const DAY_STATUS_STYLES: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  open: "bg-blue-100 text-blue-800",
  confirmed: "bg-green-100 text-green-800",
  closed: "bg-amber-100 text-amber-800",
  postponed: "bg-orange-100 text-orange-800",
  cancelled: "bg-red-100 text-red-800",
  completed: "bg-gray-200 text-gray-800",
};

export const MARGIN_STYLES: Record<string, string> = {
  on_target: "text-green-700",
  below_target: "text-amber-700",
  below_warning: "text-red-700",
  no_revenue: "text-gray-500",
};

export function Pill({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${className}`}>{children}</span>;
}

export function ToConfirm() {
  return <Pill className="bg-amber-50 text-amber-800 ring-1 ring-amber-200">to confirm</Pill>;
}

export const londonDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const londonTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });

export const londonDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" });

export function CheckboxRow({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="h-4 w-4" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function ChoiceChips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T[];
  onChange: (v: T[]) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={`rounded-full border px-3 py-1 text-sm ${on ? "border-gold bg-gold/15 text-black" : "border-gray-200 text-gray-600 hover:border-gray-400"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
