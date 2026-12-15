"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, api, errorMessage, formatMoney, selectClass } from "@/components/crm/shared";
import { CreativeShell, FeatureOff, Pill, londonDateTime, londonTime, useCreativeViewer } from "@/components/creative/admin/shared";
import { PAYMENT_LABELS, RESERVATION_LABELS } from "@/lib/creative/booking-schemas";
import type { AdminBooking } from "@/lib/db/repositories/creative-bookings";
import { BookingAdminActions } from "@/components/creative/admin/BookingActions";
import { BriefPanel } from "@/components/creative/admin/BriefPanel";
import { GarmentPanel } from "@/components/creative/admin/GarmentPanel";
import { PaymentRequestsPanel } from "@/components/creative/admin/PaymentRequestsPanel";
import { GalleryPanel } from "@/components/creative/admin/GalleryPanel";
import { FinalsPanel } from "@/components/creative/admin/FinalsPanel";
import { LicencePanel } from "@/components/creative/admin/LicencePanel";

const RES_STYLES: Record<string, string> = {
  held: "bg-blue-100 text-blue-800",
  reserved: "bg-green-100 text-green-800",
  postponed: "bg-amber-100 text-amber-900",
  needs_resolution: "bg-red-100 text-red-800",
  cancelled: "bg-gray-100 text-gray-700",
  expired: "bg-gray-100 text-gray-500",
};
const METHOD: Record<string, string> = { in_person: "In person", remote: "Remote" };
const CASTING: Record<string, string> = { chosen: "Chosen by the customer", fixed: "Everyone on the day", preferences: "Preferences (team casts)" };
const DETAIL_LABELS: [string, string][] = [
  ["brand", "Brand"], ["website", "Website"], ["socials", "Social media"], ["product_category", "Product category"], ["outfits", "Outfits or products"],
  ["sizes", "Sizes"], ["measurements", "Garment measurements"], ["aesthetic", "Aesthetic"], ["audience", "Audience"], ["objectives", "What it's for"],
  ["usage", "Usage"], ["formats", "Formats"], ["preferences", "Creative preferences"], ["references", "References"],
];

const money = (p: number) => formatMoney(p);
const reservationLabel = (b: AdminBooking) => (b.reservationStatus === "held" && !b.holdLive ? "Hold ran out" : RESERVATION_LABELS[b.reservationStatus]);

function BookingPanel({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [b, setB] = useState<AdminBooking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  // Refunds, recorded payments, cancelling and moving bookings are admins' (the server enforces it)
  const seesMoney = !!useCreativeViewer()?.money;
  useEffect(() => {
    api<AdminBooking>(`/api/admin/creative/bookings/${id}`).then(setB).catch((e) => setError(errorMessage(e)));
  }, [id, version]);
  useEffect(() => setB(null), [id]);
  const reload = () => {
    setVersion((v) => v + 1);
    onChanged();
  };
  if (error) return <p role="alert" className="text-red-700">{error}</p>;
  if (!b) return <Loader2 className="h-6 w-6 animate-spin text-gray-400" />;
  const subject = encodeURIComponent(`VersaTalent Creative: your booking ${b.reference}`);
  return (
    <section className="rounded-lg border bg-white p-5" aria-labelledby="booking-heading" data-testid="booking-panel">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-wider text-gray-500">{b.reference} · booked {londonDateTime(b.createdAt)}</p>
          <h2 id="booking-heading" className="text-xl font-semibold">{b.customer.name}{b.customer.brand ? `, ${b.customer.brand}` : ""}</h2>
          <p className="text-sm text-gray-600">
            <Link className="underline" href={`/admin/creative/days/${b.dayId}`}>{b.dayTitle}</Link> · {londonDateTime(b.sessionStartsAt)}–{londonTime(b.sessionEndsAt)} · {METHOD[b.method]}
          </p>
        </div>
        <Button asChild size="sm">
          <a href={`mailto:${b.customer.email}?subject=${subject}`}><Mail className="mr-2 h-4 w-4" />Email the customer</a>
        </Button>
      </div>
      {b.resolutionNote && <p role="status" className="mt-4 rounded bg-red-50 p-3 text-sm text-red-900"><strong>Needs you:</strong> {b.resolutionNote}</p>}
      {b.refundDuePence > 0 && <p role="status" className="mt-4 rounded bg-red-50 p-3 text-sm text-red-900"><strong>Refund due:</strong> {money(b.refundDuePence)}. Refund it in SumUp, then record it below.</p>}
      {b.balanceOverdue && <p role="status" className="mt-4 rounded bg-amber-50 p-3 text-sm text-amber-900"><strong>Balance overdue:</strong> {money(b.balanceDuePence)} was due {londonDateTime(b.paymentDeadline!)}.</p>}
      {b.cancelReason && <p className="mt-4 text-sm text-gray-700">Cancelled: {b.cancelReason}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Pill className={RES_STYLES[b.reservationStatus]}>{reservationLabel(b)}</Pill>
        <Pill className="bg-gray-100 text-gray-800">{PAYMENT_LABELS[b.paymentStatus]}</Pill>
        <Pill className="bg-gray-100 text-gray-800">Day: {b.dayStatus === "confirmed" ? "confirmed" : b.dayStatus === "open" ? "awaiting confirmation" : b.dayStatus}</Pill>
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[11rem_1fr]">
        <dt className="text-gray-500">Email</dt><dd><a className="underline" href={`mailto:${b.customer.email}`}>{b.customer.email}</a></dd>
        {b.customer.phone && (<><dt className="text-gray-500">Phone</dt><dd><a className="underline" href={`tel:${b.customer.phone}`}>{b.customer.phone}</a></dd></>)}
        <dt className="text-gray-500">Package</dt><dd>{b.packageName}</dd>
        <dt className="text-gray-500">Casting</dt><dd>{CASTING[b.casting]}{b.models.length ? `: ${b.models.join(", ")}` : ""}</dd>
        {b.modelPreferences && (<><dt className="text-gray-500">Casting notes</dt><dd className="whitespace-pre-line">{b.modelPreferences}</dd></>)}
        {DETAIL_LABELS.filter(([k]) => b.details[k] != null && b.details[k] !== "").map(([k, label]) => (
          <div key={k} className="contents"><dt className="text-gray-500">{label}</dt><dd className="whitespace-pre-line break-words">{String(b.details[k])}</dd></div>
        ))}
      </dl>
      <h3 className="mt-5 font-semibold">Money</h3>
      <table className="mt-2 w-full text-sm">
        <tbody>
          {b.items?.map((i) => (
            <tr key={i.name} className="border-b"><td className="py-1">{i.quantity > 1 ? `${i.name} × ${i.quantity}` : i.name}</td><td className="py-1 text-right">{money(i.totalPence)}</td></tr>
          ))}
          {b.discountPence > 0 && <tr><td className="py-1">Discount</td><td className="py-1 text-right">−{money(b.discountPence)}</td></tr>}
          <tr className="font-semibold"><td className="py-1">Total</td><td className="py-1 text-right">{money(b.totalPence)}</td></tr>
          <tr><td className="py-1 text-gray-600">{b.paymentChoice === "deposit" ? "Deposit" : "Paying in full"}</td><td className="py-1 text-right text-gray-600">{money(b.paymentChoice === "deposit" ? b.depositPence : b.totalPence)}</td></tr>
          <tr><td className="py-1">Paid</td><td className="py-1 text-right">{money(b.paidPence)}</td></tr>
          {b.refundedPence > 0 && <tr><td className="py-1">Refunded</td><td className="py-1 text-right">{money(b.refundedPence)}</td></tr>}
        </tbody>
      </table>
      {b.payments && b.payments.length > 0 && (
        <>
          <h3 className="mt-5 font-semibold">SumUp payments</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {b.payments.map((p) => (
              <li key={p.checkoutId} className="flex flex-wrap justify-between gap-2">
                <span>{p.kind} · {money(p.amountPence)} · {p.outcome}{p.transactionCode ? ` · ${p.transactionCode}` : ""}</span>
                <span className="text-gray-500">{londonDateTime(p.paidAt ?? p.createdAt)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {b.refunds && b.refunds.length > 0 && (
        <>
          <h3 className="mt-5 font-semibold">Refunds recorded</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {b.refunds.map((r) => (
              <li key={r.reference} className="flex flex-wrap justify-between gap-2">
                <span>{money(r.amountPence)} · {r.reference} · {r.reason}{r.recordedBy ? ` · ${r.recordedBy}` : ""}</span>
                <span className="text-gray-500">{londonDateTime(r.createdAt)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {b.offers && b.offers.length > 0 && (
        <>
          <h3 className="mt-5 font-semibold">Sessions offered</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {b.offers.map((o) => (
              <li key={o.id} className="flex flex-wrap justify-between gap-2">
                <span>{o.dayTitle} · {londonDateTime(o.startsAt)} · {o.status}</span>
                <span className="text-gray-500">reply by {londonDateTime(o.replyBy)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <BriefPanel key={`${b.id}:${version}`} bookingId={b.id} />
      {b.method === "remote" && <GarmentPanel key={`g:${b.id}:${version}`} bookingId={b.id} email={b.customer.email} name={b.customer.name} />}
      <GalleryPanel key={`p:${b.id}:${version}`} bookingId={b.id} />
      {b.reservationStatus === "reserved" && <FinalsPanel key={`f:${b.id}:${version}`} bookingId={b.id} />}
      {b.reservationStatus === "reserved" && <LicencePanel key={`l:${b.id}:${version}`} bookingId={b.id} />}
      <PaymentRequestsPanel
        key={`r:${b.id}:${version}`}
        bookingId={b.id}
        reference={b.reference}
        customer={{ name: b.customer.name, email: b.customer.email }}
        live={["reserved", "needs_resolution", "postponed"].includes(b.reservationStatus)}
        remote={b.method === "remote"}
      />
      {seesMoney && <BookingAdminActions booking={b} onDone={reload} />}
      <p className="mt-5 text-xs text-gray-500">
        Confirm, postpone or cancel a whole day from its page in Production days: its bookings follow. Production days are never confirmed by payments.
      </p>
    </section>
  );
}

function BookingsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const selectedId = params.get("id");
  const seesMoney = !!useCreativeViewer()?.money;
  const customerId = params.get("customer");
  const dayId = params.get("day");
  const scope = `${customerId ? `&customer=${customerId}` : ""}${dayId ? `&day=${dayId}` : ""}`;
  const [status, setStatus] = useState("active");
  const [list, setList] = useState<AdminBooking[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState(false);

  const load = useCallback(async () => {
    try {
      setList(await api<AdminBooking[]>(`/api/admin/creative/bookings?status=${status}${scope}`));
      setError(null);
    } catch (err) {
      const message = errorMessage(err);
      if (/not switched on/.test(message)) setOff(true);
      else setError(message);
    }
  }, [status, scope]);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <CreativeShell title="Bookings" subtitle="Sessions customers have booked online. A booking counts as paid only once SumUp confirms it.">
      {off && <FeatureOff />}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!off && (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border bg-white p-3">
          <Field label="Show">
            <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">Current (not abandoned)</option>
              <option value="needs_resolution">Needs you</option>
              {seesMoney && <option value="refund_due">Refund due</option>}
              <option value="awaiting_reply">Waiting for a reply to an offer</option>
              <option value="balance_due">Balance to pay</option>
              <option value="postponed">Postponed</option>
              <option value="brief_review">Brief to review</option>
              <option value="brief_missing">Brief not sent</option>
              <option value="garments_due">Garments not received</option>
              <option value="garments_held">Garments with us</option>
              <option value="garment_issues">Garment issues</option>
              <option value="reserved">Reserved</option>
              <option value="held">Waiting for payment</option>
              <option value="cancelled">Cancelled</option>
              <option value="expired">Abandoned</option>
              <option value="all">All</option>
            </select>
          </Field>
          {(customerId || dayId) && <Button variant="ghost" size="sm" onClick={() => router.replace("/admin/creative/bookings")}>Show all bookings</Button>}
        </div>
      )}
      {!off && !list && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {list && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div>
            {list.length === 0 ? (
              <p className="rounded-lg border bg-white p-6 text-gray-600">No bookings.</p>
            ) : (
              <ul className="divide-y overflow-hidden rounded-lg border bg-white" aria-label="Bookings">
                {list.map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => router.replace(`/admin/creative/bookings?id=${b.id}${scope}`, { scroll: false })}
                      aria-current={b.id === selectedId ? "true" : undefined}
                      className={`block w-full p-3 text-left text-sm hover:bg-gray-50 ${b.id === selectedId ? "bg-amber-50" : ""}`}
                      data-testid={`booking-${b.reference}`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-medium">{b.reference} · {b.customer.name}</span>
                        <Pill className={RES_STYLES[b.reservationStatus]}>{reservationLabel(b)}</Pill>
                      </span>
                      <span className="mt-0.5 block text-xs text-gray-500">
                        {b.dayTitle} · {londonDateTime(b.sessionStartsAt)} · {b.packageName} · {money(b.paidPence)} of {money(b.totalPence)}
                        {b.refundDuePence > 0 && ` · refund due ${money(b.refundDuePence)}`}
                        {b.openOffer && ` · offer open until ${londonDateTime(b.openOffer.replyBy)}`}
                        {b.balanceOverdue && " · balance overdue"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>{selectedId ? <BookingPanel id={selectedId} onChanged={load} /> : <p className="rounded-lg border bg-white p-6 text-gray-600">Choose a booking to see the details.</p>}</div>
        </div>
      )}
    </CreativeShell>
  );
}

export default function CreativeBookingsPage() {
  return (
    <Suspense>
      <BookingsInner />
    </Suspense>
  );
}
