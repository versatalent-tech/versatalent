import type { Metadata } from "next";
import { PageIntro } from "@/components/creative/public/ui";
import { PrivateProductionForm } from "@/components/creative/public/EnquiryForms";
import { getSiteContent, listPublicModels, listPublicPackages } from "@/lib/db/repositories/creative-public";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Private Production | VersaTalent Creative",
  description:
    "Request a private production: exclusive use of the studio, models and crew on a date that suits your brand, priced by quotation.",
  path: "/creative/private-production",
});

export default async function CreativePrivateProductionPage({ searchParams }: { searchParams: Promise<{ package?: string }> }) {
  const { package: pkgSlug } = await searchParams;
  const [content, models, packages] = await Promise.all([getSiteContent(), listPublicModels(), listPublicPackages()]);
  const pkg = packages.find((p) => p.slug === pkgSlug);
  const intro = content.private_production;
  return (
    <>
      <PageIntro title={intro?.heading ?? "Request a private production"}>
        {intro?.text && <p className="whitespace-pre-line">{intro.text}</p>}
      </PageIntro>
      <div className="mx-auto max-w-4xl px-5 pb-24 pt-8 md:px-8">
        <PrivateProductionForm models={models.map((m) => ({ value: m.name, label: m.name }))} packageName={pkg?.name ?? null} />
      </div>
    </>
  );
}
