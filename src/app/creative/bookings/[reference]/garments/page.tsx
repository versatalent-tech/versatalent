import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { getCustomerGarments } from "@/lib/db/repositories/creative-garments";
import { getCustomerSession } from "@/lib/auth/creative-customer-auth";
import { CONDITION_LABELS, GARMENT_STATUS_LABELS, ISSUE_KIND_LABELS, OUTCOME_LABELS } from "@/lib/creative/garments";
import { PageIntro, gbp, longDate, shortTime } from "@/components/creative/public/ui";
import { SignInToSee } from "@/components/creative/public/BookingActions";
import { GarmentsForm } from "@/components/creative/public/GarmentsForm";

export const metadata: Metadata = { title: "Your garments", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function GarmentsPage({ params }: { params: Promise<{ reference: string }> }) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const [{ reference }, customer] = await Promise.all([params, getCustomerSession()]);
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) notFound();
  if (!customer) {
    return (
      <>
        <PageIntro title="Your garments" />
        <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
          <SignInToSee />
        </div>
      </>
    );
  }
  const g = await getCustomerGarments(customer.id, reference);
  if (!g) notFound();
  const s = g.shipment;

  return (
    <>
      <PageIntro title="Your garments">Booking {g.reference}. The items you send us for your remote production.</PageIntro>
      <div className="mx-auto max-w-3xl space-y-8 px-5 pb-24 md:px-8">
        <p>
          <Link href={`/creative/bookings/${g.reference}`} className="text-gold underline">
            Back to your booking
          </Link>
        </p>
        {!g.applies ? (
          <p role="status" className="border border-white/15 p-5">
            Garment tracking is for remote productions. For an in-person session, bring your items with you on the day.
          </p>
        ) : (
          <>
            <section aria-label="Garment status" className="space-y-2 border border-white/15 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Status</p>
              <p className="font-creative-display text-3xl tracking-wide" data-testid="garments-status">
                {GARMENT_STATUS_LABELS[g.status]}
              </p>
              <ul className="space-y-1 text-sm text-gray-300">
                {g.dueAt && !s?.receivedAt && <li>Due with us by {longDate(g.dueAt)}, {shortTime(g.dueAt)}.</li>}
                {s?.sentAt && <li>You sent them on {longDate(s.sentAt)}{s.inboundTracking ? `, tracking ${s.inboundTracking}` : ""}{s.inboundCourier ? ` (${s.inboundCourier})` : ""}.</li>}
                {s?.expectedOn && !s.receivedAt && <li>We expect them on {longDate(`${s.expectedOn}T12:00:00Z`)}.</li>}
                {s?.receivedAt && <li>We received them on {longDate(s.receivedAt)}.</li>}
                {s?.returnedAt && (
                  <li data-testid="garments-return">
                    We sent them back on {longDate(s.returnedAt)}, tracking {s.returnTracking}
                    {s.returnCourier ? ` (${s.returnCourier})` : ""}.{s.returnConfirmedAt ? ` Delivered ${longDate(s.returnConfirmedAt)}.` : ""}
                  </li>
                )}
              </ul>
            </section>

            {!s?.receivedAt && (
              <section aria-labelledby="where-heading" className="space-y-3 border border-white/15 p-5">
                <h2 id="where-heading" className="font-creative-display text-3xl tracking-wide">Where to send them</h2>
                <p className="whitespace-pre-line" data-testid="garments-address">{g.settings.address}</p>
                {g.settings.instructions && <p className="whitespace-pre-line text-sm text-gray-300">{g.settings.instructions}</p>}
                <p className="text-sm text-gray-300">
                  Put your booking reference, {g.reference}, on the parcel.
                  {g.settings.returnChargePence > 0 ? ` Returning your items costs ${gbp(g.settings.returnChargePence)}.` : ""}
                </p>
              </section>
            )}

            {g.issues.length > 0 && (
              <section aria-labelledby="issues-heading" className="space-y-3 border border-gold/60 p-5" data-testid="garments-issues">
                <h2 id="issues-heading" className="font-creative-display text-3xl tracking-wide">Something we need to tell you</h2>
                <ul className="space-y-4">
                  {g.issues.map((i) => (
                    <li key={i.id} className="space-y-1 text-sm">
                      <p className="font-semibold">
                        {ISSUE_KIND_LABELS[i.kind]}
                        {i.garmentName ? `: ${i.garmentName}` : ""} · found {longDate(i.foundAt)}
                      </p>
                      <p className="whitespace-pre-line text-gray-200">{i.description}</p>
                      <p className="text-gray-300">
                        {i.status === "open" ? "We’re looking into it." : `Outcome: ${OUTCOME_LABELS[i.outcome]}${i.agreedPence !== null ? `, ${gbp(i.agreedPence)}` : ""}.`}
                        {i.status === "closed" ? " Closed." : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <GarmentsForm view={g} />

            {s?.receivedAt && g.items.some((i) => i.condition) && (
              <p className="text-xs text-gray-400">
                Condition on arrival: {Object.entries(CONDITION_LABELS).map(([k, v]) => `${v} (${g.items.filter((i) => i.condition === k).length})`).join(", ")}.
              </p>
            )}
          </>
        )}
      </div>
    </>
  );
}
