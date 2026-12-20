import type { Metadata } from "next";
import { CtaLink, EmptyNote, PageIntro, Section } from "@/components/creative/public/ui";
import { PortfolioGrid, TestimonialList } from "@/components/creative/public/sections";
import { listCollection } from "@/lib/db/repositories/creative-public";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Portfolio | VersaTalent Creative",
  description:
    "Photography and video produced by VersaTalent Creative for fashion and lifestyle brands, and what those brands say about working with us.",
  path: "/creative/portfolio",
});

export default async function CreativePortfolioPage() {
  const [items, testimonials] = await Promise.all([listCollection("portfolio", true), listCollection("testimonials", true)]);
  return (
    <>
      <PageIntro title="Portfolio" />
      <Section title="Previous productions">
        {items.length === 0 ? (
          <EmptyNote>
            Our first VersaTalent Creative productions are coming soon. We’ll show the work here, with the brands’ permission.
            <div className="mt-4">
              <CtaLink href="/creative/calendar">View Production Dates</CtaLink>
            </div>
          </EmptyNote>
        ) : (
          <PortfolioGrid items={items} />
        )}
      </Section>
      {testimonials.length > 0 && (
        <Section title="What brands say" tone="charcoal">
          <TestimonialList items={testimonials} />
        </Section>
      )}
    </>
  );
}
