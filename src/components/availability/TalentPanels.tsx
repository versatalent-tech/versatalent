"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import type { ExternalCalendarStatus } from "@/lib/availability/external-calendars";
import { type AdminScheduleRule, type TalentScheduleSettings, WEEKDAY_OPTIONS, categoryLabel, dayLabel } from "./shared";

/** A talent's own buffers (empty = platform defaults) and suspension */
export function TalentSettingsDialog({
  talent,
  settings,
  onOpenChange,
  onSaved,
}: {
  talent: { id: string; name: string } | null;
  settings: TalentScheduleSettings | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [prep, setPrep] = useState("");
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [suspended, setSuspended] = useState(false);
  const [reason, setReason] = useState("");
  const [approval, setApproval] = useState<TalentScheduleSettings["requestApproval"]>("default");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const value = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
    setPrep(value(settings?.prepMinutes));
    setBefore(value(settings?.travelBeforeMinutes));
    setAfter(value(settings?.travelAfterMinutes));
    setSuspended(settings?.suspended ?? false);
    setReason(settings?.suspendedReason ?? "");
    setApproval(settings?.requestApproval ?? "default");
    setError(null);
  }, [talent, settings]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!talent) return;
    const minutes = (v: string) => (v === "" ? null : Math.max(0, Math.round(Number(v))));
    setBusy(true);
    setError(null);
    try {
      await api(`/api/admin/availability/talents/${talent.id}`, {
        method: "PUT",
        json: { prep_minutes: minutes(prep), travel_before_minutes: minutes(before), travel_after_minutes: minutes(after), suspended, suspended_reason: reason || null, request_approval: approval },
      });
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={talent !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{talent?.name}: schedule settings</DialogTitle>
          <DialogDescription>Used for new bookings. Leave a buffer empty to use the platform default. Existing entries keep theirs.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={save}>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Preparation (min)">
              <Input type="number" min={0} max={480} value={prep} onChange={(e) => setPrep(e.target.value)} />
            </Field>
            <Field label="Travel before (min)">
              <Input type="number" min={0} max={720} value={before} onChange={(e) => setBefore(e.target.value)} />
            </Field>
            <Field label="Travel after (min)">
              <Input type="number" min={0} max={720} value={after} onChange={(e) => setAfter(e.target.value)} />
            </Field>
          </div>
          <Field label="Time off they add in the portal" hint="Requests that wait are listed under To review.">
            <select className={selectClass} value={approval} onChange={(e) => setApproval(e.target.value as typeof approval)}>
              <option value="default">Platform setting</option>
              <option value="when_conflicting">Needs approval only when it overlaps work</option>
              <option value="always">Always needs approval</option>
              <option value="never">Never needs approval</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={suspended} onChange={(e) => setSuspended(e.target.checked)} />
            Suspend from new bookings
          </label>
          {suspended && (
            <Field label="Reason (team only)">
              <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            </Field>
          )}
          {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ruleLabel(rule: AdminScheduleRule): string {
  const days = WEEKDAY_OPTIONS.filter((d) => rule.weekdays.includes(d.value)).map((d) => d.label).join(", ");
  const hours = rule.startTime ? `${rule.startTime}–${rule.endTime}` : "all day";
  const until = rule.validUntil ? `until ${dayLabel(rule.validUntil, true)}` : "no end date";
  return `${days}, ${hours} · from ${dayLabel(rule.validFrom, true)}, ${until}`;
}

/** Recurring restrictions for one talent: list, add, end */
export function RulesPanel({
  talentId,
  rules,
  canEdit,
  canManage,
  today,
  onChanged,
}: {
  talentId: string;
  rules: AdminScheduleRule[];
  canEdit: boolean;
  canManage: boolean;
  today: string;
  onChanged: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("13:00");
  const [validFrom, setValidFrom] = useState(today);
  const [validUntil, setValidUntil] = useState("");
  const [category, setCategory] = useState<"unavailable" | "personal" | "admin_block">("unavailable");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = rules.filter((r) => r.talentId === talentId);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await run(() =>
      api("/api/admin/availability/rules", {
        method: "POST",
        json: {
          talent_id: talentId,
          category,
          weekdays,
          start_time: allDay ? null : startTime,
          end_time: allDay ? null : endTime,
          valid_from: validFrom,
          valid_until: validUntil || null,
          private_reason: reason || null,
        },
      })
    );
    if (ok) {
      setAdding(false);
      setWeekdays([]);
      setReason("");
    }
  };

  return (
    <section className="rounded-lg border bg-white p-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-semibold">Recurring restrictions</h3>
        {canEdit && !adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            Add
          </Button>
        )}
      </div>
      {mine.length === 0 && !adding && <p className="text-sm text-gray-500">None.</p>}
      <ul className="space-y-2">
        {mine.map((rule) => (
          <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-blue-200 bg-blue-50 p-2 text-sm text-blue-900">
            <span>
              {categoryLabel(rule.category)}: {ruleLabel(rule)}
              {rule.status === "pending_approval" && <strong> (awaiting approval)</strong>}
              {rule.privateReason && <span className="block text-xs">Private reason: {rule.privateReason}</span>}
            </span>
            <span className="flex gap-2">
              {rule.status === "pending_approval" && canManage && (
                <>
                  <Button size="sm" disabled={busy} onClick={() => run(() => api(`/api/admin/availability/rules/${rule.id}`, { method: "PATCH", json: { status: "active" } }))}>
                    Approve
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api(`/api/admin/availability/rules/${rule.id}`, { method: "PATCH", json: { status: "rejected" } }))}>
                    Reject
                  </Button>
                </>
              )}
              {canEdit && rule.status === "active" && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api(`/api/admin/availability/rules/${rule.id}`, { method: "PATCH", json: { status: "ended" } }))}>
                  End
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {adding && (
        <form className="mt-3 space-y-3 rounded border p-3" onSubmit={add}>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Every</legend>
            <div className="flex flex-wrap gap-2">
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
                <Field label="From (London)">
                  <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
                </Field>
                <Field label="Until">
                  <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
                </Field>
              </>
            )}
            <Field label="Starting">
              <Input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} required />
            </Field>
            <Field label="Ending (optional)">
              <Input type="date" value={validUntil} min={validFrom} onChange={(e) => setValidUntil(e.target.value)} />
            </Field>
            <Field label="Type">
              <select className={selectClass} value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
                <option value="unavailable">Unavailable</option>
                <option value="personal">Personal commitment</option>
                <option value="admin_block">Unavailable (admin)</option>
              </select>
            </Field>
            <Field label="Private reason (team only)">
              <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy || weekdays.length === 0}>
              Save
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
    </section>
  );
}

/**
 * Whether the talent has linked their own calendar (6d) and how its reads
 * are going. Never the link: only the talent can see or change it. Hidden
 * while the switch is off.
 */
export function OwnCalendarPanel({ talentId, canEdit, canManage, onChanged }: { talentId: string; canEdit: boolean; canManage: boolean; onChanged: () => void }) {
  const [status, setStatus] = useState<ExternalCalendarStatus | null | "off">(null);
  const [busy, setBusy] = useState<null | "refresh" | "remove">(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = `/api/admin/availability/talents/${talentId}/calendar`;

  useEffect(() => {
    setStatus(null);
    setError(null);
    setConfirmRemove(false);
    fetch(path, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (response.status === 404 && body.code === "FEATURE_OFF") return setStatus("off");
        if (!response.ok || body.success === false) throw new Error(body.error || "Failed to load");
        setStatus(body.data);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [path]);

  const run = async (kind: "refresh" | "remove") => {
    setBusy(kind);
    setError(null);
    try {
      setStatus(await api<ExternalCalendarStatus>(path, { method: kind === "refresh" ? "POST" : "DELETE" }));
      setConfirmRemove(false);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  if (status === "off") return null;
  return (
    <section className="rounded-lg border bg-white p-4 text-sm" aria-label="Talent’s own calendar">
      <h3 className="mb-2 font-semibold">Their own calendar</h3>
      {status === null ? (
        error ? null : <Loader2 className="h-4 w-4 animate-spin text-gray-400" aria-label="Loading" />
      ) : !status.connected ? (
        <p className="text-gray-600">Not linked. The talent can link their own calendar in the portal, under Availability.</p>
      ) : (
        <div className="space-y-2">
          <p>
            Linked to <strong>{status.host}</strong> · last read {status.lastSyncedAt ? new Date(status.lastSyncedAt).toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" }) : "never"}
            {status.lastSyncedAt ? ` · ${status.busyCount} busy time${status.busyCount === 1 ? "" : "s"} in the next year` : ""}
          </p>
          {status.lastError && (
            <p className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-900" role="alert">
              Last read failed{status.failures > 1 ? ` (${status.failures} times in a row)` : ""}: {status.lastError}
            </p>
          )}
          <p className="text-xs text-gray-500">Shown as &ldquo;Busy (own calendar)&rdquo;: times only, never what the events are.</p>
          {confirmRemove ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>Disconnect it and remove its busy times?</span>
              <Button size="sm" variant="destructive" disabled={busy !== null} onClick={() => run("remove")}>
                {busy === "remove" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Disconnect
              </Button>
              <Button size="sm" variant="outline" onClick={() => setConfirmRemove(false)}>
                Keep it
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {canEdit && (
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => run("refresh")}>
                  {busy === "refresh" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Read now
                </Button>
              )}
              {canManage && (
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setConfirmRemove(true)}>
                  Disconnect
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {error && (
        <p className="text-red-700" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
