import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { getBookingOptions } from "@/lib/db/repositories/creative-bookings";
import { getCustomerSession } from "@/lib/auth/creative-customer-auth";
import { PageIntro } from "@/components/creative/public/ui";
import { BookingWizard } from "@/components/creative/public/BookingWizard";

export const metadata: Metadata = { title: "Book a session", robots: { index: false } };

export default async function BookPage({ searchParams }: { searchParams: Promise<{ package?: string; day?: string }> }) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const [options, customer, params] = await Promise.all([getBookingOptions(), getCustomerSession(), searchParams]);
  return (
    <>
      <PageIntro title="Book a session">
        Reserve your own session on a shared production day. It takes a few minutes; your session is held for 15 minutes while you pay.
      </PageIntro>
      <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
        <BookingWizard
          options={options}
          customer={customer ? { name: customer.name, email: customer.email, brand: customer.brand, website: customer.website } : null}
          initial={{ packageSlug: typeof params.package === "string" ? params.package : undefined, dayId: typeof params.day === "string" ? params.day : undefined }}
        />
      </div>
    </>
  );
}
