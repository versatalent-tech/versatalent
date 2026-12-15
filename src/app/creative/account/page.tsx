import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { listCustomerBookings } from "@/lib/db/repositories/creative-bookings";
import { listCustomerQuotes } from "@/lib/db/repositories/creative-quotes";
import { getCustomerSession } from "@/lib/auth/creative-customer-auth";
import { PAYMENT_LABELS, RESERVATION_LABELS } from "@/lib/creative/booking-schemas";
import { gbp, longDate, shortTime, CtaLink, PageIntro } from "@/components/creative/public/ui";
import { SignOutButton } from "@/components/creative/public/AccountForms";
import { SignInToSee } from "@/components/creative/public/BookingActions";
import { PartnershipCard } from "@/components/creative/public/PartnershipCard";
import { confirmPendingPartnershipPayments, getCustomerPartnership } from "@/lib/db/repositories/creative-partnerships";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const customer = await getCustomerSession();
  if (!customer) {
    return (
      <>
        <PageIntro title="Your account">Sign in to see your VersaTalent Creative bookings, or create an account.</PageIntro>
        <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
          <SignInToSee />
        </div>
      </>
    );
  }
  // Brand partnerships (6c): back from paying, check the payment before showing the card
  const partnerships = await isFeatureEnabled("creative_partnerships");
  if (partnerships && (await searchParams).paid === "partnership") await confirmPendingPartnershipPayments(customer.id).catch(() => undefined);
  const [bookings, quotes, partnership] = await Promise.all([
    listCustomerBookings(customer.id),
    listCustomerQuotes(customer.id).catch(() => []),
    partnerships ? getCustomerPartnership(customer.id).catch(() => null) : null,
  ]);
  return (
    <>
      <PageIntro title="Your account">
        Signed in as {customer.name} ({customer.email}).
      </PageIntro>
      <div className="mx-auto max-w-6xl space-y-8 px-5 pb-24 md:px-8">
        <div className="flex flex-wrap gap-3">
          <CtaLink href="/creative/book">Book a session</CtaLink>
          <SignOutButton />
        </div>
        {partnership && <PartnershipCard partnership={partnership} />}
        {quotes.length > 0 && (
          <section aria-labelledby="quotes-heading" data-testid="account-quotes">
            <h2 id="quotes-heading" className="font-creative-display text-3xl tracking-wide">Your quotations</h2>
            <ul className="mt-4 space-y-2">
              {quotes.map((q) => (
                <li key={q.reference} className="flex flex-wrap items-center justify-between gap-2 border border-white/15 p-4">
                  <span>
                    <Link className="text-gold underline" href={`/creative/quotes/${q.reference}`}>{q.reference}</Link> · {q.title}
                  </span>
                  <span className="text-sm text-gray-300">{q.open ? "Waiting for your answer" : q.status === "accepted" ? "Accepted" : q.status === "declined" ? "Declined" : "Closed"}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-labelledby="bookings-heading">
          <h2 id="bookings-heading" className="font-creative-display text-3xl tracking-wide">Your bookings</h2>
          {bookings.length === 0 ? (
            <p className="mt-4 text-gray-300">You haven’t made a booking yet.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {bookings.map((b) => (
                <li key={b.reference}>
                  <Link href={`/creative/bookings/${b.reference}`} className="block border border-white/15 p-4 hover:border-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                    <span className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-creative-display text-2xl tracking-wide">{b.dayTitle}</span>
                      <span className="text-sm text-gray-400">{b.reference}</span>
                    </span>
                    <span className="block text-sm text-gray-300">
                      {b.packageName} · {longDate(b.sessionStartsAt)}, {shortTime(b.sessionStartsAt)}
                    </span>
                    <span className="mt-1 block text-sm">
                      {b.reservationStatus === "held" && !b.holdLive ? "Hold ran out" : RESERVATION_LABELS[b.reservationStatus]} ·{" "}
                      {b.creditPaid && b.totalPence === 0 ? (
                        "Paid with a partnership credit"
                      ) : (
                        <>
                          {PAYMENT_LABELS[b.paymentStatus]} · {gbp(b.paidPence)} of {gbp(b.totalPence)} paid{b.creditPaid ? " (package paid with a credit)" : ""}
                        </>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <p className="text-sm text-gray-400">
          Need to change your password or details? <Link href="/creative#contact" className="text-gold underline">Contact us</Link>.
        </p>
      </div>
    </>
  );
}
