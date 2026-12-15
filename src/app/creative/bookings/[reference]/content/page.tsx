import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { getCustomerDelivery, type CustomerDelivery } from "@/lib/db/repositories/creative-finals";
import { BookingError } from "@/lib/db/repositories/creative-bookings";
import { getCustomerSession } from "@/lib/auth/creative-customer-auth";
import { PageIntro, longDate } from "@/components/creative/public/ui";
import { SignInToSee } from "@/components/creative/public/BookingActions";
import { ContentDownloads } from "@/components/creative/public/ContentDownloads";

export const metadata: Metadata = { title: "Your content", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ContentPage({ params }: { params: Promise<{ reference: string }> }) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const [{ reference }, customer] = await Promise.all([params, getCustomerSession()]);
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) notFound();
  if (!customer) {
    return (
      <>
        <PageIntro title="Your content" />
        <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
          <SignInToSee />
        </div>
      </>
    );
  }
  let d: CustomerDelivery | null = null;
  let waiting = false;
  try {
    d = await getCustomerDelivery(customer.id, reference);
    if (!d) notFound();
  } catch (error) {
    if (error instanceof BookingError && error.code === "DELIVERY_NOT_READY") waiting = true;
    else throw error;
  }

  return (
    <>
      <PageIntro title="Your content">
        Booking {reference}.{d ? ` Delivered ${longDate(d.deliveredAt)}.` : ""}
        {d?.keepUntil && !d.removedAt ? ` Available until ${longDate(d.keepUntil)}.` : ""}
      </PageIntro>
      <div className="mx-auto max-w-6xl space-y-6 px-5 pb-24 md:px-8">
        <p>
          <Link href={`/creative/bookings/${reference}`} className="text-gold underline">
            Back to your booking
          </Link>
        </p>
        {waiting || !d ? (
          <p className="border border-white/15 p-5 text-gray-300" data-testid="content-waiting">
            Your edited content isn’t ready yet. We’ll let you know as soon as it is.
          </p>
        ) : d.removedAt ? (
          <p className="border border-white/15 p-5 text-gray-300" data-testid="content-removed">
            Your files were removed on {longDate(d.removedAt)}, as planned. Your licence still applies to copies you downloaded. Contact us if you need the files
            again.
          </p>
        ) : (
          <ContentDownloads initial={d} />
        )}
      </div>
    </>
  );
}
