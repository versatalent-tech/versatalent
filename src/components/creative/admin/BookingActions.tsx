"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, api, errorMessage, formatMoney, selectClass } from "@/components/crm/shared";
import { londonDate, londonDateTime, londonTime, poundsText, toPence } from "./shared";
import type { AdminBooking } from "@/lib/db/repositories/creative-bookings";
import type { OfferCandidate } from "@/lib/db/repositories/creative-production";

type Msg = { ok: boolean; text: string } | null;

function useAction(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      onDone();
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, msg, run, setMsg };
}

function Message({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>
      {msg.text}
    </p>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="rounded border p-3">
      <summary className="cursor-pointer font-medium">{title}</summary>
      <div className="mt-3 space-y-3">{children}</div>
    </details>
  );
}

/** Default reply-by: 7 days from now, but at least 2 days before the session and by the day's booking deadline */
function defaultReplyBy(c: OfferCandidate | undefined): { date: string; time: string } {
  const week = Date.now() + 7 * 86_400_000;
  let limit = c ? new Date(c.startsAt).getTime() - 2 * 86_400_000 : Infinity;
  if (c?.bookingDeadline) limit = Math.min(limit, new Date(c.bookingDeadline).getTime());
  // Normally 18:00 a week ahead; when the session is sooner, the latest quarter hour before the cap
  if (limit - week > 86_400_000) return { date: londonDate(new Date(week).toISOString()), time: "18:00" };
  const at = new Date(Math.floor((limit - 60_000) / 900_000) * 900_000).toISOString();
  return { date: londonDate(at), time: londonTime(at) };
}

function OfferForm({ booking, onDone }: { booking: AdminBooking; onDone: () => void }) {
  const [candidates, setCandidates] = useState<OfferCandidate[] | null>(null);
  const [slotId, setSlotId] = useState("");
  const [replyBy, setReplyBy] = useState(defaultReplyBy(undefined));
  const [note, setNote] = useState("");
  const { busy, msg, run, setMsg } = useAction(onDone);
  useEffect(() => {
    api<OfferCandidate[]>(`/api/admin/creative/bookings/${booking.id}/offers`)
      .then(setCandidates)
      .catch((e) => setMsg({ ok: false, text: errorMessage(e) }));
  }, [booking.id, setMsg]);
  const chosen = candidates?.find((c) => c.slotId === slotId);
  if (!candidates) return <Loader2 className="h-5 w-5 animate-spin text-gray-400" />;
  if (candidates.length === 0) {
    return <p className="text-sm text-gray-600">No free sessions offer this package and way of taking part at least 2 days ahead. Open another day first.</p>;
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            api(`/api/admin/creative/bookings/${booking.id}/offers`, {
              method: "POST",
              json: { slot_id: slotId, reply_by_date: replyBy.date, reply_by_time: replyBy.time, note: note.trim() || null },
            }),
          "Session offered. It's held for the customer until the reply-by date; email them so they know."
        );
      }}
    >
      <Field label="Session to offer">
        <select
          className={selectClass}
          value={slotId}
          required
          onChange={(e) => {
            setSlotId(e.target.value);
            setReplyBy(defaultReplyBy(candidates.find((c) => c.slotId === e.target.value)));
          }}
        >
          <option value="">Choose a session</option>
          {candidates.map((c) => (
            <option key={c.slotId} value={c.slotId} disabled={!c.modelsOk}>
              {c.dayTitle} · {londonDateTime(c.startsAt)}
              {c.dayStatus === "confirmed" ? " · confirmed" : ""}
              {c.modelsOk ? "" : " · their models aren't on this day"}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Reply by (date)" hint="The session and models are held until then">
          <Input type="date" value={replyBy.date} required onChange={(e) => setReplyBy({ ...replyBy, date: e.target.value })} />
        </Field>
        <Field label="Reply by (time, UK)">
          <Input type="time" value={replyBy.time} required onChange={(e) => setReplyBy({ ...replyBy, time: e.target.value })} />
        </Field>
      </div>
      <Field label="Note for the customer (optional)">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Button type="submit" size="sm" disabled={busy || !chosen}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Offer this session
      </Button>
      <Message msg={msg} />
    </form>
  );
}

function OpenOffer({ booking, onDone }: { booking: AdminBooking; onDone: () => void }) {
  const offer = booking.openOffer!;
  const [replyBy, setReplyBy] = useState({ date: londonDate(offer.replyBy), time: londonTime(offer.replyBy) });
  const { busy, msg, run } = useAction(onDone);
  return (
    <div className="space-y-3 rounded border border-amber-200 bg-amber-50 p-3 text-sm" data-testid="open-offer">
      <p>
        Offered <strong>{offer.dayTitle}</strong>, {londonDateTime(offer.startsAt)}. Waiting for a reply until <strong>{londonDateTime(offer.replyBy)}</strong>.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="New reply-by date">
          <Input type="date" value={replyBy.date} onChange={(e) => setReplyBy({ ...replyBy, date: e.target.value })} />
        </Field>
        <Field label="Time (UK)">
          <Input type="time" value={replyBy.time} onChange={(e) => setReplyBy({ ...replyBy, time: e.target.value })} />
        </Field>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            run(
              () => api(`/api/admin/creative/offers/${offer.id}`, { method: "PATCH", json: { reply_by_date: replyBy.date, reply_by_time: replyBy.time } }),
              "Reply-by date changed"
            )
          }
        >
          Change reply-by
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="text-red-700"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Withdraw this offer? The session is released for other customers.")) {
              run(() => api(`/api/admin/creative/offers/${offer.id}`, { method: "DELETE" }), "Offer withdrawn");
            }
          }}
        >
          Withdraw offer
        </Button>
      </div>
      <Message msg={msg} />
    </div>
  );
}

function RefundForm({ booking, onDone }: { booking: AdminBooking; onDone: () => void }) {
  const refundable = booking.paidPence - booking.refundedPence;
  const [amount, setAmount] = useState(poundsText(booking.refundDuePence || refundable));
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState(booking.reservationStatus === "cancelled" ? "Booking cancelled" : "");
  const { busy, msg, run } = useAction(onDone);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const pence = toPence(amount, "Amount");
          if (!pence) throw new Error("Enter the amount refunded");
          await api(`/api/admin/creative/bookings/${booking.id}/refunds`, { method: "POST", json: { amount_pence: pence, reference, reason } });
        }, "Refund recorded");
      }}
    >
      <p className="text-sm text-gray-600">
        Make the refund in SumUp first, then record it here. Up to {formatMoney(refundable)} can be refunded.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount refunded (£)">
          <Input inputMode="decimal" value={amount} required onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="SumUp refund reference">
          <Input value={reference} required onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
      <Field label="Reason">
        <Input value={reason} required onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button type="submit" size="sm" disabled={busy}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Record refund
      </Button>
      <Message msg={msg} />
    </form>
  );
}

function ManualPaymentForm({ booking, onDone }: { booking: AdminBooking; onDone: () => void }) {
  const [amount, setAmount] = useState(poundsText(booking.totalPence - booking.paidPence));
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const { busy, msg, run } = useAction(onDone);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const pence = toPence(amount, "Amount");
          if (!pence) throw new Error("Enter the amount received");
          await api(`/api/admin/creative/bookings/${booking.id}/payments`, { method: "POST", json: { amount_pence: pence, reference, note: note.trim() || null } });
        }, "Payment recorded");
      }}
    >
      <p className="text-sm text-gray-600">For money received another way, such as a bank transfer. Card payments through SumUp are recorded automatically.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount received (£)">
          <Input inputMode="decimal" value={amount} required onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Payment reference">
          <Input value={reference} required onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
      <Field label="Note (optional)">
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Button type="submit" size="sm" disabled={busy}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Record payment
      </Button>
      <Message msg={msg} />
    </form>
  );
}

function CancelForm({ booking, onDone }: { booking: AdminBooking; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, msg, run } = useAction(onDone);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!window.confirm(`Cancel ${booking.reference}? The session and models are released. Anything paid shows as a refund due.`)) return;
        run(() => api(`/api/admin/creative/bookings/${booking.id}/cancel`, { method: "POST", json: { reason } }), "Booking cancelled");
      }}
    >
      <Field label="Reason (the customer sees it)">
        <Input value={reason} required minLength={3} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button type="submit" size="sm" variant="outline" className="text-red-700" disabled={busy}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Cancel booking
      </Button>
      <Message msg={msg} />
    </form>
  );
}

/** What staff can do with a booking now */
export function BookingAdminActions({ booking, onDone }: { booking: AdminBooking; onDone: () => void }) {
  const status = booking.reservationStatus;
  const canOffer = (status === "postponed" || status === "needs_resolution") && !booking.openOffer;
  const canRefund = booking.paidPence > booking.refundedPence;
  const canRecordPayment = (status === "reserved" || status === "postponed") && booking.paidPence < booking.totalPence;
  const canCancel = !["cancelled", "expired"].includes(status);
  return (
    <section aria-label="Actions" className="mt-5 space-y-2">
      <h3 className="font-semibold">Actions</h3>
      {booking.openOffer && <OpenOffer booking={booking} onDone={onDone} />}
      {canOffer && (
        <Panel title="Offer another session">
          <OfferForm booking={booking} onDone={onDone} />
        </Panel>
      )}
      {canRefund && (
        <Panel title={booking.refundDuePence ? `Record a refund (${formatMoney(booking.refundDuePence)} due)` : "Record a refund"}>
          <RefundForm booking={booking} onDone={onDone} />
        </Panel>
      )}
      {canRecordPayment && (
        <Panel title="Record a payment received another way">
          <ManualPaymentForm booking={booking} onDone={onDone} />
        </Panel>
      )}
      {canCancel && (
        <Panel title="Cancel this booking">
          <CancelForm booking={booking} onDone={onDone} />
        </Panel>
      )}
      {!booking.openOffer && !canOffer && !canRefund && !canRecordPayment && !canCancel && <p className="text-sm text-gray-600">Nothing to do.</p>}
    </section>
  );
}
