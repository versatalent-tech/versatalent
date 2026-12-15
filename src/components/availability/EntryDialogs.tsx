"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import { AWAY_CATEGORIES, ADMIN_CATEGORIES, isWork, type ScheduleCategory } from "@/lib/availability/model";
import { londonParts } from "@/lib/time/london";
import {
  type AdminScheduleEntry,
  type RosterTalent,
  SOURCE_LABELS,
  buffersLabel,
  categoryLabel,
  entryStyle,
  statusLabel,
  whenLabel,
} from "./shared";

const MANUAL_CATEGORIES: ScheduleCategory[] = [...AWAY_CATEGORIES, ...ADMIN_CATEGORIES, "external_booking", "fashion_show", "rehearsal_fitting", "event", "travel"];

interface When {
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

function whenBody(when: When) {
  return when.allDay
    ? { all_day: true, start_date: when.startDate, end_date: when.endDate < when.startDate ? when.startDate : when.endDate }
    : { all_day: false, start_date: when.startDate, start_time: when.startTime, end_date: when.endDate, end_time: when.endTime };
}

function WhenFields({ when, onChange }: { when: When; onChange: (when: When) => void }) {
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={when.allDay} onChange={(e) => onChange({ ...when, allDay: e.target.checked })} />
        All day (London)
      </label>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From">
          <Input type="date" value={when.startDate} required onChange={(e) => onChange({ ...when, startDate: e.target.value, endDate: when.endDate < e.target.value ? e.target.value : when.endDate })} />
        </Field>
        {!when.allDay && (
          <Field label="Start time">
            <Input type="time" value={when.startTime} required onChange={(e) => onChange({ ...when, startTime: e.target.value })} />
          </Field>
        )}
        <Field label={when.allDay ? "To (last day)" : "Until"}>
          <Input type="date" value={when.endDate} min={when.startDate} required onChange={(e) => onChange({ ...when, endDate: e.target.value })} />
        </Field>
        {!when.allDay && (
          <Field label="End time">
            <Input type="time" value={when.endTime} required onChange={(e) => onChange({ ...when, endTime: e.target.value })} />
          </Field>
        )}
      </div>
    </div>
  );
}

type Clash = { id: string; category: ScheduleCategory; status: AdminScheduleEntry["status"]; title: string | null; startsAt: string; endsAt: string };
type CheckResult = { talentId: string; clashes: Clash[]; recurringRule: boolean; wouldSave: boolean };
type SaveResult = { talentId: string; saved: boolean; error?: string; flagged?: number };

function ClashList({ clashes }: { clashes: Clash[] }) {
  return (
    <ul className="mt-1 space-y-1">
      {clashes.map((c) => (
        <li key={c.id} className="text-xs">
          {categoryLabel(c.category)} ({statusLabel(c.status).toLowerCase()}){c.title ? `: ${c.title}` : ""} — {whenLabel({ startsAt: c.startsAt, endsAt: c.endsAt, allDay: false })}
        </li>
      ))}
    </ul>
  );
}

/**
 * Add a holiday, block or manual booking for one or more talents. "Check"
 * shows what each talent's entry would clash with before anything is saved
 * (affected bookings are always shown before saving a block over them).
 */
export function AddEntryDialog({
  open,
  onOpenChange,
  talents,
  defaultTalentIds,
  defaultDate,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  talents: RosterTalent[];
  defaultTalentIds: string[];
  defaultDate: string;
  onSaved: () => void;
}) {
  const [talentIds, setTalentIds] = useState<string[]>([]);
  const [category, setCategory] = useState<ScheduleCategory>("holiday");
  const [status, setStatus] = useState<"confirmed" | "provisional">("confirmed");
  const [when, setWhen] = useState<When>({ allDay: true, startDate: defaultDate, startTime: "09:00", endDate: defaultDate, endTime: "17:00" });
  const [buffers, setBuffers] = useState({ prep: "", before: "", after: "" });
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [check, setCheck] = useState<CheckResult[] | null>(null);
  const [saved, setSaved] = useState<SaveResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const work = isWork(category);

  useEffect(() => {
    if (!open) return;
    setTalentIds(defaultTalentIds);
    setCategory("holiday");
    setStatus("confirmed");
    setWhen({ allDay: true, startDate: defaultDate, startTime: "09:00", endDate: defaultDate, endTime: "17:00" });
    setBuffers({ prep: "", before: "", after: "" });
    setTitle("");
    setLocation("");
    setNote("");
    setReason("");
    setCheck(null);
    setSaved(null);
    setError(null);
  }, [open, defaultTalentIds, defaultDate]);

  // Any change makes an earlier check out of date
  useEffect(() => setCheck(null), [talentIds, category, when, buffers]);

  const nameOf = useMemo(() => new Map(talents.map((t) => [t.id, t.name])), [talents]);
  const minutes = (value: string) => (value === "" ? null : Math.max(0, Math.round(Number(value))));

  const body = (dryRun: boolean) => ({
    talent_ids: talentIds,
    category,
    status,
    when: whenBody(when),
    ...(work ? { prep_minutes: minutes(buffers.prep), travel_before_minutes: minutes(buffers.before), travel_after_minutes: minutes(buffers.after) } : {}),
    title: title || null,
    location: location || null,
    internal_note: note || null,
    private_reason: reason || null,
    dry_run: dryRun,
  });

  const run = async (dryRun: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ results: (CheckResult & SaveResult)[] }>("/api/admin/availability/entries", { method: "POST", json: body(dryRun) });
      if (dryRun) {
        setCheck(data.results);
      } else {
        setSaved(data.results);
        if (data.results.some((r) => r.saved)) onSaved();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleTalent = (id: string) => setTalentIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const anyRefused = check?.some((r) => !r.wouldSave) ?? false;
  const anyFlagged = check?.some((r) => r.wouldSave && r.clashes.length > 0) ?? false;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add to the schedule</DialogTitle>
          <DialogDescription>Holidays and blocks are always saved; clashes with existing work are flagged. Bookings are refused if they clash.</DialogDescription>
        </DialogHeader>

        {saved ? (
          <div className="space-y-2">
            {saved.map((r) => (
              <p key={r.talentId} className={`flex items-start gap-2 rounded border p-2 text-sm ${r.saved ? "border-green-200 bg-green-50" : "border-red-200 bg-red-50"}`}>
                {r.saved ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-green-700" aria-hidden /> : <AlertTriangle className="mt-0.5 h-4 w-4 text-red-700" aria-hidden />}
                <span>
                  <strong>{nameOf.get(r.talentId)}</strong>:{" "}
                  {r.saved ? (r.flagged ? `saved, and ${r.flagged} clash${r.flagged === 1 ? "" : "es"} flagged for review` : "saved") : `not saved — ${r.error}`}
                </span>
              </p>
            ))}
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(check === null);
            }}
          >
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Talents ({talentIds.length} chosen)</legend>
              <div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto rounded border p-2 sm:grid-cols-3">
                {talents.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={talentIds.includes(t.id)} onChange={() => toggleTalent(t.id)} />
                    {t.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <Field label="What">
                <select className={selectClass} value={category} onChange={(e) => setCategory(e.target.value as ScheduleCategory)}>
                  {MANUAL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {categoryLabel(c)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Status">
                <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value as "confirmed" | "provisional")}>
                  <option value="confirmed">Confirmed</option>
                  <option value="provisional">Provisional</option>
                </select>
              </Field>
            </div>
            <WhenFields when={when} onChange={setWhen} />
            {work && (
              <div className="grid grid-cols-3 gap-3">
                <Field label="Preparation (min)" hint="Empty: their usual">
                  <Input type="number" min={0} max={480} value={buffers.prep} onChange={(e) => setBuffers({ ...buffers, prep: e.target.value })} />
                </Field>
                <Field label="Travel before (min)">
                  <Input type="number" min={0} max={720} value={buffers.before} onChange={(e) => setBuffers({ ...buffers, before: e.target.value })} />
                </Field>
                <Field label="Travel after (min)">
                  <Input type="number" min={0} max={720} value={buffers.after} onChange={(e) => setBuffers({ ...buffers, after: e.target.value })} />
                </Field>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Title (team only)">
                <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
              </Field>
              <Field label="Location">
                <Input value={location} maxLength={300} onChange={(e) => setLocation(e.target.value)} />
              </Field>
            </div>
            <Field label="Private reason" hint="Team only. Never shown to customers.">
              <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <Field label="Internal note">
              <Textarea value={note} maxLength={2000} rows={2} onChange={(e) => setNote(e.target.value)} />
            </Field>

            {check && (
              <div className="space-y-2" aria-live="polite">
                {check.map((r) => (
                  <div
                    key={r.talentId}
                    className={`rounded border p-2 text-sm ${!r.wouldSave ? "border-red-200 bg-red-50" : r.clashes.length > 0 ? "border-amber-200 bg-amber-50" : "border-green-200 bg-green-50"}`}
                  >
                    <strong>{nameOf.get(r.talentId)}</strong>:{" "}
                    {!r.wouldSave
                      ? "clashes — this talent will be skipped"
                      : r.clashes.length > 0
                        ? `will be saved and affects ${r.clashes.length} booking${r.clashes.length === 1 ? "" : "s"} (flagged as a conflict)`
                        : "free"}
                    {r.recurringRule && <p className="text-xs">A recurring restriction covers this time.</p>}
                    {r.clashes.length > 0 && <ClashList clashes={r.clashes} />}
                  </div>
                ))}
              </div>
            )}
            {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || talentIds.length === 0}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {check === null ? "Check" : anyRefused || anyFlagged ? "Save anyway where allowed" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface HistoryItem {
  id: number;
  action: string;
  before: Record<string, any> | null;
  after: Record<string, any> | null;
  actorName: string | null;
  changedAt: string;
}

const TRACKED: [string, string][] = [
  ["starts_at", "Start"],
  ["ends_at", "End"],
  ["status", "Status"],
  ["prep_minutes", "Preparation"],
  ["travel_before_minutes", "Travel before"],
  ["travel_after_minutes", "Travel after"],
  ["title", "Title"],
  ["location", "Location"],
];

function historyLine(item: HistoryItem): string {
  if (item.action === "created") return "Added";
  if (item.action === "deleted") return "Removed";
  const changed = TRACKED.filter(([key]) => JSON.stringify(item.before?.[key]) !== JSON.stringify(item.after?.[key])).map(([, label]) => label);
  return changed.length > 0 ? `Changed: ${changed.join(", ")}` : "Updated";
}

function toWhen(entry: AdminScheduleEntry): When {
  const start = londonParts(new Date(entry.startsAt));
  const endInstant = new Date(entry.endsAt);
  const end = londonParts(entry.allDay ? new Date(endInstant.getTime() - 1) : endInstant);
  return { allDay: entry.allDay, startDate: start.date, startTime: start.time, endDate: end.date, endTime: entry.allDay ? "17:00" : end.time };
}

/** One entry: details, history, and what may be changed here */
export function EntryDialog({
  entryId,
  onOpenChange,
  canEdit,
  canManage,
  onChanged,
}: {
  entryId: string | null;
  onOpenChange: (open: boolean) => void;
  canEdit: boolean;
  canManage: boolean;
  onChanged: () => void;
}) {
  const [entry, setEntry] = useState<AdminScheduleEntry | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [when, setWhen] = useState<When | null>(null);
  const [buffers, setBuffers] = useState({ prep: 0, before: 0, after: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clashes, setClashes] = useState<AdminScheduleEntry[] | null>(null);

  const load = async (id: string) => {
    const data = await api<{ entry: AdminScheduleEntry; history: HistoryItem[] }>(`/api/admin/availability/entries/${id}`);
    setEntry(data.entry);
    setHistory(data.history);
    setWhen(toWhen(data.entry));
    setBuffers({ prep: data.entry.prepMinutes, before: data.entry.travelBeforeMinutes, after: data.entry.travelAfterMinutes });
  };

  useEffect(() => {
    setEntry(null);
    setError(null);
    setClashes(null);
    if (entryId) load(entryId).catch((err) => setError(errorMessage(err)));
  }, [entryId]);

  const patch = async (json: Record<string, unknown>) => {
    if (!entry) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/admin/availability/entries/${entry.id}`, { method: "PATCH", json });
      await load(entry.id);
      setClashes(null);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const checkMove = async () => {
    if (!entry || !when) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ clashes: AdminScheduleEntry[] }>(`/api/admin/availability/entries/${entry.id}`, {
        method: "PATCH",
        json: { when: whenBody(when), prep_minutes: buffers.prep, travel_before_minutes: buffers.before, travel_after_minutes: buffers.after, dry_run: true },
      });
      setClashes(data.clashes);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const active = entry && !["released", "cancelled", "rejected"].includes(entry.status);
  const pending = entry?.status === "pending_approval";
  const canMove = !!entry && entry.editable && canEdit && active && entry.category !== "hold";
  const canBuffers = !!entry && active && isWork(entry.category) && (canManage || (entry.editable && canEdit));

  return (
    <Dialog open={entryId !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{entry ? `${entry.talentName}: ${categoryLabel(entry.category)}` : "Loading…"}</DialogTitle>
          {entry && <DialogDescription>{whenLabel(entry)}</DialogDescription>}
        </DialogHeader>
        {!entry ? (
          error ? <p className="text-sm text-red-700" role="alert">{error}</p> : <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />
        ) : (
          <div className="space-y-4 text-sm">
            <div className={`rounded border p-3 ${entryStyle(entry)}`}>
              <p>
                <strong>{statusLabel(entry.status)}</strong>
                {entry.title ? ` · ${entry.title}` : ""}
                {entry.location ? ` · ${entry.location}` : ""}
              </p>
              {buffersLabel(entry) && <p className="text-xs">Committed {buffersLabel(entry)} around it</p>}
              {entry.holdExpiresAt && <p className="text-xs">Hold ends {whenLabel({ startsAt: entry.holdExpiresAt, endsAt: entry.holdExpiresAt, allDay: false }).split(" – ")[0]}</p>}
              <p className="text-xs">From: {SOURCE_LABELS[entry.sourceType] ?? entry.sourceType}</p>
              {entry.privateReason && <p className="text-xs">Private reason: {entry.privateReason}</p>}
              {entry.internalNote && <p className="text-xs">Note: {entry.internalNote}</p>}
              {entry.needsReview && <p className="mt-1 text-xs font-medium">Needs review: {entry.reviewReason}</p>}
              {entry.isEmergency && <p className="mt-1 text-xs font-bold">Reported in the portal: can&apos;t make it</p>}
              {entry.talentResponse && (
                <p className="mt-1 text-xs font-medium">
                  {entry.talentName} said they&apos;re {entry.talentResponse === "accepted" ? "available" : "not available"}
                  {entry.talentResponseNote ? `: ${entry.talentResponseNote}` : ""}
                </p>
              )}
            </div>

            {!entry.editable && !pending && (
              <p className="text-xs text-gray-600">
                Times and status come from the {(SOURCE_LABELS[entry.sourceType] ?? "source").toLowerCase()}; change them there and this updates by itself.
              </p>
            )}

            {pending && canManage && (
              <div className="flex gap-2">
                <Button size="sm" disabled={busy} onClick={() => patch({ status: "confirmed" })}>
                  Approve
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => patch({ status: "rejected" })}>
                  Reject
                </Button>
              </div>
            )}

            {canMove && when && (
              <section className="space-y-3 rounded border p-3">
                <h3 className="font-medium">Change the time</h3>
                <WhenFields when={when} onChange={(w) => { setWhen(w); setClashes(null); }} />
                {clashes && (
                  <div className={`rounded border p-2 ${clashes.length > 0 ? "border-amber-200 bg-amber-50" : "border-green-200 bg-green-50"}`} aria-live="polite">
                    {clashes.length > 0 ? (
                      <>
                        {isWork(entry.category) ? "This would clash with:" : "Saved over these, which will be flagged:"}
                        <ClashList clashes={clashes.map((c) => ({ id: c.id, category: c.category, status: c.status, title: c.title, startsAt: c.startsAt, endsAt: c.endsAt }))} />
                      </>
                    ) : (
                      "Nothing clashes."
                    )}
                  </div>
                )}
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={busy} onClick={checkMove}>
                    Check
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy || clashes === null || (isWork(entry.category) && clashes.length > 0)}
                    onClick={() => patch({ when: whenBody(when), prep_minutes: buffers.prep, travel_before_minutes: buffers.before, travel_after_minutes: buffers.after })}
                  >
                    Save new time
                  </Button>
                </div>
              </section>
            )}

            {canBuffers && !canMove && (
              <section className="space-y-2 rounded border p-3">
                <h3 className="font-medium">Preparation and travel</h3>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="Prep (min)">
                    <Input type="number" min={0} max={480} value={buffers.prep} onChange={(e) => setBuffers({ ...buffers, prep: Number(e.target.value) })} />
                  </Field>
                  <Field label="Before (min)">
                    <Input type="number" min={0} max={720} value={buffers.before} onChange={(e) => setBuffers({ ...buffers, before: Number(e.target.value) })} />
                  </Field>
                  <Field label="After (min)">
                    <Input type="number" min={0} max={720} value={buffers.after} onChange={(e) => setBuffers({ ...buffers, after: Number(e.target.value) })} />
                  </Field>
                </div>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => patch({ prep_minutes: buffers.prep, travel_before_minutes: buffers.before, travel_after_minutes: buffers.after })}>
                  Save buffers
                </Button>
              </section>
            )}

            {entry.editable && canEdit && active && !pending && (
              <Button size="sm" variant="outline" className="text-red-700" disabled={busy} onClick={() => patch({ status: "cancelled" })}>
                Cancel this entry
              </Button>
            )}

            {error && <p className="text-sm text-red-700" role="alert">{error}</p>}

            <section>
              <h3 className="mb-1 font-medium">History</h3>
              <ol className="space-y-1 text-xs text-gray-600">
                {history.map((h) => (
                  <li key={h.id}>
                    {whenLabel({ startsAt: h.changedAt, endsAt: h.changedAt, allDay: false }).split(" – ")[0]} · {h.actorName ?? "System"} · {historyLine(h)}
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
