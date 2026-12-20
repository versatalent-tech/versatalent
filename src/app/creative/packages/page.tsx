import type { Metadata } from "next";
import { CtaLink, EmptyNote, PackageCard, PageIntro, Section } from "@/components/creative/public/ui";
import { listPublicPackages } from "@/lib/db/repositories/creative-public";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Production Packages | VersaTalent Creative",
  description:
    "Content packages for fashion and lifestyle brands: shared studio days with a model, photographer and videographer, remote production and private shoots.",
  path: "/creative/packages",
});

export default async function CreativePackagesPage() {
  const packages = await listPublicPackages();
  const shared = packages.filter((p) => !p.exclusive);
  const exclusive = packages.filter((p) => p.exclusive);

  return (
    <>
      <PageIntro title="Production packages">
        <p>
          Shared packages are booked on a published production day: brands share the studio, models, photographer and videographer, and each has exclusive use of its own
          session. Prices are per brand. VersaTalent Management Ltd is not VAT registered, so no VAT is added.
        </p>
      </PageIntro>
      <Section title="Shared production days" intro="Attend in person, or send us your collection for remote production.">
        {shared.length === 0 ? (
          <EmptyNote>Our packages are being finalised. Please check back soon.</EmptyNote>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {shared.map((p) => (
              <PackageCard
                key={p.id}
                pkg={p}
                detailed
                action={<CtaLink href={`/creative/calendar?package=${p.slug}`} variant="outline">See dates for {p.name}</CtaLink>}
              />
            ))}
          </div>
        )}
      </Section>
      {exclusive.length > 0 && (
        <Section title="Private productions" tone="charcoal" intro="Exclusive use of the studio and team, on a date that suits you. Priced by quotation after we check availability.">
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {exclusive.map((p) => (
              <PackageCard
                key={p.id}
                pkg={p}
                detailed
                action={<CtaLink href={`/creative/private-production?package=${p.slug}`}>Request a quotation</CtaLink>}
              />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}
