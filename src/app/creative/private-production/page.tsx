import type { Metadata } from "next";
import { PageIntro } from "@/components/creative/public/ui";
import { PrivateProductionForm } from "@/components/creative/public/EnquiryForms";
import { getSiteContent, listPublicModels, listPublicPackages } from "@/lib/db/repositories/creative-public";

export const metadata: Metadata = { title: "Private production" };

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
