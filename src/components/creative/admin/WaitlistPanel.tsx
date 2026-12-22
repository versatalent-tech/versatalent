"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/components/crm/shared";
import { WAITLIST_STATUS_LABELS, type WaitlistAction } from "@/lib/creative/waitlist";
import type { DayWaitlist, WaitlistEntry } from "@/lib/db/repositories/creative-waitlist";

const ukDateTime = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const STATUS_STYLES: Record<WaitlistEntry["status"], string> = {
  waiting: "bg-gray-100 text-gray-800",
  offered: "bg-amber-100 text-amber-900",
  booked: "bg-green-100 text-green-800",
  declined: "bg-gray-100 text-gray-500",
  removed: "bg-gray-100 text-gray-500",
};

const ACTIONS: { action: WaitlistAction; label: string; when: WaitlistEntry["status"][]; done: string }[] = [
  { action: "offer", label: "Mark offered", when: ["waiting"], done: "Marked as offered" },
  { action: "booked", label: "Booked", when: ["waiting", "offered"], done: "Marked as booked" },
  { action: "declined", label: "Declined", when: ["waiting", "offered"], done: "Marked as declined" },
  { action: "remove", label: "Remove", when: ["waiting", "offered"], done: "Removed from the queue" },
  { action: "requeue", label: "Back in the queue", when: ["offered", "booked", "declined", "removed"], done: "Back in the queue" },
];

/**
 * The day's waiting list, in the order people joined. Nothing is sent
 * automatically: when a session is free, staff email the first person
 * waiting from their own email app and record what happened.
 */
export function WaitlistPanel({ dayId, version }: { dayId: string; version: unknown }) {
  const [data, setData] = useState<DayWaitlist | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setData(await api<DayWaitlist>(`/api/admin/creative/days/${dayId}/waitlist`));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [dayId]);
  useEffect(() => {
    load();
  }, [load, version]);

  const save = async (key: string, json: Record<string, unknown>, ok: string) => {
    setBusy(key);
    setMsg(null);
    try {
      await api(`/api/admin/creative/days/${dayId}/waitlist`, { method: "PATCH", json });
      await load();
      setMsg({ ok: true, text: ok });
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const live = data?.entries.filter((e) => e.place !== null) ?? [];
  const done = data?.entries.filter((e) => e.place === null) ?? [];

  const row = (e: WaitlistEntry) => {
    const note = notes[e.id] ?? e.staffNote ?? "";
    return (
      <li key={e.id} className="space-y-2 py-3" data-testid={`waitlist-${e.id}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 text-sm">
            <p className="font-medium">
              {e.place !== null && <span className="mr-2 tabular-nums text-gray-500">{e.place}.</span>}
              {e.name}
              {e.brand ? `, ${e.brand}` : ""}
              <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${STATUS_STYLES[e.status]}`}>{WAITLIST_STATUS_LABELS[e.status]}</span>
            </p>
            <p className="text-gray-600">
              <a href={`mailto:${e.email}`} className="underline-offset-2 hover:underline">{e.email}</a>
              {e.phone && (
                <>
                  {" · "}
                  <a href={`tel:${e.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 underline-offset-2 hover:underline">
                    <Phone className="h-3 w-3" aria-hidden /> {e.phone}
                  </a>
                </>
              )}
            </p>
            <p className="text-gray-500">
              Joined {ukDateTime(e.createdAt)}
              {e.packageName && ` · ${e.packageName}`}
              {e.method && ` · ${e.method === "remote" ? "Remote" : "In person"}`}
              {e.offeredAt && ` · Offered ${ukDateTime(e.offeredAt)}${e.offeredBy ? ` by ${e.offeredBy}` : ""}`}
            </p>
            {e.note && <p className="mt-1 whitespace-pre-line text-gray-700">“{e.note}”</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {e.mailto && (
              <a href={e.mailto} className="inline-flex h-9 items-center rounded-md border px-3 text-sm hover:bg-gray-50">
                <Mail className="mr-1 h-4 w-4" aria-hidden /> Email: a session is free
              </a>
            )}
            {ACTIONS.filter((a) => a.when.includes(e.status)).map((a) => (
              <Button
                key={a.action}
                size="sm"
                variant={a.action === "offer" ? "default" : "outline"}
                disabled={busy !== null}
                onClick={() => save(`${a.action}-${e.id}`, { entry_id: e.id, action: a.action }, a.done)}
              >
                {busy === `${a.action}-${e.id}` && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                {a.label}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex gap-2">
          <label htmlFor={`waitlist-note-${e.id}`} className="sr-only">
            Team note for {e.name}
          </label>
          <input
            id={`waitlist-note-${e.id}`}
            className="h-8 flex-1 rounded border px-2 text-sm"
            placeholder="Team note (only the team sees it)"
            maxLength={2000}
            value={note}
            onChange={(ev) => setNotes((n) => ({ ...n, [e.id]: ev.target.value }))}
          />
          {note !== (e.staffNote ?? "") && (
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => save(`note-${e.id}`, { entry_id: e.id, staff_note: note }, "Note saved")}>
              Save note
            </Button>
          )}
        </div>
      </li>
    );
  };

  return (
    <section id="waitlist" className="mt-6 scroll-mt-24 rounded-lg border bg-white p-4" aria-labelledby="waitlist-heading">
      <h2 id="waitlist-heading" className="text-lg font-semibold">
        Waiting list{data ? ` (${live.length})` : ""}
      </h2>
      <p className="mt-1 text-sm text-gray-600">
        Customers can join once every session is taken. Nothing is sent automatically or reserved: when a session is free, email the first person waiting and record
        what happened. Entries are deleted 90 days after the day.
      </p>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      {data && data.free > 0 && live.some((e) => e.status === "waiting") && (
        <p className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status" data-testid="waitlist-free">
          {data.free === 1 ? "A session is free" : `${data.free} sessions are free`}
          {data.bookable ? ". Offer it to the people waiting, in order." : ", but the day isn’t open for booking now."}
        </p>
      )}
      {msg && (
        <p className={`mt-3 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`} role={msg.ok ? "status" : "alert"}>
          {msg.text}
        </p>
      )}
      {!data ? (
        !error && <p className="mt-3 text-sm text-gray-500">Loading…</p>
      ) : data.entries.length === 0 ? (
        <p className="mt-3 text-sm text-gray-500">No one is waiting for this day.</p>
      ) : (
        <>
          {live.length > 0 && <ol className="mt-2 divide-y" aria-label="In the queue">{live.map(row)}</ol>}
          {done.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-gray-600">Done ({done.length})</summary>
              <ul className="divide-y">{done.map(row)}</ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
