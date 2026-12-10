"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/components/crm/shared";
import { DayForm } from "@/components/creative/admin/DayForm";
import { CreativeShell, DAY_STATUS_LABELS, DAY_STATUS_STYLES, FeatureOff, Pill, londonDateTime, londonTime, useCatalogue } from "@/components/creative/admin/shared";
import type { ProductionDay } from "@/lib/db/repositories/creative-days";

const DAY_MS = 24 * 60 * 60 * 1000;

export default function CreativeDaysPage() {
  const router = useRouter();
  const { data, error: catalogueError, off } = useCatalogue();
  const [days, setDays] = useState<ProductionDay[] | null>(null);
  const [past, setPast] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const now = Date.now();
    const from = new Date(past ? now - 365 * DAY_MS : now - DAY_MS).toISOString();
    const to = new Date(past ? now : now + 395 * DAY_MS).toISOString();
    try {
      const list = await api<ProductionDay[]>(`/api/admin/creative/days?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
      setDays(past ? list.reverse() : list);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [past]);

  useEffect(() => {
    if (!off) load();
  }, [load, off]);

  return (
    <CreativeShell
      title="Production days"
      subtitle="Days customers can book sessions on. Only opened and published days appear on the website."
      actions={data && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" />New production day</Button>}
    >
      {off && <FeatureOff />}
      {(error || catalogueError) && <p role="alert" className="text-red-700">{error || catalogueError}</p>}
      {!off && (
        <div className="mb-4 flex gap-2" role="tablist" aria-label="Which days">
          <Button size="sm" variant={past ? "outline" : "default"} role="tab" aria-selected={!past} onClick={() => setPast(false)}>Upcoming</Button>
          <Button size="sm" variant={past ? "default" : "outline"} role="tab" aria-selected={past} onClick={() => setPast(true)}>Past year</Button>
        </div>
      )}
      {!off && !days && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {days && days.length === 0 && <p className="rounded-lg border bg-white p-6 text-gray-600">No production days {past ? "in the past year" : "planned yet"}.</p>}
      {days && days.length > 0 && (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="p-3">Day</th>
                <th className="p-3">When</th>
                <th className="p-3">Studio</th>
                <th className="p-3">Sessions</th>
                <th className="p-3">Models</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.id} className="border-t hover:bg-gray-50">
                  <td className="p-3">
                    <Link href={`/admin/creative/days/${d.id}`} className="font-medium underline-offset-2 hover:underline">{d.title}</Link>
                    {d.theme && <div className="text-xs text-gray-500">{d.theme}</div>}
                  </td>
                  <td className="p-3 whitespace-nowrap">{londonDateTime(d.startsAt)}–{londonTime(d.endsAt)}</td>
                  <td className="p-3">{d.locationName ?? "—"}</td>
                  <td className="p-3">{d.sessionCount}</td>
                  <td className="p-3">{d.modelCount}</td>
                  <td className="p-3">
                    <Pill className={DAY_STATUS_STYLES[d.status]}>{DAY_STATUS_LABELS[d.status]}</Pill>
                    {d.published && <span className="ml-1 text-xs text-green-700">on the website</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <DayForm day={null} open={open} data={data} onOpenChange={setOpen} onSaved={(id) => router.push(`/admin/creative/days/${id}`)} />}
    </CreativeShell>
  );
}
