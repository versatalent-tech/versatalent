import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { confirmPendingBookingPayments, getCustomerBooking } from "@/lib/db/repositories/creative-bookings";
import { getCustomerSession } from "@/lib/auth/creative-customer-auth";
import { getCustomerBrief } from "@/lib/db/repositories/creative-briefs";
import { getCustomerGarments } from "@/lib/db/repositories/creative-garments";
import { getGallerySummary } from "@/lib/db/repositories/creative-galleries";
import { getDeliverySummary } from "@/lib/db/repositories/creative-finals";
import { getCustomerLicence } from "@/lib/db/repositories/creative-licences";
import { LicenceCard } from "@/components/creative/public/LicenceCard";
import { GARMENT_STATUS_LABELS } from "@/lib/creative/garments";
import { customerSwapQuestions } from "@/lib/db/repositories/creative-running";
import { customerPaymentRequests } from "@/lib/db/repositories/creative-quotes";
import { BRIEF_STATUS_LABELS } from "@/lib/creative/brief";
import { PAYMENT_LABELS } from "@/lib/creative/booking-schemas";
import { gbp, longDate, shortTime, METHOD_NAMES, PageIntro } from "@/components/creative/public/ui";
import { BookingProgress, OfferAnswer, PayButton, PaymentCheck, SignInToSee, SwapAnswer } from "@/components/creative/public/BookingActions";

export const metadata: Metadata = { title: "Your booking", robots: { index: false } };

const PRODUCTION_LABELS: Record<string, string> = {
  open: "Awaiting confirmation",
  confirmed: "Confirmed",
  closed: "Awaiting confirmation",
  postponed: "Postponed",
  cancelled: "Cancelled",
  completed: "Completed",
};

export default async function BookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ reference: string }>;
  searchParams: Promise<{ paid?: string; payerror?: string }>;
}) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const [{ reference }, query, customer] = await Promise.all([params, searchParams, getCustomerSession()]);
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) notFound();

  if (!customer) {
    return (
      <>
        <PageIntro title="Your booking" />
        <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
          <SignInToSee />
        </div>
      </>
    );
  }

  // Back from SumUp: read the payment back from SumUp (returning here alone never counts as paid)
  if (query.paid === "1") await confirmPendingBookingPayments(customer.id, reference);
  const [b, brief, garments, swaps, requests] = await Promise.all([
    getCustomerBooking(customer.id, reference),
    getCustomerBrief(customer.id, reference).catch(() => null),
    getCustomerGarments(customer.id, reference).catch(() => null),
    customerSwapQuestions(customer.id, reference).catch(() => []),
    customerPaymentRequests(customer.id, reference).catch(() => []),
  ]);
  if (!b) notFound();
  const [gallery, delivery, licence] = await Promise.all([
    getGallerySummary(b.id).catch(() => null),
    getDeliverySummary(b.id).catch(() => null),
    getCustomerLicence(customer.id, reference).catch(() => null),
  ]);

  const pendingPayment = b.payments.some((p) => p.outcome === "pending");
  const paid = b.paidPence > 0;
  const kept = b.paidPence - b.refundedPence;
  const reserved = b.reservationStatus === "reserved";
  const production = reserved ? PRODUCTION_LABELS[b.dayStatus] ?? "Awaiting confirmation" : null;
  const balanceDue = reserved && b.balancePence > 0 && !["cancelled", "postponed", "completed"].includes(b.dayStatus);
  const paymentHeadline =
    b.refundedPence > 0
      ? b.refundedPence >= b.paidPence
        ? "Refunded"
        : "Partly refunded"
      : paid
        ? b.paidPence >= b.totalPence
          ? "Paid in full"
          : "Deposit received"
        : PAYMENT_LABELS[b.paymentStatus];
  const productionHeadline =
    production ??
    ({ postponed: "Postponed", cancelled: "Cancelled", needs_resolution: "We’ll be in touch" } as Record<string, string>)[b.reservationStatus] ??
    "Not reserved yet";

  return (
    <>
      <PageIntro title={`Booking ${b.reference}`}>
        {b.packageName} · {b.dayTitle} · {longDate(b.sessionStartsAt)}, {shortTime(b.sessionStartsAt)}–{shortTime(b.sessionEndsAt)}
      </PageIntro>
      <div className="mx-auto max-w-6xl space-y-10 px-5 pb-24 md:px-8">
        <BookingProgress reservationStatus={b.reservationStatus} dayStatus={b.dayStatus} briefApproved={brief?.status === "approved" || !!brief?.approved} balancePaid={b.paidPence - b.refundedPence >= b.totalPence}
          garments={garments?.applies ? { received: !!garments.shipment?.receivedAt, returned: !!garments.shipment?.returnConfirmedAt } : undefined}
          editingStatus={b.editingStatus}
          bookingCompleted={!!b.completedAt}
        />

        {delivery && reserved && (
          <section aria-labelledby="content-card-heading" className="flex flex-wrap items-center justify-between gap-4 border border-gold/60 p-5" data-testid="content-card">
            <div>
              <h2 id="content-card-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Your content</h2>
              <p className="mt-2 font-creative-display text-3xl tracking-wide">
                {delivery.removedAt ? "Files removed" : `${delivery.files} ready to download`}
              </p>
              <p className="mt-1 text-sm text-gray-300">
                Delivered {longDate(delivery.deliveredAt)}.
                {delivery.removedAt
                  ? ` Your files were removed on ${longDate(delivery.removedAt)}, as planned. Contact us if you need them again.`
                  : delivery.keepUntil
                    ? ` Available until ${longDate(delivery.keepUntil)}.`
                    : ""}
              </p>
              {delivery.warning && delivery.keepUntil && (
                <p className="mt-2 text-sm font-semibold text-gold" role="note" data-testid="retention-warning">
                  Download your files before {longDate(delivery.keepUntil)}: they’ll be removed after that.
                </p>
              )}
            </div>
            {!delivery.removedAt && (
              <Link href={`/creative/bookings/${b.reference}/content`} className="border border-gold bg-gold px-6 py-3 text-sm font-semibold uppercase tracking-wider text-black hover:bg-transparent hover:text-gold">
                Download your content
              </Link>
            )}
          </section>
        )}

        {licence && reserved && <LicenceCard initial={licence} />}

        {gallery?.status === "open" && reserved && (
          <section aria-labelledby="proofs-card-heading" className="flex flex-wrap items-center justify-between gap-4 border border-gold/60 p-5" data-testid="proofs-card">
            <div>
              <h2 id="proofs-card-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Your proofs</h2>
              <p className="mt-2 font-creative-display text-3xl tracking-wide">{gallery.count} to review</p>
              <p className="mt-1 text-sm text-gray-300">
                Choose the photographs to edit{gallery.selectionDueAt ? ` by ${longDate(gallery.selectionDueAt)}, ${shortTime(gallery.selectionDueAt)}` : ""}.
              </p>
            </div>
            <Link href={`/creative/bookings/${b.reference}/proofs`} className="border border-gold bg-gold px-6 py-3 text-sm font-semibold uppercase tracking-wider text-black hover:bg-transparent hover:text-gold">
              See your proofs
            </Link>
          </section>
        )}

        <section aria-label="Status" className="grid gap-4 md:grid-cols-2">
          <div className="border border-white/15 p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Payment</p>
            <p className="mt-2 font-creative-display text-3xl tracking-wide" data-testid="payment-status">
              {paymentHeadline}
            </p>
            <p className="mt-1 text-sm text-gray-300">
              Paid {gbp(b.paidPence)} of {gbp(b.totalPence)}
              {b.refundedPence > 0 ? ` · ${gbp(b.refundedPence)} refunded` : ""}
              {balanceDue && paid ? ` · ${gbp(b.balancePence)} to pay${b.paymentDeadline ? ` by ${longDate(b.paymentDeadline)}` : ""}` : ""}
            </p>
          </div>
          <div className="border border-white/15 p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Production date</p>
            <p className="mt-2 font-creative-display text-3xl tracking-wide" data-testid="production-status">
              {productionHeadline}
            </p>
            <p className="mt-1 text-sm text-gray-300">
              {production === "Confirmed"
                ? "VersaTalent has confirmed this production."
                : production
                  ? "Your session is reserved. The production goes ahead once VersaTalent confirms the day; this page will show it."
                  : b.reservationStatus === "postponed"
                    ? "This production day has been postponed. Your payment is safe: you can move to another session, or have a full refund."
                    : b.reservationStatus === "cancelled"
                      ? b.cancelReason ?? "This booking is cancelled."
                      : b.reservationStatus === "needs_resolution"
                        ? "Our team needs to sort something out with your booking."
                        : "Your session is reserved only once your payment is received."}
            </p>
          </div>
        </section>

        {query.paid === "1" && pendingPayment && <PaymentCheck reference={b.reference} />}

        {requests
          .filter((r) => r.status === "open")
          .map((r) => (
            <section key={r.id} aria-labelledby={`request-${r.id}`} className="space-y-3 border border-gold/60 p-5" data-testid="payment-request">
              <h2 id={`request-${r.id}`} className="font-creative-display text-3xl tracking-wide">Payment requested</h2>
              <p>
                {r.reason}: <strong>{gbp(r.amountPence)}</strong>
                {r.dueDate && <> · please pay by {longDate(`${r.dueDate}T12:00:00Z`)}</>}
              </p>
              {["reserved", "needs_resolution", "postponed"].includes(b.reservationStatus) ? (
                <PayButton reference={b.reference} label={`Pay ${gbp(r.amountPence)}`} path={`/api/creative/bookings/${b.reference}/payment-requests/${r.id}`} />
              ) : (
                <p className="text-sm text-gray-300">Contact us about this payment.</p>
              )}
            </section>
          ))}

        {swaps.map((q) => (
          <section key={q.id} aria-labelledby={`swap-${q.id}`} className="space-y-3 border border-gold/60 p-5" data-testid="swap-question">
            <h2 id={`swap-${q.id}`} className="font-creative-display text-3xl tracking-wide">A change of model</h2>
            <p>
              {q.outgoing} can no longer work on your session. We’d like <strong>{q.replacement}</strong> to take their place.
            </p>
            <p className="text-sm text-gray-300">
              Nothing changes unless you say yes. Please answer by <strong>{longDate(q.replyBy)}, {shortTime(q.replyBy)}</strong>. If you’d rather not, we’ll contact you to move your session or refund you in full.
            </p>
            <SwapAnswer reference={b.reference} id={q.id} replacement={q.replacement} />
          </section>
        ))}

        {b.offer && (
          <section aria-labelledby="offer-heading" className="space-y-3 border border-gold/60 p-5" data-testid="offer">
            <h2 id="offer-heading" className="font-creative-display text-3xl tracking-wide">A new session for you</h2>
            <p>
              We’re offering you <strong>{b.offer.dayTitle}</strong>, {longDate(b.offer.startsAt)}, {shortTime(b.offer.startsAt)}–{shortTime(b.offer.endsAt)}
              {b.offer.location ? ` at ${b.offer.location}` : ""}. It’s kept for you until <strong>{longDate(b.offer.replyBy)}, {shortTime(b.offer.replyBy)}</strong>.
            </p>
            {b.offer.note && <p className="whitespace-pre-line text-sm text-gray-300">{b.offer.note}</p>}
            <p className="text-sm text-gray-300">
              Accept and your booking moves there with everything you’ve paid. Decline and your booking is cancelled and we refund {gbp(kept)} in full.
            </p>
            <OfferAnswer reference={b.reference} refund={gbp(kept)} />
          </section>
        )}

        {b.reservationStatus === "postponed" && !b.offer && (
          <div role="status" className="border border-gold/60 p-5">
            <p className="font-semibold">We’ll offer you another session</p>
            <p className="mt-1 text-sm text-gray-300">
              Our team will contact you with a new date, and it will appear here for you to accept. If none suits you, you’ll get a full refund of {gbp(kept)}. We’ll only offer a credit if you want one.
            </p>
          </div>
        )}

        {(b.reservationStatus === "cancelled" || b.reservationStatus === "needs_resolution") && kept > 0 && (
          <div role="status" className="border border-gold/60 p-5" data-testid="refund-due">
            <p className="font-semibold">{gbp(kept)} to be refunded</p>
            <p className="mt-1 text-sm text-gray-300">
              {b.reservationStatus === "needs_resolution"
                ? "Your session was no longer available by the time the payment arrived. Our team will contact you to offer another session or a full refund. Nothing more is taken from you."
                : "We refund it to the card you paid with, and this page shows it once it’s done."}
            </p>
          </div>
        )}

        {b.reservationStatus === "held" && b.holdLive && b.dueNowPence > 0 && !(query.paid === "1" && pendingPayment) && (
          <div className="space-y-3 border border-white/15 p-5">
            <p>
              Your session is held until <strong>{shortTime(b.holdExpiresAt!)}</strong>. Pay {gbp(b.dueNowPence)} to reserve it.
            </p>
            {query.payerror === "1" && <p className="text-sm text-red-300">We couldn’t open the payment page just now. Please try again.</p>}
            <PayButton reference={b.reference} label={`Pay ${gbp(b.dueNowPence)}`} />
          </div>
        )}

        {(b.reservationStatus === "expired" || (b.reservationStatus === "held" && !b.holdLive)) && b.dueNowPence > 0 && !pendingPayment && (
          <div className="space-y-3 border border-white/15 p-5">
            <p>Your 15-minute hold ran out before payment. If the session is still free, you can hold it again and pay now.</p>
            <PayButton reference={b.reference} label={`Hold again and pay ${gbp(b.dueNowPence)}`} />
            <p className="text-sm text-gray-400">
              Or <Link href="/creative/book" className="text-gold underline">start a new booking</Link>.
            </p>
          </div>
        )}

        {balanceDue && paid && !(query.paid === "1" && pendingPayment) && (
          <div className="space-y-3 border border-white/15 p-5" data-testid="balance">
            <p>
              {gbp(b.balancePence)} left to pay{b.paymentDeadline ? `, by ${longDate(b.paymentDeadline)}` : " before the production date"}.
            </p>
            <PayButton reference={b.reference} label={`Pay the balance, ${gbp(b.balancePence)}`} />
          </div>
        )}

        {brief?.available && (
          <section aria-labelledby="brief-card-heading" className="flex flex-wrap items-center justify-between gap-4 border border-white/15 p-5" data-testid="brief-card">
            <div>
              <h2 id="brief-card-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Creative brief</h2>
              <p className="mt-2 font-creative-display text-3xl tracking-wide">{BRIEF_STATUS_LABELS[brief.status]}</p>
              <p className="mt-1 text-sm text-gray-300">
                {brief.status === "changes_requested"
                  ? "The team has asked for a few changes."
                  : brief.status === "approved"
                    ? "The team will plan your session from it."
                    : brief.open
                      ? `Due by ${longDate(brief.dueAt)}, ${shortTime(brief.dueAt)}.`
                      : "The deadline has passed. You can still send us a change request."}
              </p>
            </div>
            <Link href={`/creative/bookings/${b.reference}/brief`} className="border border-gold px-6 py-3 text-sm font-semibold uppercase tracking-wider text-gold hover:bg-gold hover:text-black">
              {brief.open && brief.status !== "approved" && brief.status !== "submitted" ? "Fill in your brief" : "View your brief"}
            </Link>
          </section>
        )}

        {garments?.applies && reserved && (
          <section aria-labelledby="garments-card-heading" className="flex flex-wrap items-center justify-between gap-4 border border-white/15 p-5" data-testid="garments-card">
            <div>
              <h2 id="garments-card-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Your garments</h2>
              <p className="mt-2 font-creative-display text-3xl tracking-wide">{GARMENT_STATUS_LABELS[garments.status]}</p>
              <p className="mt-1 text-sm text-gray-300">
                {garments.status === "not_registered" || garments.status === "awaiting_shipment"
                  ? garments.dueAt
                    ? `Tell us what you’re sending and post it to arrive by ${longDate(garments.dueAt)}.`
                    : "Tell us what you’re sending, then post it to us."
                  : garments.status === "in_transit"
                    ? "We’ll check everything when it arrives."
                    : garments.status === "issue"
                      ? "We found a problem with something you sent: see the details."
                      : garments.status === "returning"
                        ? `Tracking: ${garments.shipment?.returnTracking ?? ""}`
                        : garments.status === "returned"
                          ? "Everything is back with you."
                          : "Checked and stored safely until your production."}
              </p>
            </div>
            <Link href={`/creative/bookings/${b.reference}/garments`} className="border border-gold px-6 py-3 text-sm font-semibold uppercase tracking-wider text-gold hover:bg-gold hover:text-black">
              {garments.editable && !garments.shipment?.sentAt ? "Add your items" : "View your items"}
            </Link>
          </section>
        )}

        {(paid || reserved) && (
          <div className="flex flex-wrap gap-4 text-sm">
            {paid && (
              <Link href={`/creative/bookings/${b.reference}/receipt`} className="text-gold underline">
                Receipt
              </Link>
            )}
            {reserved && (
              <a href={`/api/creative/bookings/${b.reference}/calendar`} className="text-gold underline">
                Add to your calendar
              </a>
            )}
          </div>
        )}

        <section aria-labelledby="details-heading" className="grid gap-8 md:grid-cols-2">
          <div>
            <h2 id="details-heading" className="font-creative-display text-3xl tracking-wide">Details</h2>
            <dl className="mt-4 grid grid-cols-[150px_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-gray-400">Taking part</dt>
              <dd>{METHOD_NAMES[b.method]}</dd>
              <dt className="text-gray-400">Session</dt>
              <dd>
                {longDate(b.sessionStartsAt)}, {shortTime(b.sessionStartsAt)}–{shortTime(b.sessionEndsAt)}
              </dd>
              {b.location && (
                <>
                  <dt className="text-gray-400">Where</dt>
                  <dd>{b.location}</dd>
                </>
              )}
              {b.method === "remote" && b.garmentDeadline && (
                <>
                  <dt className="text-gray-400">Send products by</dt>
                  <dd>{longDate(b.garmentDeadline)}</dd>
                </>
              )}
              <dt className="text-gray-400">Models</dt>
              <dd>{b.models.length ? b.models.join(", ") : "Our team will confirm casting"}</dd>
              <dt className="text-gray-400">Brand</dt>
              <dd>{String(b.details.brand ?? "")}</dd>
            </dl>
          </div>
          <div>
            <h2 className="font-creative-display text-3xl tracking-wide">Price</h2>
            <dl className="mt-4 space-y-1 text-sm">
              {b.items.map((i) => (
                <div key={i.name} className="flex justify-between gap-4">
                  <dt className="text-gray-300">{i.quantity > 1 ? `${i.name} × ${i.quantity}` : i.name}</dt>
                  <dd>{gbp(i.totalPence)}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-4 text-gray-400">
                <dt>VAT</dt>
                <dd>{b.vatPence ? gbp(b.vatPence) : "None (not VAT registered)"}</dd>
              </div>
              <div className="flex justify-between gap-4 border-t border-white/15 pt-2 font-semibold">
                <dt>Total</dt>
                <dd>{gbp(b.totalPence)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-gray-300">Paid</dt>
                <dd>{gbp(b.paidPence)}</dd>
              </div>
              {b.refundedPence > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-gray-300">Refunded</dt>
                  <dd>{gbp(b.refundedPence)}</dd>
                </div>
              )}
            </dl>
          </div>
        </section>

        <details className="border border-white/15 p-5">
          <summary className="cursor-pointer font-semibold text-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold">The terms you accepted</summary>
          <p className="mt-2 text-xs text-gray-400">Accepted {longDate(b.termsAcceptedAt)}, {shortTime(b.termsAcceptedAt)}</p>
          <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-gray-300">{b.termsText}</div>
        </details>

        <p className="text-sm text-gray-400">
          Questions about your booking? <Link href="/creative#contact" className="text-gold underline">Contact us</Link> and quote {b.reference}.{" "}
          <Link href="/creative/account" className="text-gold underline">All your bookings</Link>
        </p>
      </div>
    </>
  );
}
