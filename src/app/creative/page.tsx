import type { Metadata } from "next";
import { CtaLink, DayCard, EmptyNote, ModelCard, PackageCard, Section } from "@/components/creative/public/ui";
import { FaqList, ContactBlock, PortfolioGrid, StepsList, TestimonialList } from "@/components/creative/public/sections";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { getSiteContent, listCollection, listPublicDays, listPublicModels, listPublicPackages } from "@/lib/db/repositories/creative-public";
import { pageMetadata } from "@/lib/seo";

/**
 * The VersaTalent Creative landing page. Every text block is editable in the
 * admin; sections with nothing real to show (no testimonials yet, no
 * portfolio yet) are left out rather than filled with examples.
 */
export async function generateMetadata(): Promise<Metadata> {
  // The hero photo chosen in the admin makes the link preview, when there is one
  const hero = await getSiteContent()
    .then((c) => c.hero)
    .catch(() => undefined);
  return pageMetadata({
    title: "VersaTalent Creative | Model Photography and Video for Brands",
    description:
      "Models, photography, video and studio production for fashion and lifestyle brands in Leeds: shared content days, remote production and private campaigns.",
    path: "/creative",
    image: hero?.image_url || null,
  });
}

export default async function CreativeLandingPage() {
  const bookingOn = await isFeatureEnabled("creative_booking");
  const [content, packages, days, featured, faqs, testimonials, portfolio] = await Promise.all([
    getSiteContent(),
    listPublicPackages(),
    listPublicDays(bookingOn),
    listPublicModels({ featuredOnly: true }),
    listCollection("faqs", true),
    listCollection("testimonials", true),
    listCollection("portfolio", true),
  ]);
  const upcoming = days.filter((d) => d.state.status !== "cancelled" && d.state.status !== "postponed").slice(0, 3);
  const hero = content.hero;
  // Featured packages on the landing page (all of them if none is featured)
  const highlighted = packages.some((p) => p.featured) ? packages.filter((p) => p.featured) : packages;

  return (
    <>
      {/* 1. Hero */}
      <section aria-labelledby="hero-heading" className="relative isolate overflow-hidden bg-black">
        {hero?.video_url ? (
          <video className="absolute inset-0 -z-10 h-full w-full object-cover opacity-50" autoPlay muted loop playsInline poster={hero.image_url ?? undefined} aria-hidden>
            <source src={hero.video_url} />
          </video>
        ) : hero?.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={hero.image_url} alt={hero.image_alt ?? ""} className="absolute inset-0 -z-10 h-full w-full object-cover opacity-50" />
        ) : null}
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black via-black/60 to-black/20" aria-hidden />
        <div className="mx-auto max-w-6xl px-5 py-24 md:px-8 md:py-36">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-gold">VersaTalent Creative · From collection to campaign</p>
          <h1 id="hero-heading" className="max-w-4xl font-creative-display text-5xl leading-[0.95] tracking-wide text-white sm:text-6xl md:text-8xl">
            {hero?.headline ?? "Your collection. Our talent. One complete production."}
          </h1>
          {hero?.text && <p className="mt-6 max-w-2xl text-lg leading-relaxed text-gray-200">{hero.text}</p>}
          <div className="mt-10 flex flex-wrap gap-3">
            <CtaLink href="/creative/packages">Explore Packages</CtaLink>
            <CtaLink href="/creative/calendar" variant="outline">View Production Dates</CtaLink>
            <CtaLink href="/creative/private-production" variant="outline">Request a Private Production</CtaLink>
          </div>
        </div>
      </section>

      {/* 2. Introduction */}
      {content.intro && (
        <Section id="intro" eyebrow="About" title={content.intro.heading} tone="charcoal">
          <p className="max-w-3xl whitespace-pre-line text-lg leading-relaxed text-gray-200">{content.intro.text}</p>
        </Section>
      )}

      {/* 3. Production methods */}
      {content.methods && (
        <Section id="methods" eyebrow="Three ways to work with us" title="How you take part">
          <div className="grid gap-6 md:grid-cols-3">
            {content.methods.items.map((m, i) => (
              <article key={m.key} className="border-t-2 border-gold pt-5">
                <p className="font-creative-display text-5xl text-white/20" aria-hidden>0{i + 1}</p>
                <h3 className="mt-2 font-creative-display text-2xl tracking-wide text-white">{m.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-gray-300">{m.text}</p>
              </article>
            ))}
          </div>
        </Section>
      )}

      {/* 4. Packages */}
      <Section id="packages" eyebrow="Packages" title="Production packages" tone="charcoal">
        {packages.length === 0 ? (
          <EmptyNote>Our packages are being finalised. <a className="text-gold underline" href="/creative/private-production">Tell us what you need</a> and we’ll be in touch.</EmptyNote>
        ) : (
          <>
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {highlighted.slice(0, 6).map((p) => (
                <PackageCard key={p.id} pkg={p} />
              ))}
            </div>
            <div className="mt-8">
              <CtaLink href="/creative/packages" variant="text">Compare all packages →</CtaLink>
            </div>
          </>
        )}
      </Section>

      {/* 5. Upcoming production dates */}
      <Section id="dates" eyebrow="Calendar" title="Upcoming production dates">
        {upcoming.length === 0 ? (
          <EmptyNote>
            No production dates are published yet. <a className="text-gold underline" href="/creative/availability">Tell us when suits you</a> and we’ll let you know when a date is
            planned.
          </EmptyNote>
        ) : (
          <>
            <div className="space-y-4">
              {upcoming.map((d) => (
                <DayCard key={d.id} day={d} />
              ))}
            </div>
            <div className="mt-8 flex flex-wrap gap-6">
              <CtaLink href="/creative/calendar" variant="text">All production dates →</CtaLink>
              <CtaLink href="/creative/availability" variant="text">None suit you? Tell us when you’re free →</CtaLink>
            </div>
          </>
        )}
      </Section>

      {/* 6. Featured models */}
      {featured.length > 0 && (
        <Section id="models" eyebrow="Talent" title="Featured VersaTalent models" tone="charcoal">
          <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
            {featured.slice(0, 8).map((m) => (
              <ModelCard key={m.id} model={m} />
            ))}
          </div>
          <div className="mt-8">
            <CtaLink href="/creative/models" variant="text">Meet the models →</CtaLink>
          </div>
        </Section>
      )}

      {/* 7. How booking works */}
      {content.how_it_works && (
        <Section id="how" eyebrow="Process" title="How it works">
          <StepsList steps={content.how_it_works.steps} />
        </Section>
      )}

      {/* 8. Portfolio (only real, consented work) */}
      {portfolio.length > 0 && (
        <Section id="portfolio" eyebrow="Our work" title="Previous productions" tone="charcoal">
          <PortfolioGrid items={portfolio.slice(0, 6)} />
          <div className="mt-8">
            <CtaLink href="/creative/portfolio" variant="text">See the portfolio →</CtaLink>
          </div>
        </Section>
      )}

      {/* 9. Testimonials (only real, consented quotes) */}
      {testimonials.length > 0 && (
        <Section id="testimonials" eyebrow="Brands" title="What brands say">
          <TestimonialList items={testimonials} />
        </Section>
      )}

      {/* 10. FAQs */}
      {faqs.length > 0 && (
        <Section id="faqs" eyebrow="Questions" title="Frequently asked questions" tone="charcoal">
          <FaqList items={faqs} />
        </Section>
      )}

      {/* 11. Private production */}
      {content.private_production && (
        <Section id="private" eyebrow="Private production" title={content.private_production.heading}>
          <p className="max-w-3xl whitespace-pre-line text-gray-300">{content.private_production.text}</p>
          <div className="mt-8">
            <CtaLink href="/creative/private-production">Request a Private Production</CtaLink>
          </div>
        </Section>
      )}

      {/* 12. Contact */}
      {content.contact && <ContactBlock contact={content.contact} />}
    </>
  );
}
