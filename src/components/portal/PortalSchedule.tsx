"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage, selectClass } from "@/components/crm/shared";
import { CATEGORY_LABELS } from "@/lib/availability/model";
import { WEEKDAY_OPTIONS, dayLabel, whenLabel } from "@/components/availability/shared";
import { londonParts } from "@/lib/time/london";
import { OwnCalendarSection } from "@/components/portal/OwnCalendar";
import type { PortalRule, PortalScheduleEntry, RequestPolicy } from "@/lib/db/repositories/schedule-portal";

interface ScheduleData {
  entries: PortalScheduleEntry[];
  rules: PortalRule[];
  policy: RequestPolicy;
}

const todayLondon = () => londonParts(new Date()).date;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const TIME_OFF_LABELS: Record<string, string> = {
  holiday: "Holiday",
  personal: "Personal commitment",
  unavailable: "Unavailable",
};

function StatusBadge({ entry }: { entry: PortalScheduleEntry }) {
  const [label, style] =
    entry.status === "pending_approval"
      ? ["Waiting for approval", "bg-amber-100 text-amber-900"]
      : entry.status === "rejected"
        ? ["Not approved", "bg-gray-200 text-gray-700"]
        : entry.status === "provisional" || entry.status === "hold"
          ? ["Provisional", "bg-amber-100 text-amber-900"]
          : ["Confirmed", "bg-green-100 text-green-800"];
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${style}`}>{label}</span>;
}

function policyHint(policy: RequestPolicy): string {
  if (policy === "always") return "Time off you add is sent to the team for approval.";
  if (policy === "never") return "Time off you add is confirmed straight away. If it overlaps a booking, the team is told.";
  return "Time off is confirmed straight away, unless it overlaps a booking: then it's sent to the team for approval.";
}

/** A row in "Coming up": work (busy) or the talent's own time off */
function EntryRow({ entry, onChanged }: { entry: PortalScheduleEntry; onChanged: () => void }) {
  const [mode, setMode] = useState<null | "cant" | "decline">(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (action: "cancel" | "accept" | "decline" | "cant_make_it") => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/portal/schedule/${entry.id}`, { method: "PATCH", json: { action, note: note || null } });
      setMode(null);
      setNote("");
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const title = entry.isOwnCalendar
    ? "Busy (your own calendar)"
    : entry.isWork
      ? `Booked: ${CATEGORY_LABELS[entry.category] ?? "work"}`
      : `${entry.isEmergency ? "Can't make it" : TIME_OFF_LABELS[entry.category] ?? "Time off"}`;

  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{title}</p>
          <p className="text-sm text-gray-600">{whenLabel(entry)}</p>
          {entry.note && <p className="text-sm text-gray-500">{entry.note}</p>}
          {entry.response && (
            <p className="text-sm text-gray-500">You said you&apos;re {entry.response === "accepted" ? "available" : "not available"}.</p>
          )}
        </div>
        <StatusBadge entry={entry} />
      </div>

      {mode === null && (
        <div className="flex flex-wrap gap-2">
          {entry.canReply && (
            <>
              <Button size="sm" disabled={busy} className="bg-gold text-black hover:bg-gold/90" onClick={() => act("accept")}>
                I&apos;m available
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setMode("decline")}>
                I&apos;m not available
              </Button>
            </>
          )}
          {entry.canCancel && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act("cancel")}>
              {entry.status === "pending_approval" ? "Withdraw request" : "Remove"}
            </Button>
          )}
          {entry.canReportEmergency && !entry.canReply && (
            <Button size="sm" variant="outline" className="text-red-700" disabled={busy} onClick={() => setMode("cant")}>
              I can&apos;t make it
            </Button>
          )}
        </div>
      )}

      {mode !== null && (
        <form
          className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            act(mode === "cant" ? "cant_make_it" : "decline");
          }}
        >
          <p className="text-sm">
            {mode === "cant"
              ? "The team will be told straight away so they can find cover or reschedule."
              : "The team will be told you're not available for this."}
          </p>
          <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="What happened? (optional, only the team sees it)" aria-label="Note" />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy} className="bg-red-700 text-white hover:bg-red-800">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {mode === "cant" ? "Tell the team" : "Send"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setMode(null)}>
              Back
            </Button>
          </div>
        </form>
      )}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
    </li>
  );
}

/** Add time off: checks first, and asks before sending anything that needs approval */
function TimeOffForm({ onSaved }: { onSaved: (message: string) => void }) {
  const today = todayLondon();
  const [category, setCategory] = useState<"holiday" | "personal" | "unavailable">("holiday");
  const [allDay, setAllDay] = useState(true);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [note, setNote] = useState("");
  const [check, setCheck] = useState<{ affected: number; needsApproval: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setCheck(null), [category, allDay, startDate, endDate, startTime, endTime]);

  const when = allDay
    ? { all_day: true, start_date: startDate, end_date: endDate < startDate ? startDate : endDate }
    : { all_day: false, start_date: startDate, start_time: startTime, end_date: endDate < startDate ? startDate : endDate, end_time: endTime };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (check === null) {
        const result = await api<{ affected: number; needsApproval: boolean }>("/api/portal/schedule/time-off", {
          method: "POST",
          json: { category, when, dry_run: true },
        });
        // Nothing to warn about: save straight away
        if (result.affected === 0 && !result.needsApproval) {
          await save();
          return;
        }
        setCheck(result);
        return;
      }
      await save();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const result = await api<{ status: string }>("/api/portal/schedule/time-off", { method: "POST", json: { category, when, note: note || null } });
    setNote("");
    setCheck(null);
    onSaved(result.status === "pending_approval" ? "Sent to the team for approval." : "Saved.");
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="font-semibold">Add time off</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <select className={selectClass} value={category} onChange={(e) => setCategory(e.target.value as typeof category)} aria-label="Type">
          <option value="holiday">Holiday</option>
          <option value="personal">Personal commitment</option>
          <option value="unavailable">Unavailable</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          All day
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1 text-sm">
          <span className="font-medium">From</span>
          <Input type="date" value={startDate} min={today} required onChange={(e) => { setStartDate(e.target.value); if (endDate < e.target.value) setEndDate(e.target.value); }} />
        </label>
        {!allDay && (
          <label className="space-y-1 text-sm">
            <span className="font-medium">Start time</span>
            <Input type="time" value={startTime} required onChange={(e) => setStartTime(e.target.value)} />
          </label>
        )}
        <label className="space-y-1 text-sm">
          <span className="font-medium">{allDay ? "To (last day)" : "Until"}</span>
          <Input type="date" value={endDate} min={startDate} required onChange={(e) => setEndDate(e.target.value)} />
        </label>
        {!allDay && (
          <label className="space-y-1 text-sm">
            <span className="font-medium">End time</span>
            <Input type="time" value={endTime} required onChange={(e) => setEndTime(e.target.value)} />
          </label>
        )}
      </div>
      <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional, only the team sees it)" aria-label="Note" />
      {check && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm" aria-live="polite">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-700" aria-hidden />
          {check.affected > 0
            ? `This overlaps ${plural(check.affected, "booking")}. ${check.needsApproval ? "It will be sent to the team for approval." : "The team will be told."}`
            : "This will be sent to the team for approval."}
        </p>
      )}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      <Button type="submit" disabled={busy} className="w-full bg-gold text-black hover:bg-gold/90 sm:w-auto">
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {check === null ? "Add" : check.needsApproval ? "Send for approval" : "Add anyway"}
      </Button>
    </form>
  );
}

function ruleText(rule: PortalRule): string {
  const days = WEEKDAY_OPTIONS.filter((d) => rule.weekdays.includes(d.value)).map((d) => d.label).join(", ");
  const hours = rule.startTime ? `${rule.startTime}–${rule.endTime}` : "all day";
  const until = rule.validUntil ? ` until ${dayLabel(rule.validUntil, true)}` : "";
  return `Every ${days}, ${hours}${until}`;
}

/** Regular restrictions: list, add (with a check first), stop */
function RulesSection({ rules, onChanged }: { rules: PortalRule[]; onChanged: (message: string) => void }) {
  const today = todayLondon();
  const [adding, setAdding] = useState(false);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("13:00");
  const [validFrom, setValidFrom] = useState(today);
  const [validUntil, setValidUntil] = useState("");
  const [note, setNote] = useState("");
  const [check, setCheck] = useState<{ affected: number; needsApproval: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setCheck(null), [weekdays, allDay, startTime, endTime, validFrom, validUntil]);

  const body = (dryRun: boolean) => ({
    category: "unavailable",
    weekdays,
    start_time: allDay ? null : startTime,
    end_time: allDay ? null : endTime,
    valid_from: validFrom,
    valid_until: validUntil || null,
    note: note || null,
    dry_run: dryRun,
  });

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (check === null) {
        const result = await api<{ affected: number; needsApproval: boolean }>("/api/portal/schedule/rules", { method: "POST", json: body(true) });
        if (result.affected > 0 || result.needsApproval) {
          setCheck(result);
          return;
        }
      }
      const saved = await api<{ status: string }>("/api/portal/schedule/rules", { method: "POST", json: body(false) });
      setAdding(false);
      setWeekdays([]);
      setNote("");
      setCheck(null);
      onChanged(saved.status === "pending_approval" ? "Sent to the team for approval." : "Saved.");
    });
  };

  return (
    <section className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Regular times you can&apos;t work</h2>
        {!adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            Add
          </Button>
        )}
      </div>
      {rules.length === 0 && !adding && <p className="text-sm text-gray-500">None. Add one if, for example, you can never work Monday mornings.</p>}
      <ul className="space-y-2">
        {rules.map((rule) => (
          <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
            <span>
              {ruleText(rule)}
              {rule.note && <span className="block text-gray-500">{rule.note}</span>}
            </span>
            <span className="flex items-center gap-2">
              {rule.status === "pending_approval" && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">Waiting for approval</span>}
              {rule.status === "rejected" && <span className="rounded bg-gray-200 px-2 py-0.5 text-xs font-medium text-gray-700">Not approved</span>}
              {rule.isMine && (rule.status === "active" || rule.status === "pending_approval") && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => run(async () => {
                    await api(`/api/portal/schedule/rules/${rule.id}`, { method: "DELETE" });
                    onChanged("Stopped.");
                  })}
                >
                  {rule.status === "pending_approval" ? "Withdraw" : "Stop"}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {adding && (
        <form className="space-y-3 rounded-lg border p-3" onSubmit={submit}>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Every</legend>
            <div className="flex flex-wrap gap-3">
              {WEEKDAY_OPTIONS.map((d) => (
                <label key={d.value} className="flex items-center gap-1 text-sm">
                  <input
                    type="checkbox"
                    checked={weekdays.includes(d.value)}
                    onChange={() => setWeekdays((w) => (w.includes(d.value) ? w.filter((x) => x !== d.value) : [...w, d.value]))}
                  />
                  {d.label}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
            All day
          </label>
          <div className="grid grid-cols-2 gap-3">
            {!allDay && (
              <>
                <label className="space-y-1 text-sm">
                  <span className="font-medium">From</span>
                  <Input type="time" value={startTime} required onChange={(e) => setStartTime(e.target.value)} />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Until</span>
                  <Input type="time" value={endTime} required onChange={(e) => setEndTime(e.target.value)} />
                </label>
              </>
            )}
            <label className="space-y-1 text-sm">
              <span className="font-medium">Starting</span>
              <Input type="date" value={validFrom} min={today} required onChange={(e) => setValidFrom(e.target.value)} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Ending (optional)</span>
              <Input type="date" value={validUntil} min={validFrom} onChange={(e) => setValidUntil(e.target.value)} />
            </label>
          </div>
          <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Why? (optional, only the team sees it)" aria-label="Note" />
          {check && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm" aria-live="polite">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-700" aria-hidden />
              {check.affected > 0
                ? `This covers ${plural(check.affected, "booking")} you already have. ${check.needsApproval ? "It will be sent to the team for approval." : ""}`
                : "This will be sent to the team for approval."}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy || weekdays.length === 0} className="bg-gold text-black hover:bg-gold/90">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {check === null ? "Save" : check.needsApproval ? "Send for approval" : "Save anyway"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
    </section>
  );
}

/** The talent's availability page, once the central schedule is switched on for the portal */
export function PortalSchedule({ initial, onReload }: { initial: ScheduleData; onReload: () => Promise<ScheduleData> }) {
  const [data, setData] = useState(initial);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(
    async (message?: string) => {
      setData(await onReload());
      setNotice(message ?? null);
    },
    [onReload]
  );

  const now = Date.now();
  const { ownBusy, replies, upcoming, past } = useMemo(() => {
    const replies = data.entries.filter((e) => e.canReply && !e.response);
    // Busy times from their own calendar are listed with the calendar, so a daily repeat can't fill this page
    const rest = data.entries.filter((e) => !replies.includes(e) && !e.isOwnCalendar);
    return {
      ownBusy: data.entries.filter((e) => e.isOwnCalendar && new Date(e.endsAt).getTime() > now),
      replies,
      upcoming: rest.filter((e) => new Date(e.endsAt).getTime() > now),
      past: rest.filter((e) => new Date(e.endsAt).getTime() <= now && e.isMine).reverse().slice(0, 10),
    };
  }, [data, now]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Your availability</h1>
        <p className="text-sm text-gray-500">{policyHint(data.policy)}</p>
      </div>

      {notice && (
        <p className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900" role="status">
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          {notice}
        </p>
      )}

      {replies.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-white">
          <h2 className="flex items-center gap-2 border-b p-4 font-semibold">
            <Clock className="h-4 w-4 text-amber-700" aria-hidden />
            Are you available?
          </h2>
          <ul className="divide-y">
            {replies.map((e) => (
              <EntryRow key={e.id} entry={e} onChanged={() => reload("Thanks, the team has your answer.")} />
            ))}
          </ul>
        </section>
      )}

      <TimeOffForm onSaved={(m) => reload(m)} />

      <section className="rounded-xl border bg-white">
        <h2 className="border-b p-4 font-semibold">Coming up</h2>
        {upcoming.length === 0 ? (
          <p className="p-4 text-sm text-gray-500">Nothing in the next six months.</p>
        ) : (
          <ul className="divide-y">
            {upcoming.map((e) => (
              <EntryRow key={e.id} entry={e} onChanged={() => reload()} />
            ))}
          </ul>
        )}
      </section>

      <RulesSection rules={data.rules} onChanged={(m) => reload(m)} />

      <OwnCalendarSection upcoming={ownBusy} onChanged={(m) => reload(m)} />

      {past.length > 0 && (
        <section className="rounded-xl border bg-white">
          <h2 className="border-b p-4 font-semibold text-gray-600">Recent time off</h2>
          <ul className="divide-y">
            {past.map((e) => (
              <EntryRow key={e.id} entry={e} onChanged={() => reload()} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
