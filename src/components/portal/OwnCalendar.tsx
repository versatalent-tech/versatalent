"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CalendarSync, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/components/crm/shared";
import { whenLabel } from "@/components/availability/shared";
import type { ExternalCalendarStatus } from "@/lib/availability/external-calendars";
import type { PortalScheduleEntry } from "@/lib/db/repositories/schedule-portal";

const URL_PATH = "/api/portal/schedule/calendar";
const SHOWN = 5;

export function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/**
 * "My other calendar" (6d): the talent links the private iCal address of
 * their own calendar, and its busy times block bookings. Hidden while the
 * switch is off. The link is never shown back, only its host.
 */
export function OwnCalendarSection({ upcoming, onChanged }: { upcoming: PortalScheduleEntry[]; onChanged: (message: string) => Promise<void> | void }) {
  const [status, setStatus] = useState<ExternalCalendarStatus | null | "off">(null);
  const [url, setUrl] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<null | "connect" | "refresh" | "remove">(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    fetch(URL_PATH, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (response.status === 404 && body.code === "FEATURE_OFF") return setStatus("off");
        if (!response.ok || body.success === false) throw new Error(body.error || "Failed to load");
        setStatus(body.data);
      })
      .catch((err) => {
        setStatus("off");
        console.error(err);
      });
  }, []);

  const run = useCallback(
    async (kind: "connect" | "refresh" | "remove") => {
      setBusy(kind);
      setError(null);
      try {
        const next =
          kind === "connect"
            ? await api<ExternalCalendarStatus>(URL_PATH, { method: "POST", json: { url } })
            : kind === "refresh"
              ? await api<ExternalCalendarStatus>(URL_PATH, { method: "POST", json: { action: "refresh" } })
              : await api<ExternalCalendarStatus>(URL_PATH, { method: "DELETE" });
        setStatus(next);
        setUrl("");
        setEditing(false);
        setConfirmRemove(false);
        await onChanged(
          kind === "connect"
            ? `Calendar connected. ${next.busyCount} busy time${next.busyCount === 1 ? "" : "s"} found in the next year.`
            : kind === "refresh"
              ? next.lastError
                ? "We tried, but couldn't read your calendar."
                : "Your calendar was read again."
              : "Your calendar was disconnected and its busy times removed."
        );
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(null);
      }
    },
    [url, onChanged]
  );

  if (status === null || status === "off") return null;

  const form = (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        run("connect");
      }}
    >
      <label className="block text-sm font-medium" htmlFor="own-calendar-url">
        Private calendar link (iCal)
      </label>
      <Input
        id="own-calendar-url"
        type="url"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        placeholder="https://… or webcal://…"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        required
      />
      <details className="text-sm text-gray-600">
        <summary className="cursor-pointer">Where do I find it?</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <strong>Google Calendar</strong> (on a computer): Settings, choose your calendar, then copy &ldquo;Secret address in iCal format&rdquo;.
          </li>
          <li>
            <strong>Outlook</strong>: Settings, Calendar, Shared calendars, &ldquo;Publish a calendar&rdquo;, then copy the ICS link.
          </li>
          <li>
            <strong>Apple Calendar (iCloud)</strong>: share the calendar as a public calendar and copy its link. Anyone with that link can see it, so a
            Google or Outlook private link is better if you have one.
          </li>
        </ul>
      </details>
      <p className="text-xs text-gray-500">
        Treat this link like a password. We keep it encrypted, never show it to anyone, and only read when you&apos;re busy, not what your events are.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy !== null || !url.trim()} className="bg-gold text-black hover:bg-gold/90">
          {busy === "connect" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {status.connected ? "Use this link" : "Connect"}
        </Button>
        {editing && (
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );

  const list = showAll ? upcoming : upcoming.slice(0, SHOWN);

  return (
    <section className="rounded-xl border bg-white" aria-labelledby="own-calendar-heading">
      <h2 id="own-calendar-heading" className="flex items-center gap-2 border-b p-4 font-semibold">
        <CalendarSync className="h-4 w-4 text-gray-600" aria-hidden />
        My other calendar
      </h2>
      <div className="space-y-3 p-4">
        {!status.connected ? (
          <>
            <p className="text-sm text-gray-600">
              Link your own calendar and we&apos;ll keep your busy times here, read every hour, so you&apos;re not booked when you&apos;re already busy.
            </p>
            {form}
          </>
        ) : (
          <>
            <div className="space-y-1 text-sm">
              <p>
                Connected to <strong>{status.host}</strong>. Last read {timeAgo(status.lastSyncedAt)}
                {status.lastSyncedAt ? `: ${status.busyCount} busy time${status.busyCount === 1 ? "" : "s"} in the next year.` : "."}
              </p>
              {status.lastError && (
                <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-900" role="alert">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  <span>
                    The last read didn&apos;t work ({timeAgo(status.lastAttemptAt)}): {status.lastError}
                    {status.lastSyncedAt ? " We're keeping the busy times from the last good read." : ""}
                  </span>
                </p>
              )}
              {status.warnings.map((w) => (
                <p key={w} className="text-xs text-gray-500">
                  {w}
                </p>
              ))}
            </div>

            {upcoming.length > 0 && (
              <ul className="divide-y rounded-lg border text-sm">
                {list.map((e) => (
                  <li key={e.id} className="flex justify-between gap-2 px-3 py-2">
                    <span>Busy</span>
                    <span className="text-gray-600">{whenLabel(e)}</span>
                  </li>
                ))}
              </ul>
            )}
            {upcoming.length > SHOWN && (
              <button type="button" className="text-sm text-gray-600 underline" onClick={() => setShowAll(!showAll)}>
                {showAll ? "Show fewer" : `Show all ${upcoming.length} in the next six months`}
              </button>
            )}
            <p className="text-xs text-gray-500">To change these, change your own calendar; they update here within the hour.</p>

            {editing ? (
              form
            ) : confirmRemove ? (
              <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
                <p>Disconnect your calendar? Its busy times will be removed from here.</p>
                <div className="flex gap-2">
                  <Button size="sm" variant="destructive" disabled={busy !== null} onClick={() => run("remove")}>
                    {busy === "remove" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Disconnect
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setConfirmRemove(false)}>
                    Keep it
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => run("refresh")}>
                  {busy === "refresh" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Read now
                </Button>
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setEditing(true)}>
                  Change link
                </Button>
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setConfirmRemove(true)}>
                  Disconnect
                </Button>
              </div>
            )}
          </>
        )}
        {error && (
          <p className="text-sm text-red-700" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
