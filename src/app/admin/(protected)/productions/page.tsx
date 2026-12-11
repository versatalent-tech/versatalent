"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ClipboardList, Loader2 } from "lucide-react";
import { SimpleMainLayout } from "@/components/layout/SimpleMainLayout";
import { AdminBackLink } from "@/components/admin/AdminBackLink";
import { api, errorMessage } from "@/components/crm/shared";
import { Pill, londonDateTime, londonTime } from "@/components/creative/admin/shared";
import { GarmentPanel } from "@/components/creative/admin/GarmentPanel";
import { CREW_ROLES } from "@/lib/creative/running";
import { GARMENT_STATUS_LABELS, type GarmentStatus } from "@/lib/creative/garments";
import type { CrewDay } from "@/lib/db/repositories/creative-running";

/**
 * "My productions" (step 4e): the Creative days a team member is on as crew,
 * with the call sheet and the garments to handle. Road managers see nothing
 * else of Creative; the server checks every request.
 */
export default function MyProductionsPage() {
  const [days, setDays] = useState<CrewDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    api<CrewDay[]>("/api/admin/creative/my-days").then(setDays).catch((e) => setError(errorMessage(e)));
  }, []);

  return (
    <SimpleMainLayout>
      <section className="bg-gradient-to-br from-black via-gray-900 to-black pb-8 pt-10 md:pt-12">
        <div className="container mx-auto px-4">
          <AdminBackLink />
          <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-gold">VersaTalent Creative</p>
          <h1 className="text-3xl font-bold text-white md:text-4xl">My productions</h1>
          <p className="text-gray-300">The production days you’re on as crew: call sheets and garments.</p>
        </div>
      </section>
      <div className="min-h-[60vh] bg-gray-50 py-6">
        <div className="container mx-auto space-y-4 px-4">
          {error && <p role="alert" className="text-red-700">{error}</p>}
          {!days && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
          {days && days.length === 0 && <p className="rounded-lg border bg-white p-4 text-gray-600">You’re not on the crew of any upcoming production day.</p>}
          {days?.map((d) => (
            <section key={d.id} className="rounded-lg border bg-white p-4" aria-labelledby={`day-${d.id}`} data-testid="crew-day">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 id={`day-${d.id}`} className="text-lg font-semibold">{d.title}</h2>
                  <p className="text-sm text-gray-600">
                    {londonDateTime(d.startsAt)}–{londonTime(d.endsAt)} · {d.locationName ?? "Studio to be confirmed"} · you’re {CREW_ROLES[d.role as keyof typeof CREW_ROLES]?.toLowerCase() ?? d.role}
                  </p>
                </div>
                <Link href={`/admin/call-sheets/${d.id}`} className="inline-flex items-center gap-1 rounded border px-3 py-1.5 text-sm font-medium hover:border-gray-500">
                  <ClipboardList className="h-4 w-4" />Call sheet
                </Link>
              </div>
              {d.garments.length > 0 && (
                <div className="mt-3">
                  <h3 className="text-sm font-semibold">Garments</h3>
                  <ul className="mt-1 divide-y text-sm">
                    {d.garments.map((g) => (
                      <li key={g.bookingId} className="py-2">
                        <button
                          type="button"
                          className="flex w-full items-center justify-between gap-2 text-left"
                          aria-expanded={open === g.bookingId}
                          onClick={() => setOpen(open === g.bookingId ? null : g.bookingId)}
                        >
                          <span>{g.reference}{g.brand ? ` · ${g.brand}` : ""}</span>
                          <span className="flex items-center gap-2">
                            <Pill className="bg-gray-100 text-gray-800">{GARMENT_STATUS_LABELS[g.status as GarmentStatus]?.replace("Waiting for you to send them", "Waiting for the customer") ?? g.status}</Pill>
                            <ChevronDown className={`h-4 w-4 transition-transform ${open === g.bookingId ? "rotate-180" : ""}`} aria-hidden />
                          </span>
                        </button>
                        {open === g.bookingId && <GarmentPanel bookingId={g.bookingId} crew />}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ))}
        </div>
      </div>
    </SimpleMainLayout>
  );
}
