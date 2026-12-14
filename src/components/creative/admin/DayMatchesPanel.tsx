"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/components/crm/shared";
import type { DayMatch } from "@/lib/db/repositories/creative-matching";

interface Data {
  published: boolean;
  open: boolean;
  bookingUrl: string;
  matches: DayMatch[];
}

const ukDateTime = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Availability requests linked to the day and others that fit it. Once the
 * day is published, staff send each customer the prefilled email themselves
 * and mark it sent; nothing is emailed automatically and nothing is reserved.
 */
export function DayMatchesPanel({ dayId, version }: { dayId: string; version: unknown }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/admin/creative/days/${dayId}/matching`));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [dayId]);
  useEffect(() => {
    load();
  }, [load, version]);

  const act = async (key: string, url: string, init: Parameters<typeof api>[1], ok: string) => {
    setBusy(key);
    setMsg(null);
    try {
      await api(url, init);
      await load();
      setMsg({ ok: true, text: ok });
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const linked = data?.matches.filter((m) => m.linked) ?? [];
  const others = data?.matches.filter((m) => !m.linked) ?? [];

  const row = (m: DayMatch) => (
    <li key={m.enquiryId} className="flex flex-wrap items-start justify-between gap-3 py-3" data-testid={`match-${m.enquiryId}`}>
      <div className="min-w-0 text-sm">
        <Link href={`/admin/creative/enquiries?id=${m.enquiryId}`} className="font-medium underline-offset-2 hover:underline">
          {m.name}{m.brand ? `, ${m.brand}` : ""}
        </Link>
        <span className="block text-gray-600">
          {m.fits ? m.reasons.join(" · ") || "Fits this day" : m.reason}
          {!m.contactable && " · Can’t be contacted: request closed without permission for news"}
        </span>
        {m.invitedAt && <span className="block text-green-700">Invited {ukDateTime(m.invitedAt)}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!m.linked && (
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => act(`link-${m.enquiryId}`, `/api/admin/creative/days/${dayId}/matching`, { method: "POST", json: { enquiry_ids: [m.enquiryId] } }, "Linked to this day")}>
            Link to this day
          </Button>
        )}
        {m.mailto && (
          <a href={m.mailto} className="inline-flex h-9 items-center rounded-md border px-3 text-sm hover:bg-gray-50">
            <Mail className="mr-1 h-4 w-4" aria-hidden /> Email {m.invitedAt ? "again" : "invitation"}
          </a>
        )}
        {m.mailto && (
          <Button size="sm" disabled={busy !== null} onClick={() => act(`inv-${m.enquiryId}`, `/api/admin/creative/days/${dayId}/matching/${m.enquiryId}`, { method: "POST" }, `${m.name} marked as invited`)}>
            {busy === `inv-${m.enquiryId}` && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            {m.invitedAt ? "Mark sent again" : "Mark invitation sent"}
          </Button>
        )}
        {m.linked && (
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => act(`un-${m.enquiryId}`, `/api/admin/creative/days/${dayId}/matching/${m.enquiryId}`, { method: "DELETE" }, "Unlinked")}>
            Unlink
          </Button>
        )}
      </div>
    </li>
  );

  return (
    <section id="matching" className="mt-6 rounded-lg border bg-white p-4" aria-labelledby="matching-heading">
      <h2 id="matching-heading" className="text-lg font-semibold">Matching requests</h2>
      <p className="mb-2 text-sm text-gray-600">
        Customers who asked to hear about a date like this one.{" "}
        {data && !data.open && "Publish the day and open it for reservations to invite them."}
        {data?.open && "Send each one the prefilled email from your own mailbox, then mark it sent. Nothing is reserved until they book."}
      </p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!data && !error && <Loader2 className="h-5 w-5 animate-spin text-gray-400" />}
      {data && data.matches.length === 0 && <p className="text-sm text-gray-500">No open requests fit this day.</p>}
      {linked.length > 0 && (
        <>
          <h3 className="mt-3 text-sm font-semibold uppercase text-gray-500">Linked to this day</h3>
          <ul className="divide-y" aria-label="Requests linked to this day">{linked.map(row)}</ul>
        </>
      )}
      {others.length > 0 && (
        <>
          <h3 className="mt-3 text-sm font-semibold uppercase text-gray-500">Other requests that fit</h3>
          <ul className="divide-y" aria-label="Other requests that fit">{others.map(row)}</ul>
        </>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}
