"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import { Pill, gbp } from "./shared";
import { PAYMENT_REQUEST_PRESETS } from "@/lib/creative/quotes";
import type { PaymentRequest } from "@/lib/db/repositories/creative-quotes";

const STATUS = { open: "Waiting", paid: "Paid", cancelled: "Cancelled" } as const;
const STYLE = { open: "bg-amber-100 text-amber-900", paid: "bg-green-100 text-green-800", cancelled: "bg-gray-100 text-gray-500" } as const;

/** Extra payment requests on a booking: the customer pays them from their booking page */
export function PaymentRequestsPanel({
  bookingId,
  reference,
  customer,
  live,
  remote,
}: {
  bookingId: string;
  reference: string;
  customer: { name: string; email: string };
  live: boolean;
  remote: boolean;
}) {
  const [list, setList] = useState<PaymentRequest[] | null>(null);
  const [returnCharge, setReturnCharge] = useState(0);
  const [form, setForm] = useState({ preset: "", reason: "", amount: "", due: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/api/admin/creative/bookings/${bookingId}/payment-requests`;

  const load = useCallback(() => {
    api<PaymentRequest[]>(base).then(setList).catch((e) => setMsg({ ok: false, text: errorMessage(e) }));
  }, [base]);
  useEffect(load, [load]);
  useEffect(() => {
    if (remote) api<{ settings?: { returnChargePence?: number } }>(`/api/admin/creative/bookings/${bookingId}/garments`).then((g) => setReturnCharge(g.settings?.returnChargePence ?? 0)).catch(() => {});
  }, [bookingId, remote]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      load();
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const mailto = (r: PaymentRequest) => {
    const subject = encodeURIComponent(`VersaTalent Creative ${reference}: payment requested`);
    const text = encodeURIComponent(
      `Hello ${customer.name},\n\nWe’ve added a payment request to your booking ${reference}: ${r.reason}, ${gbp(r.amountPence)}${r.dueDate ? `, due by ${r.dueDate}` : ""}.\n\nYou can pay it by card from your booking page:\n${window.location.origin}/creative/bookings/${reference}\n\nBest wishes,\nVersaTalent Creative`
    );
    return `mailto:${customer.email}?subject=${subject}&body=${text}`;
  };

  return (
    <section className="mt-6 border-t pt-4" aria-labelledby={`requests-${bookingId}`} data-testid="payment-requests">
      <h3 id={`requests-${bookingId}`} className="mb-2 font-semibold">Extra payment requests</h3>
      {list && list.length > 0 && (
        <ul className="mb-3 space-y-1 text-sm">
          {list.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {r.reason} · {gbp(r.amountPence)}
                {r.dueDate && <span className="text-gray-500"> · due {r.dueDate}</span>}
              </span>
              <span className="flex items-center gap-2">
                <Pill className={STYLE[r.status]}>{STATUS[r.status]}</Pill>
                {r.status === "open" && (
                  <>
                    <Button asChild size="sm" variant="outline"><a href={mailto(r)}><Mail className="mr-1 h-3 w-3" />Tell the customer</a></Button>
                    <Button size="sm" variant="ghost" className="text-red-700" disabled={busy} onClick={() => window.confirm(`Cancel “${r.reason}”?`) && run(() => api(`${base}/${r.id}`, { method: "DELETE" }), "Cancelled")}>Cancel</Button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {live ? (
        <form
          className="flex flex-wrap items-end gap-2"
          aria-label="Request an extra payment"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => api(base, { method: "POST", json: { reason: form.reason, amount_pence: Math.round(Number(form.amount || "0") * 100), due_date: form.due || null } }),
              "Requested: the customer can pay it from their booking page"
            ).then(() => setForm({ preset: "", reason: "", amount: "", due: "" }));
          }}
        >
          <Field label="For">
            <select
              className={selectClass}
              value={form.preset}
              onChange={(e) => {
                const preset = e.target.value;
                const amount = preset === PAYMENT_REQUEST_PRESETS[0] && returnCharge ? (returnCharge / 100).toFixed(2) : form.amount;
                setForm({ ...form, preset, reason: preset || form.reason, amount });
              }}
            >
              <option value="">Something else</option>
              {PAYMENT_REQUEST_PRESETS.filter((p) => remote || p !== PAYMENT_REQUEST_PRESETS[0]).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Reason"><Input required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
          <Field label="Amount (£)"><Input required type="number" min={1} step="0.01" className="w-28" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="Due by"><Input type="date" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} /></Field>
          <Button type="submit" size="sm" disabled={busy}>Request</Button>
        </form>
      ) : (
        <p className="text-xs text-gray-500">Extra payments can be requested once the booking is reserved.</p>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}
