"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { api, errorMessage } from "@/components/crm/shared";
import { CreativeShell, DAY_STATUS_LABELS, DAY_STATUS_STYLES, FeatureOff, Pill, gbp, londonDateTime, pct, useCatalogue, useCreativeViewer } from "@/components/creative/admin/shared";
import type { ProductionDay } from "@/lib/db/repositories/creative-days";

/** Creative at a glance. Booking, payment and delivery figures join in later steps, once those exist. */
export default function CreativeOverviewPage() {
  const { data, error, off } = useCatalogue();
  const [days, setDays] = useState<ProductionDay[] | null>(null);
  const [dayError, setDayError] = useState<string | null>(null);

  useEffect(() => {
    if (off) return;
    const from = new Date().toISOString();
    const to = new Date(Date.now() + 120 * 24 * 60 * 60 * 1000).toISOString();
    api<ProductionDay[]>(`/api/admin/creative/days?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .then(setDays)
      .catch((err) => setDayError(errorMessage(err)));
  }, [off]);

  const viewer = useCreativeViewer();
  const published = data?.packages.filter((p) => p.status === "published").length ?? 0;
  const eligible = data?.models.filter((m) => m.profile?.eligible).length ?? 0;
  const addonWarnings = data?.addons.filter((a) => a.warning && a.status !== "archived").length ?? 0;

  return (
    <CreativeShell title="Overview" subtitle="From collection to campaign.">
      {off && <FeatureOff />}
      {(error || dayError) && <p role="alert" className="text-red-700">{error || dayError}</p>}
      {!data && !off && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {data && (
        <>
          {viewer?.setup ? (
            <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Published packages" value={`${published} of ${data.packages.filter((p) => p.status !== "archived").length}`} href="/admin/creative/packages" />
              <Stat label="Models set up for Creative" value={String(eligible)} href="/admin/creative/models" />
              <Stat label="Upcoming production days" value={days ? String(days.length) : "…"} href="/admin/creative/days" />
              <Stat label="Add-ons needing attention" value={String(addonWarnings)} href="/admin/creative/addons" />
            </div>
          ) : (
            <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Upcoming production days" value={days ? String(days.length) : "…"} href="/admin/creative/days" />
              <Stat label="Bookings" value="Open" href="/admin/creative/bookings" />
              <Stat label="Quotations" value="Open" href="/admin/creative/quotes" />
              <Stat label="Money owed" value="Open" href="/admin/creative/money-owed" />
            </div>
          )}
          {viewer?.money && <div className="mb-6 rounded-lg border bg-white p-4 text-sm text-gray-700">
            <p>
              Website pages: <strong>{data.flags.public ? "on" : "off"}</strong> · Online booking: <strong>{data.flags.booking ? "on" : "off"}</strong> · VAT:{" "}
              <strong>{data.defaults.vatRegistered ? "registered" : "not registered"}</strong> · Reservation payment: <strong>{pct(data.defaults.depositBp)}</strong> · Target margin:{" "}
              <strong>{pct(data.defaults.targetMarginBp)}</strong> (warning below {pct(data.defaults.warningMarginBp)}) · Default model rate:{" "}
              <strong>{gbp(data.defaults.hourlyPence)}/h</strong>, commission <strong>{pct(data.defaults.commissionBp)}</strong>.{" "}
              <Link href="/admin/platform-settings" className="underline">Change in Platform settings</Link>
            </p>
          </div>}
          <h2 className="mb-3 text-lg font-semibold">Next production days</h2>
          {days && days.length === 0 && <p className="rounded-lg border bg-white p-4 text-gray-600">None planned in the next four months.</p>}
          <ul className="space-y-2">
            {days?.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3">
                <Link href={`/admin/creative/days/${d.id}`} className="font-medium hover:underline">{d.title}</Link>
                <span className="text-sm text-gray-600">{londonDateTime(d.startsAt)} · {d.modelCount} models · {d.sessionCount} sessions</span>
                <Pill className={DAY_STATUS_STYLES[d.status]}>{DAY_STATUS_LABELS[d.status]}</Pill>
              </li>
            ))}
          </ul>
        </>
      )}
    </CreativeShell>
  );
}

function Stat({ label, value, href }: { label: string; value: string; href: string }) {
  return (
    <Link href={href} className="rounded-lg border bg-white p-4 hover:border-gray-400">
      <div className="text-2xl font-bold">{value}</div>
      <div className="text-sm text-gray-600">{label}</div>
    </Link>
  );
}
