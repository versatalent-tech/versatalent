import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { getCustomerBooking } from "@/lib/db/repositories/creative-bookings";
import { getCustomerSession } from "@/lib/auth/creative-customer-auth";
import { gbp, longDate, shortTime, PageIntro } from "@/components/creative/public/ui";
import { PrintButton, SignInToSee } from "@/components/creative/public/BookingActions";

export const metadata: Metadata = { title: "Receipt", robots: { index: false } };

const KIND: Record<string, string> = { deposit: "Reservation deposit", full: "Payment in full", balance: "Balance", manual: "Payment", extra: "Additional payment" };

export default async function ReceiptPage({ params }: { params: Promise<{ reference: string }> }) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const [{ reference }, customer] = await Promise.all([params, getCustomerSession()]);
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) notFound();
  if (!customer) {
    return (
      <>
        <PageIntro title="Receipt" />
        <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
          <SignInToSee />
        </div>
      </>
    );
  }
  const b = await getCustomerBooking(customer.id, reference);
  if (!b || b.paidPence === 0) notFound();
  const payments = b.payments.filter((p) => p.outcome === "paid");

  return (
    <div className="mx-auto max-w-3xl px-5 pb-24 pt-32 md:px-8 print:max-w-none print:p-0">
      {/* Only the receipt on paper */}
      <style>{`@media print { body * { visibility: hidden; } #receipt, #receipt * { visibility: visible; } #receipt { position: absolute; inset: 0; color: #000; background: #fff; } }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/creative/bookings/${b.reference}`} className="text-gold underline">
          Back to your booking
        </Link>
        <PrintButton />
      </div>
      <article id="receipt" aria-labelledby="receipt-heading" className="bg-white p-8 text-black">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-black/20 pb-6">
          <div>
            <p className="text-sm font-semibold">VersaTalent Management Ltd</p>
            <p className="text-sm text-gray-600">VersaTalent Creative</p>
          </div>
          <div className="text-right">
            <h1 id="receipt-heading" className="text-2xl font-bold">Receipt</h1>
            <p className="text-sm">Booking {b.reference}</p>
            <p className="text-sm text-gray-600">Issued {longDate(new Date().toISOString())}</p>
          </div>
        </header>
        <section className="mt-6 grid gap-6 text-sm sm:grid-cols-2">
          <div>
            <h2 className="font-semibold">For</h2>
            <p>{customer.name}</p>
            {customer.brand && <p>{customer.brand}</p>}
            <p>{customer.email}</p>
          </div>
          <div>
            <h2 className="font-semibold">Session</h2>
            <p>{b.dayTitle}</p>
            <p>
              {longDate(b.sessionStartsAt)}, {shortTime(b.sessionStartsAt)}–{shortTime(b.sessionEndsAt)}
            </p>
            <p>{b.method === "remote" ? "Remote production" : b.location ?? "In person"}</p>
          </div>
        </section>
        <table className="mt-8 w-full text-sm">
          <caption className="sr-only">What was booked</caption>
          <thead>
            <tr className="border-b border-black/20 text-left">
              <th scope="col" className="py-2">Item</th>
              <th scope="col" className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {b.items.map((i, n) => (
              <tr key={n} className="border-b border-black/10">
                <td className="py-2">{i.quantity > 1 ? `${i.name} × ${i.quantity}` : i.name}</td>
                <td className="py-2 text-right">{gbp(i.totalPence)}</td>
              </tr>
            ))}
            {b.discountPence > 0 && (
              <tr className="border-b border-black/10">
                <td className="py-2">Discount</td>
                <td className="py-2 text-right">−{gbp(b.discountPence)}</td>
              </tr>
            )}
            <tr className="font-semibold">
              <td className="py-2">Total</td>
              <td className="py-2 text-right">{gbp(b.totalPence)}</td>
            </tr>
          </tbody>
        </table>
        <table className="mt-6 w-full text-sm">
          <caption className="sr-only">Payments and refunds</caption>
          <tbody>
            {payments.map((p, i) => (
              <tr key={i} className="border-b border-black/10">
                <td className="py-2">
                  {KIND[p.kind] ?? "Payment"}, {longDate(p.paidAt ?? p.createdAt)}
                </td>
                <td className="py-2 text-right">{gbp(p.amountPence)}</td>
              </tr>
            ))}
            {b.refunds.map((r, i) => (
              <tr key={`r${i}`} className="border-b border-black/10">
                <td className="py-2">Refund, {longDate(r.createdAt)}</td>
                <td className="py-2 text-right">−{gbp(r.amountPence)}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="py-2">Paid{b.refundedPence ? " after refunds" : ""}</td>
              <td className="py-2 text-right">{gbp(b.paidPence - b.refundedPence)}</td>
            </tr>
            {b.reservationStatus === "reserved" && b.balancePence > 0 && (
              <tr>
                <td className="py-2">Still to pay{b.paymentDeadline ? ` by ${longDate(b.paymentDeadline)}` : ""}</td>
                <td className="py-2 text-right">{gbp(b.balancePence)}</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="mt-8 text-xs text-gray-600">
          {b.vatPence ? `Includes VAT of ${gbp(b.vatPence)}.` : "No VAT charged: VersaTalent Management Ltd is not VAT registered."} Card payments are taken by SumUp.
        </p>
      </article>
    </div>
  );
}
