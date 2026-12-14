"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarPlus, ChevronLeft, ChevronRight, Download, Loader2, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { SimpleMainLayout } from "@/components/layout/SimpleMainLayout";
import { AdminBackLink } from "@/components/admin/AdminBackLink";
import { api, errorMessage, selectClass } from "@/components/crm/shared";
import { AddEntryDialog, EntryDialog } from "@/components/availability/EntryDialogs";
import { OwnCalendarPanel, RulesPanel, TalentSettingsDialog } from "@/components/availability/TalentPanels";
import {
  type AdminScheduleEntry,
  type AvailabilityData,
  STATE_STYLES,
  SOURCE_LABELS,
  StateLegend,
  buffersLabel,
  categoryLabel,
  dayLabel,
  entryStyle,
  statusLabel,
  timeLabel,
  whenLabel,
} from "@/components/availability/shared";
import type { PendingRule } from "@/lib/db/repositories/schedule";
import { DAY_STATE_LABELS, periodState, type ScheduleEntryLike, type TalentScheduleData } from "@/lib/availability/model";
import { addDays, londonDayRange, londonDayStart, londonParts } from "@/lib/time/london";

type View = "day" | "week" | "month";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function ruleSummary(r: { weekdays: number[]; startTime: string | null; endTime: string | null; validFrom: string; validUntil: string | null }): string {
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => r.weekdays.includes(d)).map((d) => DAYS[d]).join(", ");
  return `every ${days}, ${r.startTime ? `${r.startTime}–${r.endTime}` : "all day"}, from ${dayLabel(r.validFrom, true)}${r.validUntil ? ` to ${dayLabel(r.validUntil, true)}` : ""}`;
}
type Tab = "roster" | "talent" | "conflicts" | "review";

const todayLondon = () => londonParts(new Date()).date;

function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function datesFor(view: View, cursor: string): string[] {
  if (view === "day") return [cursor];
  if (view === "week") {
    const monday = addDays(cursor, -((weekday(cursor) + 6) % 7));
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }
  const first = `${cursor.slice(0, 7)}-01`;
  const out: string[] = [];
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) out.push(d);
  return out;
}

function step(view: View, cursor: string, direction: 1 | -1): string {
  if (view === "day") return addDays(cursor, direction);
  if (view === "week") return addDays(cursor, 7 * direction);
  const [y, m] = cursor.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1 + direction, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function toModel(e: AdminScheduleEntry): ScheduleEntryLike {
  return {
    id: e.id,
    talentId: e.talentId,
    start: new Date(e.startsAt),
    end: new Date(e.endsAt),
    category: e.category,
    status: e.status,
    holdExpiresAt: e.holdExpiresAt ? new Date(e.holdExpiresAt) : null,
    prepMinutes: e.prepMinutes,
    travelBeforeMinutes: e.travelBeforeMinutes,
    travelAfterMinutes: e.travelAfterMinutes,
    parentEntryId: e.parentEntryId,
  };
}

/** Entries that touch a London day */
function entriesOn(entries: AdminScheduleEntry[], date: string): AdminScheduleEntry[] {
  const day = londonDayRange(date, date);
  return entries.filter((e) => new Date(e.startsAt) < day.end && new Date(e.endsAt) > day.start);
}

export default function TalentAvailabilityPage() {
  const [tab, setTab] = useState<Tab>("roster");
  const [view, setView] = useState<View>("week");
  const [cursor, setCursor] = useState(todayLondon);
  const [talentId, setTalentId] = useState<string>("");
  const [data, setData] = useState<AvailabilityData | null>(null);
  const [featureOff, setFeatureOff] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addDefaults, setAddDefaults] = useState<{ talentIds: string[]; date: string }>({ talentIds: [], date: todayLondon() });
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<{ id: string; name: string } | null>(null);

  // Links from notifications open a tab (and a talent): ?tab=conflicts, ?tab=talent&talent=…
  useEffect(() => {
    const params = new URLSearchParams(globalThis.location?.search ?? "");
    const requested = params.get("tab");
    if (requested === "roster" || requested === "talent" || requested === "conflicts" || requested === "review") setTab(requested);
    const talent = params.get("talent");
    if (talent && /^[0-9a-f-]{36}$/i.test(talent)) setTalentId(talent);
  }, []);

  const dates = useMemo(() => datesFor(view, cursor), [view, cursor]);
  const window = useMemo(
    () => ({ from: londonDayStart(dates[0]).toISOString(), to: londonDayStart(addDays(dates[dates.length - 1], 1)).toISOString() }),
    [dates]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/availability?from=${encodeURIComponent(window.from)}&to=${encodeURIComponent(window.to)}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (response.status === 404 && body.code === "FEATURE_OFF") {
        setFeatureOff(true);
        return;
      }
      if (!response.ok || body.success === false) throw new Error(body.error || "Failed to load");
      setFeatureOff(false);
      setData(body.data);
      setTalentId((current) => current || body.data.talents[0]?.id || "");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [window]);

  useEffect(() => {
    load();
  }, [load]);

  const scheduleData = useMemo(() => {
    const map = new Map<string, TalentScheduleData>();
    if (!data) return map;
    for (const t of data.talents) {
      map.set(t.id, {
        talentId: t.id,
        suspended: data.settings.some((s) => s.talentId === t.id && s.suspended),
        entries: data.entries.filter((e) => e.talentId === t.id).map(toModel),
        rules: data.rules.filter((r) => r.talentId === t.id),
      });
    }
    return map;
  }, [data]);

  const now = new Date();
  const canEdit = data?.permissions.edit ?? false;
  const canManage = data?.permissions.manage ?? false;
  const talentName = (id: string) => data?.talents.find((t) => t.id === id)?.name ?? "";

  const openAdd = (talentIds: string[], date: string) => {
    setAddDefaults({ talentIds, date });
    setAddOpen(true);
  };
  const showTalent = (id: string, date?: string) => {
    setTalentId(id);
    if (date) setCursor(date);
    setTab("talent");
  };

  const rangeTitle =
    view === "day" ? dayLabel(dates[0], true) : view === "week" ? `${dayLabel(dates[0])} – ${dayLabel(dates[6], true)}` : dayLabel(dates[0], true).replace(/^\w+ 1 /, "");

  return (
    <SimpleMainLayout>
      <section className="bg-gradient-to-br from-black via-gray-900 to-black py-10 md:py-12">
        <div className="container mx-auto px-4">
          <AdminBackLink />
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <h1 className="mb-1 text-3xl font-bold text-white md:text-4xl">
                Talent <span className="text-gold">Availability</span>
              </h1>
              <p className="text-gray-300">One schedule for every talent: bookings, events, holidays and blocks, with preparation and travel time.</p>
            </div>
            {!featureOff && (
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white hover:text-black">
                  <a href={`/api/admin/availability/export?from=${encodeURIComponent(window.from)}&to=${encodeURIComponent(window.to)}`}>
                    <Download className="mr-2 h-4 w-4" />
                    Export CSV
                  </a>
                </Button>
                {canEdit && (
                  <Button onClick={() => openAdd(tab === "talent" && talentId ? [talentId] : [], dates[0] < todayLondon() ? todayLondon() : dates[0])}>
                    <CalendarPlus className="mr-2 h-4 w-4" />
                    Add to schedule
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="container mx-auto space-y-4 px-4 py-6">
        {featureOff ? (
          <p className="rounded border border-amber-200 bg-amber-50 p-4 text-sm">
            Talent Availability isn&apos;t switched on yet. An admin can switch it on in{" "}
            <Link href="/admin/platform-settings" className="underline">
              Platform settings
            </Link>
            .
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b" role="tablist" aria-label="Views">
              {(
                [
                  ["roster", "Roster"],
                  ["talent", "Model calendar"],
                  ["conflicts", `Conflicts${data?.openConflicts ? ` (${data.openConflicts})` : ""}`],
                  ["review", "To review"],
                ] as [Tab, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === key ? "border-gold text-black" : "border-transparent text-gray-500 hover:text-black"}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {(tab === "roster" || tab === "talent") && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setCursor(step(view, cursor, -1))} aria-label="Previous">
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="sm" onClick={() => setCursor(todayLondon())}>
                  Today
                </Button>
                <Button variant="outline" size="sm" onClick={() => setCursor(step(view, cursor, 1))} aria-label="Next">
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <h2 className="mx-2 text-lg font-semibold" aria-live="polite">
                  {rangeTitle}
                </h2>
                <div className="ml-auto flex gap-1" role="group" aria-label="Range">
                  {(["day", "week", "month"] as View[]).map((v) => (
                    <Button key={v} size="sm" variant={view === v ? "default" : "outline"} aria-pressed={view === v} onClick={() => setView(v)}>
                      {v[0].toUpperCase() + v.slice(1)}
                    </Button>
                  ))}
                </div>
                {loading && <Loader2 className="h-4 w-4 animate-spin text-gray-400" aria-label="Loading" />}
              </div>
            )}

            {error && <p className="text-sm text-red-700" role="alert">{error}</p>}

            {data && tab === "roster" && (
              <>
                <StateLegend />
                {view === "day" ? (
                  <RosterDay
                    date={dates[0]}
                    data={data}
                    schedule={scheduleData}
                    now={now}
                    onOpenEntry={setOpenEntry}
                    onShowTalent={(id) => showTalent(id)}
                  />
                ) : (
                  <RosterGrid dates={dates} data={data} schedule={scheduleData} now={now} onShowTalent={showTalent} />
                )}
              </>
            )}

            {data && tab === "talent" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="text-sm">
                    <span className="mb-1 block font-medium">Talent</span>
                    <select className={`${selectClass} min-w-56`} value={talentId} onChange={(e) => setTalentId(e.target.value)}>
                      {data.talents.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                          {t.isActive ? "" : " (inactive)"}
                        </option>
                      ))}
                    </select>
                  </label>
                  {canManage && talentId && (
                    <Button variant="outline" size="sm" onClick={() => setSettingsFor({ id: talentId, name: talentName(talentId) })}>
                      <Settings2 className="mr-2 h-4 w-4" />
                      Buffers & suspension
                    </Button>
                  )}
                  {data.settings.find((s) => s.talentId === talentId)?.suspended && (
                    <span className="rounded border border-gray-400 bg-gray-200 px-2 py-1 text-xs font-medium">Suspended from new bookings</span>
                  )}
                </div>
                {talentId && (
                  <>
                    <TalentCalendar
                      dates={dates}
                      entries={data.entries.filter((e) => e.talentId === talentId)}
                      schedule={scheduleData.get(talentId)}
                      now={now}
                      canEdit={canEdit}
                      onOpenEntry={setOpenEntry}
                      onAdd={(date) => openAdd([talentId], date)}
                    />
                    <RulesPanel talentId={talentId} rules={data.rules} canEdit={canEdit} canManage={canManage} today={todayLondon()} onChanged={load} />
                    <OwnCalendarPanel talentId={talentId} canEdit={canEdit} canManage={canManage} onChanged={load} />
                  </>
                )}
              </div>
            )}

            {tab === "conflicts" && <ConflictsPanel canManage={canManage} onOpenEntry={setOpenEntry} onChanged={load} />}
            {tab === "review" && <ReviewPanel canManage={canManage} onOpenEntry={setOpenEntry} onChanged={load} />}
          </>
        )}
      </div>

      {data && (
        <AddEntryDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          talents={data.talents.filter((t) => t.isActive)}
          defaultTalentIds={addDefaults.talentIds}
          defaultDate={addDefaults.date}
          onSaved={load}
        />
      )}
      <EntryDialog entryId={openEntry} onOpenChange={(open) => !open && setOpenEntry(null)} canEdit={canEdit} canManage={canManage} onChanged={load} />
      <TalentSettingsDialog
        talent={settingsFor}
        settings={data?.settings.find((s) => s.talentId === settingsFor?.id) ?? null}
        onOpenChange={(open) => !open && setSettingsFor(null)}
        onSaved={load}
      />
    </SimpleMainLayout>
  );
}

function RosterGrid({
  dates,
  data,
  schedule,
  now,
  onShowTalent,
}: {
  dates: string[];
  data: AvailabilityData;
  schedule: Map<string, TalentScheduleData>;
  now: Date;
  onShowTalent: (id: string, date: string) => void;
}) {
  if (data.talents.length === 0) return <p className="text-sm text-gray-500">No talents to show.</p>;
  const today = todayLondon();
  return (
    <div className="overflow-x-auto rounded-lg border bg-white">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Availability by talent and day</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 bg-white p-2 text-left font-medium">
              Talent
            </th>
            {dates.map((d) => (
              <th key={d} scope="col" className={`min-w-10 p-1 text-center text-xs font-medium ${d === today ? "text-gold" : "text-gray-600"}`}>
                {dates.length > 7 ? (
                  <>
                    <span className="block">{dayLabel(d).slice(0, 2)}</span>
                    {Number(d.slice(8))}
                  </>
                ) : (
                  dayLabel(d)
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.talents.map((t) => {
            const talentSchedule = schedule.get(t.id);
            return (
              <tr key={t.id} className="border-t">
                <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-white p-2 text-left font-medium">
                  <button className="hover:text-gold hover:underline" onClick={() => onShowTalent(t.id, dates[0])}>
                    {t.name}
                  </button>
                </th>
                {dates.map((d) => {
                  const { state } = talentSchedule ? periodState(talentSchedule, londonDayRange(d, d), now) : { state: "available" as const };
                  const label = `${t.name}, ${dayLabel(d, true)}: ${DAY_STATE_LABELS[state]}`;
                  return (
                    <td key={d} className="p-0.5">
                      <button
                        className={`flex h-8 w-full min-w-9 items-center justify-center rounded border text-xs font-bold ${STATE_STYLES[state].cell}`}
                        aria-label={label}
                        title={label}
                        onClick={() => onShowTalent(t.id, d)}
                      >
                        {STATE_STYLES[state].short}
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function EntryChip({ entry, onOpen }: { entry: AdminScheduleEntry; onOpen: (id: string) => void }) {
  return (
    <button onClick={() => onOpen(entry.id)} className={`w-full rounded border px-2 py-1 text-left text-xs ${entryStyle(entry)}`}>
      <span className="font-medium">
        {entry.allDay ? "All day" : `${timeLabel(entry.startsAt)}–${timeLabel(entry.endsAt)}`} · {categoryLabel(entry.category)}
      </span>{" "}
      <span>({statusLabel(entry.status).toLowerCase()})</span>
      {entry.title && <span className="block truncate">{entry.title}</span>}
      {buffersLabel(entry) && <span className="block opacity-80">{buffersLabel(entry)}</span>}
      {entry.needsReview && (
        <span className="mt-0.5 flex items-center gap-1 font-medium">
          <AlertTriangle className="h-3 w-3" aria-hidden /> Needs review
        </span>
      )}
      {entry.isEmergency && <span className="mt-0.5 block font-bold">Can&apos;t make it (reported)</span>}
      {entry.talentResponse && <span className="mt-0.5 block font-medium">{entry.talentResponse === "accepted" ? "Talent: available" : "Talent: not available"}</span>}
    </button>
  );
}

function RosterDay({
  date,
  data,
  schedule,
  now,
  onOpenEntry,
  onShowTalent,
}: {
  date: string;
  data: AvailabilityData;
  schedule: Map<string, TalentScheduleData>;
  now: Date;
  onOpenEntry: (id: string) => void;
  onShowTalent: (id: string) => void;
}) {
  return (
    <div className="divide-y rounded-lg border bg-white">
      {data.talents.map((t) => {
        const talentSchedule = schedule.get(t.id);
        const { state } = talentSchedule ? periodState(talentSchedule, londonDayRange(date, date), now) : { state: "available" as const };
        const entries = entriesOn(
          data.entries.filter((e) => e.talentId === t.id && e.parentEntryId === null),
          date
        );
        return (
          <div key={t.id} className="grid gap-2 p-3 md:grid-cols-[14rem_1fr]">
            <div className="flex items-center gap-2">
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded border text-xs font-bold ${STATE_STYLES[state].cell}`} aria-hidden>
                {STATE_STYLES[state].short}
              </span>
              <button className="font-medium hover:text-gold hover:underline" onClick={() => onShowTalent(t.id)}>
                {t.name}
              </button>
              <span className="text-xs text-gray-500">{DAY_STATE_LABELS[state]}</span>
            </div>
            <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
              {entries.length === 0 ? <span className="text-sm text-gray-400">Nothing scheduled</span> : entries.map((e) => <EntryChip key={e.id} entry={e} onOpen={onOpenEntry} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TalentCalendar({
  dates,
  entries,
  schedule,
  now,
  canEdit,
  onOpenEntry,
  onAdd,
}: {
  dates: string[];
  entries: AdminScheduleEntry[];
  schedule: TalentScheduleData | undefined;
  now: Date;
  canEdit: boolean;
  onOpenEntry: (id: string) => void;
  onAdd: (date: string) => void;
}) {
  return (
    <div className="divide-y rounded-lg border bg-white">
      {dates.map((d) => {
        const { state } = schedule ? periodState(schedule, londonDayRange(d, d), now) : { state: "available" as const };
        const onDay = entriesOn(entries, d);
        return (
          <div key={d} className="grid gap-2 p-3 md:grid-cols-[12rem_1fr_auto]">
            <div className="flex items-center gap-2">
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded border text-xs font-bold ${STATE_STYLES[state].cell}`} aria-hidden>
                {STATE_STYLES[state].short}
              </span>
              <span className="font-medium">{dayLabel(d)}</span>
              <span className="text-xs text-gray-500">{DAY_STATE_LABELS[state]}</span>
            </div>
            <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
              {onDay.length === 0 ? <span className="text-sm text-gray-400">—</span> : onDay.map((e) => <EntryChip key={e.id} entry={e} onOpen={onOpenEntry} />)}
            </div>
            {canEdit && (
              <Button size="sm" variant="ghost" onClick={() => onAdd(d)} aria-label={`Add on ${dayLabel(d, true)}`}>
                <CalendarPlus className="h-4 w-4" />
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface Conflict {
  id: string;
  talentName: string;
  kind: "double_booking" | "unavailable_vs_work";
  status: "open" | "resolved" | "dismissed";
  resolution: string | null;
  detectedAt: string;
  entry: AdminScheduleEntry;
  other: AdminScheduleEntry;
}

function ConflictsPanel({ canManage, onOpenEntry, onChanged }: { canManage: boolean; onOpenEntry: (id: string) => void; onChanged: () => void }) {
  const [status, setStatus] = useState<"open" | "closed">("open");
  const [items, setItems] = useState<Conflict[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<Conflict[]>(`/api/admin/availability/conflicts?status=${status}`).then(setItems).catch((err) => setError(errorMessage(err)));
  }, [status]);
  useEffect(load, [load]);

  const close = async (id: string, next: "resolved" | "dismissed") => {
    setError(null);
    try {
      await api(`/api/admin/availability/conflicts/${id}`, { method: "PATCH", json: { status: next, resolution: notes[id] ?? "" } });
      load();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2" role="group" aria-label="Which conflicts">
        <Button size="sm" variant={status === "open" ? "default" : "outline"} aria-pressed={status === "open"} onClick={() => setStatus("open")}>
          Open
        </Button>
        <Button size="sm" variant={status === "closed" ? "default" : "outline"} aria-pressed={status === "closed"} onClick={() => setStatus("closed")}>
          Resolved
        </Button>
      </div>
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      {items === null ? (
        <Loader2 className="h-5 w-5 animate-spin text-gray-400" aria-label="Loading" />
      ) : items.length === 0 ? (
        <p className="text-sm text-gray-500">{status === "open" ? "No conflicts. Every talent's schedule is clear." : "Nothing resolved yet."}</p>
      ) : (
        items.map((c) => (
          <article key={c.id} className="space-y-2 rounded-lg border border-red-200 bg-white p-4">
            <h3 className="font-semibold">
              {c.talentName}: {c.kind === "double_booking" ? "double booking" : "unavailable during work"}
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {[c.entry, c.other].map((e) => (
                <button key={e.id} onClick={() => onOpenEntry(e.id)} className={`rounded border p-2 text-left text-sm ${entryStyle(e)}`}>
                  <strong>{categoryLabel(e.category)}</strong> ({statusLabel(e.status).toLowerCase()}){e.title ? `: ${e.title}` : ""}
                  <span className="block text-xs">{whenLabel(e)}</span>
                  <span className="block text-xs">From: {SOURCE_LABELS[e.sourceType] ?? e.sourceType}</span>
                </button>
              ))}
            </div>
            {c.status === "open" ? (
              canManage ? (
                <div className="space-y-2">
                  <Textarea
                    rows={2}
                    placeholder="What was agreed: rescheduled, replacement talent, cancelled and refunded…"
                    aria-label="Resolution"
                    value={notes[c.id] ?? ""}
                    onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })}
                  />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => close(c.id, "resolved")}>
                      Mark resolved
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => close(c.id, "dismissed")}>
                      Dismiss
                    </Button>
                  </div>
                  <p className="text-xs text-gray-500">Moving or cancelling one of the entries clears the conflict by itself.</p>
                </div>
              ) : (
                <p className="text-xs text-gray-500">An admin resolves conflicts.</p>
              )
            ) : (
              <p className="text-sm">
                <strong>{c.status === "resolved" ? "Resolved" : "Dismissed"}:</strong> {c.resolution}
              </p>
            )}
          </article>
        ))
      )}
    </div>
  );
}

type ReviewData = { needsReview: AdminScheduleEntry[]; awaitingApproval: AdminScheduleEntry[]; awaitingRules: PendingRule[] };

function ReviewPanel({ canManage, onOpenEntry, onChanged }: { canManage: boolean; onOpenEntry: (id: string) => void; onChanged: () => void }) {
  const [all, setAll] = useState(false);
  const [data, setData] = useState<ReviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api<ReviewData>(`/api/admin/availability/review${all ? "?all=1" : ""}`)
      .then(setData)
      .catch((err) => setError(errorMessage(err)));
  }, [all]);
  useEffect(load, [load]);

  const decideRule = async (id: string, status: "active" | "rejected") => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/admin/availability/rules/${id}`, { method: "PATCH", json: { status } });
      load();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const list = (entries: AdminScheduleEntry[], empty: string) =>
    entries.length === 0 ? (
      <p className="text-sm text-gray-500">{empty}</p>
    ) : (
      <ul className="space-y-2">
        {entries.map((e) => (
          <li key={e.id}>
            <button onClick={() => onOpenEntry(e.id)} className={`w-full rounded border p-2 text-left text-sm ${entryStyle(e)}`}>
              <strong>{e.talentName}</strong> · {categoryLabel(e.category)}
              {e.title ? `: ${e.title}` : ""}
              <span className="block text-xs">{whenLabel(e)}</span>
              {e.reviewReason && <span className="block text-xs font-medium">{e.reviewReason}</span>}
            </button>
          </li>
        ))}
      </ul>
    );

  if (error) return <p className="text-sm text-red-700" role="alert">{error}</p>;
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-gray-400" aria-label="Loading" />;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section>
        <h3 className="mb-2 font-semibold">Requests awaiting approval</h3>
        {!canManage && <p className="mb-2 text-xs text-gray-500">An admin approves requests.</p>}
        {list(data.awaitingApproval, "No time off waiting.")}
        {data.awaitingRules.length > 0 && (
          <ul className="mt-3 space-y-2">
            {data.awaitingRules.map((r) => (
              <li key={r.id} className="space-y-2 rounded border border-dashed border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
                <p>
                  <strong>{r.talentName}</strong> · regular restriction: {ruleSummary(r)}
                </p>
                {r.affectedWork > 0 && <p className="text-xs font-medium">Covers {r.affectedWork} booking{r.affectedWork === 1 ? "" : "s"} in the next 12 months</p>}
                {r.privateReason && <p className="text-xs">Reason: {r.privateReason}</p>}
                {canManage && (
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy} onClick={() => decideRule(r.id, "active")}>
                      Approve
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => decideRule(r.id, "rejected")}>
                      Reject
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-semibold">Events to check</h3>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            Include past events
          </label>
        </div>
        <p className="mb-2 text-xs text-gray-500">These events are missing timing details, so a default length is assumed. Fix them on the event.</p>
        {list(data.needsReview, all ? "Nothing to check." : "Nothing upcoming to check.")}
      </section>
    </div>
  );
}
