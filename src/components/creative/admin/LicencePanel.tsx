"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, api, errorMessage } from "@/components/crm/shared";
import { Pill, gbp, londonDateTime } from "./shared";
import type { StaffLicenceView, UsageRequest } from "@/lib/db/repositories/creative-licences";

const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
const dayInput = (isoTime: string | null) => (isoTime ? new Date(isoTime).toLocaleDateString("en-CA", { timeZone: "Europe/London" }) : "");

const REQUEST_LABELS: Record<UsageRequest["status"], string> = {
  open: "Waiting for us",
  quoted: "Priced, waiting for payment",
  granted: "Granted",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

/**
 * The booking's licence, extended usage, completion and how long its files
 * are kept (step 5d). Admins and managers.
 */
export function LicencePanel({ bookingId }: { bookingId: string }) {
  const [v, setV] = useState<StaffLicenceView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [coverage, setCoverage] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [keepUntil, setKeepUntil] = useState("");
  const [answer, setAnswer] = useState<Record<string, { price: string; text: string; ends: string; note: string }>>({});
  const base = `/api/admin/creative/bookings/${bookingId}/licence`;

  const show = useCallback((d: StaffLicenceView) => {
    setV(d);
    setCoverage(d.licence?.coverage ?? "");
    setEndsOn(d.licence?.endsOn ?? "");
    setKeepUntil(dayInput(d.keepUntil));
  }, []);
  const load = useCallback(() => {
    api<StaffLicenceView>(base).then(show).catch((e) => setError(errorMessage(e)));
  }, [base, show]);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<StaffLicenceView>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      show(await fn());
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p role="alert" className="mt-5 text-sm text-red-700">{error}</p>;
  if (!v) return <Loader2 className="mt-5 h-5 w-5 animate-spin text-gray-400" />;
  const l = v.licence;
  if (!l && !v.completedAt) return null;
  const edits = l
    ? {
        ...(coverage.trim() !== l.coverage ? { coverage } : {}),
        ...(endsOn && endsOn !== l.endsOn ? { ends_on: endsOn } : {}),
        ...(keepUntil && keepUntil !== dayInput(v.keepUntil) ? { keep_until: keepUntil } : {}),
      }
    : {};
  const a = (id: string) => answer[id] ?? { price: "", text: "", ends: "", note: "" };
  const setA = (id: string, change: Partial<{ price: string; text: string; ends: string; note: string }>) => setAnswer((all) => ({ ...all, [id]: { ...a(id), ...change } }));

  return (
    <section aria-labelledby={`licence-heading-${bookingId}`} className="mt-5 space-y-3" data-testid="licence-panel">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`licence-heading-${bookingId}`} className="font-semibold">Licence and completion</h3>
        {l && <Pill className={l.active ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-800"}>{l.active ? `Licence until ${longDay(l.endsOn)}` : `Licence ended ${longDay(l.endsOn)}`}</Pill>}
        <Pill className={v.completedAt ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-800"}>
          {v.completedAt ? `Completed ${londonDateTime(v.completedAt)}` : "Not completed yet"}
        </Pill>
      </div>
      <p className="text-sm text-gray-600">
        {v.finalsRemovedAt
          ? `Final files removed ${londonDateTime(v.finalsRemovedAt)}.`
          : v.keepUntil
            ? `Final files kept until ${londonDateTime(v.keepUntil)}.`
            : ""}
        {v.proofsRemovedAt ? ` Proofs removed ${londonDateTime(v.proofsRemovedAt)}.` : ""}
        {!v.completedAt ? " Completed once delivered, paid in full, no extra payment open and, for remote bookings, the garments’ return confirmed." : ""}
      </p>

      {l && (
        <div className="space-y-2 rounded border p-3 text-sm">
          {v.fromQuote && (
            <p className="rounded bg-amber-50 px-2 py-1 text-amber-900" data-testid="licence-quote-hint">
              Booked from a quotation: what’s covered is the quote’s usage rights. Check the end date matches the period agreed there (it starts at the default length).
            </p>
          )}
          <p>
            {l.licensee} · from {longDay(l.startsOn)}
            {l.updatedBy ? ` · last changed by ${l.updatedBy}` : ""}
          </p>
          <Field label="What’s covered">
            <textarea className="w-full rounded border px-2 py-1" rows={2} maxLength={2000} value={coverage} onChange={(e) => setCoverage(e.target.value)} />
          </Field>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Licence ends">
              <Input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
            </Field>
            <Field label="Keep final files until">
              <Input type="date" value={keepUntil} onChange={(e) => setKeepUntil(e.target.value)} disabled={!!v.finalsRemovedAt} />
            </Field>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || Object.keys(edits).length === 0}
              onClick={() => act(() => api(base, { method: "PATCH", json: edits }), "Licence updated")}
            >
              Save
            </Button>
          </div>
          {l.extensions.length > 0 && (
            <ul className="list-disc pl-5 text-gray-700">
              {l.extensions.map((x, i) => (
                <li key={i}>
                  {x.text}
                  {x.endsOn ? `, until ${longDay(x.endsOn)}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {l && l.requests.length > 0 && (
        <div className="space-y-3 rounded border p-3 text-sm" data-testid="usage-requests-admin">
          <h4 className="font-semibold">Extended usage requests</h4>
          {l.requests.map((r) => (
            <div key={r.id} className="space-y-1 border-t pt-2 first:border-t-0 first:pt-0">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.kindLabels.join(", ")}</span>
                <Pill className={r.status === "granted" ? "bg-green-100 text-green-800" : r.status === "open" || r.status === "quoted" ? "bg-amber-100 text-amber-900" : "bg-gray-100 text-gray-700"}>
                  {REQUEST_LABELS[r.status]}
                </Pill>
                <span className="text-gray-500">{londonDateTime(r.createdAt)}</span>
              </p>
              <p className="whitespace-pre-wrap text-gray-800">{r.details}</p>
              {r.grantText && (
                <p className="text-gray-600">
                  {r.pricePence ? `${gbp(r.pricePence)} · ` : ""}
                  {r.grantText}
                  {r.grantEndsOn ? `, until ${longDay(r.grantEndsOn)}` : ""}
                  {r.decidedBy ? ` · ${r.decidedBy}` : ""}
                </p>
              )}
              {r.staffNote && <p className="text-gray-600">Reply: {r.staffNote}</p>}
              {r.status === "open" && (
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="What’s granted">
                    <Input className="w-72" value={a(r.id).text} onChange={(e) => setA(r.id, { text: e.target.value })} placeholder="e.g. Paid social ads in the UK" />
                  </Field>
                  <Field label="Until (optional)">
                    <Input type="date" value={a(r.id).ends} onChange={(e) => setA(r.id, { ends: e.target.value })} />
                  </Field>
                  <Field label="Price (£)">
                    <Input type="number" min={1} step="0.01" className="w-28" value={a(r.id).price} onChange={(e) => setA(r.id, { price: e.target.value })} />
                  </Field>
                  <Button
                    size="sm"
                    disabled={busy || a(r.id).text.trim().length < 3 || !(Number(a(r.id).price) >= 1)}
                    onClick={() =>
                      act(
                        () =>
                          api(`${base}/requests/${r.id}`, {
                            method: "PATCH",
                            json: { action: "quote", price_pence: Math.round(Number(a(r.id).price) * 100), grant_text: a(r.id).text, grant_ends_on: a(r.id).ends || null },
                          }),
                        "Price sent as a payment request"
                      )
                    }
                  >
                    Send price
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || a(r.id).text.trim().length < 3}
                    onClick={() =>
                      act(() => api(`${base}/requests/${r.id}`, { method: "PATCH", json: { action: "grant", grant_text: a(r.id).text, grant_ends_on: a(r.id).ends || null } }), "Added to the licence")
                    }
                  >
                    Grant free
                  </Button>
                  <Field label="Or decline, saying why">
                    <Input className="w-64" value={a(r.id).note} onChange={(e) => setA(r.id, { note: e.target.value })} />
                  </Field>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy || a(r.id).note.trim().length < 3}
                    onClick={() => act(() => api(`${base}/requests/${r.id}`, { method: "PATCH", json: { action: "decline", staff_note: a(r.id).note } }), "Declined")}
                  >
                    Decline
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>
          {msg.text}
        </p>
      )}
    </section>
  );
}
