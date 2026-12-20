import type { Metadata } from "next";
import { CtaLink, PageIntro, Section } from "@/components/creative/public/ui";
import { FaqList, StepsList } from "@/components/creative/public/sections";
import { getSiteContent, listCollection } from "@/lib/db/repositories/creative-public";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "How It Works | VersaTalent Creative",
  description:
    "How a VersaTalent Creative production works, from choosing a package and booking a session to the brief, the shoot and your edited content.",
  path: "/creative/how-it-works",
});

export default async function CreativeHowItWorksPage() {
  const [content, faqs] = await Promise.all([getSiteContent(), listCollection("faqs", true)]);
  return (
    <>
      <PageIntro title="How it works" />
      {content.methods && (
        <Section title="Three ways to take part">
          <div className="grid gap-6 md:grid-cols-3">
            {content.methods.items.map((m) => (
              <article key={m.key} className="border-t-2 border-gold pt-5">
                <h3 className="font-creative-display text-2xl tracking-wide text-white">{m.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-gray-300">{m.text}</p>
              </article>
            ))}
          </div>
        </Section>
      )}
      {content.how_it_works && (
        <Section title="From booking to delivery" tone="charcoal">
          <StepsList steps={content.how_it_works.steps} />
        </Section>
      )}
      <Section title="Reservations and confirmation">
        <div className="max-w-3xl space-y-4 text-gray-300">
          <p>
            Shared production days only go ahead when enough brands have booked to cover the studio, models and crew. Until then a reservation is conditional:
            we show each date’s status, and tell you as soon as your production is confirmed.
          </p>
          <p>If a date doesn’t reach its minimum, we’ll offer you another date or a refund of anything you’ve paid.</p>
        </div>
      </Section>
      {faqs.length > 0 && (
        <Section title="Frequently asked questions" tone="charcoal">
          <FaqList items={faqs} />
        </Section>
      )}
      <Section title="Ready to start?">
        <div className="flex flex-wrap gap-3">
          <CtaLink href="/creative/packages">Explore Packages</CtaLink>
          <CtaLink href="/creative/calendar" variant="outline">View Production Dates</CtaLink>
        </div>
      </Section>
    </>
  );
}
