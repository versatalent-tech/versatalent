import type { Metadata } from "next";
import { PageIntro } from "@/components/creative/public/ui";
import { AvailabilityForm } from "@/components/creative/public/EnquiryForms";
import { listPublicModels, listPublicPackages } from "@/lib/db/repositories/creative-public";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Register Your Availability | VersaTalent Creative",
  description:
    "Tell us when your brand could join a VersaTalent Creative production day, and we'll let you know when a date that suits you opens.",
  path: "/creative/availability",
});

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default async function CreativeAvailabilityPage({ searchParams }: { searchParams: Promise<{ package?: string; date?: string }> }) {
  const { package: pkgSlug, date } = await searchParams;
  const [models, packages] = await Promise.all([listPublicModels(), listPublicPackages()]);
  return (
    <>
      <PageIntro title="Register your availability">
        <p>
          Can’t find a production date that works? Tell us when you’re free and what you’re looking for. This doesn’t reserve a studio, model or place: we use
          these requests to plan new production days, and contact you when one fits.
        </p>
      </PageIntro>
      <div className="mx-auto max-w-4xl px-5 pb-24 pt-8 md:px-8">
        <AvailabilityForm
          packages={packages.map((p) => ({ value: p.slug, label: p.name }))}
          models={models.map((m) => ({ value: m.name, label: m.name }))}
          initialDate={date && DATE.test(date) ? date : null}
          initialPackage={pkgSlug ?? null}
        />
      </div>
    </>
  );
}
