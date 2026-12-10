import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { getCustomerSession } from "@/lib/auth/creative-customer-auth";
import { getCustomerQuote } from "@/lib/db/repositories/creative-quotes";
import { NOT_VAT_REGISTERED } from "@/lib/creative/quotes";
import { gbp, longDate, shortTime, PageIntro } from "@/components/creative/public/ui";
import { PrintButton, QuoteAnswer, SignInToSee } from "@/components/creative/public/BookingActions";

export const metadata: Metadata = { title: "Your quotation", robots: { index: false } };
export const dynamic = "force-dynamic";

const METHOD = { in_person: "You bring your products on the day", remote: "You send your products to us" } as const;

/** A private quotation: only the customer signed in with the quote's email can see it */
export default async function QuotePage({ params }: { params: Promise<{ reference: string }> }) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const [{ reference }, customer] = await Promise.all([params, getCustomerSession()]);
  if (!/^VTQ-[A-Z0-9]{6}$/.test(reference)) notFound();
  if (!customer) {
    return (
      <>
        <PageIntro title="Your quotation" />
        <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
          <SignInToSee what="your quotation (use the email address it was sent to)" />
        </div>
      </>
    );
  }
  const q = await getCustomerQuote(customer.id, reference);
  if (!q) notFound();
  const v = q.version;
  const expired = new Date(v.expiresAt) <= new Date();

  return (
    <div className="mx-auto max-w-3xl px-5 pb-24 pt-32 md:px-8 print:max-w-none print:p-0">
      <style>{`@media print { body * { visibility: hidden; } #quote, #quote * { visibility: visible; } #quote { position: absolute; inset: 0; color: #000; background: #fff; } }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/creative/account" className="text-gold underline">Your account</Link>
        <PrintButton />
      </div>

      {q.bookingReference && (
        <div role="status" className="mb-6 border border-gold/60 p-5 print:hidden">
          <p className="font-semibold">{q.amendment ? "We’ve updated your quotation" : "Accepted"}</p>
          <p className="mt-1 text-sm text-gray-300">
            {q.amendment ? "Please review the changes below and accept them to update your booking. " : ""}
            Your booking is <Link className="text-gold underline" href={`/creative/bookings/${q.bookingReference}`}>{q.bookingReference}</Link>.
          </p>
        </div>
      )}
      {!q.open && !q.bookingReference && (
        <div role="status" className="mb-6 border border-white/20 p-5 print:hidden">
          <p className="font-semibold">
            {q.status === "declined" ? "You declined this quotation." : q.status === "withdrawn" ? "This quotation has been withdrawn." : expired || q.status === "expired" ? "This quotation has expired." : "This quotation can’t be accepted now."}
          </p>
          <p className="mt-1 text-sm text-gray-300">Contact us if you’d like an updated quotation.</p>
        </div>
      )}

      <article id="quote" aria-labelledby="quote-heading" className="bg-white p-8 text-black" data-testid="quote">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-black/20 pb-6">
          <div>
            <p className="text-sm font-semibold">VersaTalent Management Ltd</p>
            <p className="text-sm text-black/70">VersaTalent Creative</p>
          </div>
          <div className="text-right">
            <h1 id="quote-heading" className="text-2xl font-semibold">Quotation</h1>
            <p className="text-sm">{q.reference}{v.version > 1 ? ` · version ${v.version}` : ""}</p>
            <p className="text-sm">Valid until {longDate(v.expiresAt)}, {shortTime(v.expiresAt)}</p>
          </div>
        </header>

        <section className="mt-6 grid gap-6 text-sm sm:grid-cols-2">
          <div>
            <p className="font-semibold">For</p>
            <p>{q.customerName}</p>
            {q.customerBrand && <p>{q.customerBrand}</p>}
          </div>
          <div>
            <p className="font-semibold">{v.title}</p>
            <p>{longDate(v.startsAt)}, {shortTime(v.startsAt)}–{shortTime(v.endsAt)}</p>
            <p>{v.locationName ?? "Studio to be confirmed"}</p>
            <p>{METHOD[v.method]}</p>
            {v.models.length > 0 && <p>Models: {v.models.map((m) => m.name).join(", ")}</p>}
          </div>
        </section>

        {(v.requirements || v.deliverables || v.usageRights) && (
          <section className="mt-6 space-y-3 text-sm">
            {v.requirements && <div><p className="font-semibold">Photography and video</p><p className="whitespace-pre-line">{v.requirements}</p></div>}
            {v.deliverables && <div><p className="font-semibold">What you receive</p><p className="whitespace-pre-line">{v.deliverables}</p></div>}
            {v.usageRights && <div><p className="font-semibold">Usage rights</p><p className="whitespace-pre-line">{v.usageRights}</p></div>}
          </section>
        )}

        <table className="mt-8 w-full text-sm">
          <caption className="sr-only">Price</caption>
          <thead>
            <tr className="border-b border-black/20 text-left">
              <th scope="col" className="py-2">Item</th>
              <th scope="col" className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {v.lines.map((l, i) => (
              <tr key={i} className="border-b border-black/10">
                <td className="py-2">{l.quantity > 1 ? `${l.description} × ${l.quantity}` : l.description}</td>
                <td className="py-2 text-right">{gbp(l.quantity * l.unit_pence)}</td>
              </tr>
            ))}
            {v.discountPence > 0 && (
              <tr className="border-b border-black/10">
                <td className="py-2">Discount</td>
                <td className="py-2 text-right">−{gbp(v.discountPence)}</td>
              </tr>
            )}
            <tr className="font-semibold">
              <td className="py-2">Total</td>
              <td className="py-2 text-right">{gbp(v.totalPence)}</td>
            </tr>
            {v.depositPence > 0 && v.depositPence < v.totalPence && (
              <>
                <tr><td className="py-1">Reservation payment, to secure the date</td><td className="py-1 text-right">{gbp(v.depositPence)}</td></tr>
                <tr><td className="py-1">Balance</td><td className="py-1 text-right">{gbp(v.balancePence)}</td></tr>
              </>
            )}
          </tbody>
        </table>
        <p className="mt-4 text-xs text-black/70">{NOT_VAT_REGISTERED}</p>

        <section className="mt-6 border-t border-black/20 pt-4 text-xs">
          <p className="font-semibold">Terms</p>
          <p className="mt-1 whitespace-pre-line">{v.terms}</p>
        </section>
      </article>

      {q.open && (
        <div className="mt-8 space-y-3">
          <p className="text-sm text-gray-300">
            {q.amendment
              ? "Accepting updates your booking to this version."
              : `Accepting books the date. You’ll then pay the reservation payment of ${gbp(v.depositPence < v.totalPence && v.depositPence > 0 ? v.depositPence : v.totalPence)} by card. We confirm the production once the studio, crew and models are checked.`}
          </p>
          <QuoteAnswer reference={q.reference} amendment={q.amendment} />
        </div>
      )}
    </div>
  );
}
