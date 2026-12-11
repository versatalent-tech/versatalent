import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { getCustomerGallery, type CustomerGallery } from "@/lib/db/repositories/creative-galleries";
import { BookingError } from "@/lib/db/repositories/creative-bookings";
import { getCustomerSession } from "@/lib/auth/creative-customer-auth";
import { PageIntro, longDate, shortTime } from "@/components/creative/public/ui";
import { SignInToSee } from "@/components/creative/public/BookingActions";
import { ProofGallery } from "@/components/creative/public/ProofGallery";

export const metadata: Metadata = { title: "Your proofs", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ProofsPage({ params }: { params: Promise<{ reference: string }> }) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const [{ reference }, customer] = await Promise.all([params, getCustomerSession()]);
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) notFound();
  if (!customer) {
    return (
      <>
        <PageIntro title="Your proofs" />
        <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
          <SignInToSee />
        </div>
      </>
    );
  }
  let g: CustomerGallery | null = null;
  let closed = false;
  try {
    g = await getCustomerGallery(customer.id, reference);
    if (!g) notFound();
  } catch (error) {
    if (error instanceof BookingError && (error.code === "GALLERY_NOT_OPEN" || error.code === "MEDIA_STORAGE_OFF")) closed = true;
    else throw error;
  }

  return (
    <>
      <PageIntro title="Your proofs">
        Booking {reference}.{" "}
        {g?.selectionDueAt ? `Choose the photographs you’d like edited by ${longDate(g.selectionDueAt)}, ${shortTime(g.selectionDueAt)}. You can mark favourites and leave comments too.` : ""}
      </PageIntro>
      <div className="mx-auto max-w-6xl space-y-6 px-5 pb-24 md:px-8">
        <p>
          <Link href={`/creative/bookings/${reference}`} className="text-gold underline">
            Back to your booking
          </Link>
        </p>
        {closed || !g ? (
          <p className="border border-white/15 p-5 text-gray-300" data-testid="proofs-closed">
            Your proofs aren’t open at the moment. We’ll let you know as soon as they’re ready.
          </p>
        ) : (
          <>
            <p className="text-sm text-gray-400">
              These are watermarked previews at reduced size, so you can choose. Your edited photographs and videos come without
              watermarks once they’re finished.
            </p>
            <ProofGallery initial={g} />
          </>
        )}
      </div>
    </>
  );
}
