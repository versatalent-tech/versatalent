import type { Metadata } from "next";
import { CtaLink, DayCard, EmptyNote, PageIntro, Section, londonDay, longDate, monthLabel, shortTime } from "@/components/creative/public/ui";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { listPublicDays, listPublicPackages } from "@/lib/db/repositories/creative-public";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Production Dates | VersaTalent Creative",
  description:
    "Upcoming VersaTalent Creative production days: book a studio session for your brand and see which models are on each day.",
  path: "/creative/calendar",
});

export default async function CreativeCalendarPage({ searchParams }: { searchParams: Promise<{ package?: string }> }) {
  const { package: pkgSlug } = await searchParams;
  const [bookingOn, partners] = await Promise.all([isFeatureEnabled("creative_booking"), isFeatureEnabled("creative_partnerships")]);
  const [days, packages] = await Promise.all([listPublicDays(bookingOn), listPublicPackages()]);
  const chosen = packages.find((p) => p.slug === pkgSlug);
  const shown = chosen ? days.filter((d) => d.packages.some((p) => p.slug === chosen.slug)) : days;

  // Group by month (London time)
  const months: { label: string; days: typeof shown }[] = [];
  for (const d of shown) {
    const label = monthLabel(d.startsAt);
    const last = months[months.length - 1];
    if (last?.label === label) last.days.push(d);
    else months.push({ label, days: [d] });
  }

  return (
    <>
      <PageIntro title="Production dates">
        <p>
          Shared production days published by VersaTalent. Each day has a theme, the models taking part and a set of sessions. A day goes ahead once enough brands
          have booked; we confirm it before the shoot.
        </p>
      </PageIntro>
      <Section title={chosen ? `Dates for ${chosen.name}` : "Upcoming dates"} intro={chosen ? <a className="text-gold underline" href="/creative/calendar">Show all dates</a> : undefined}>
        {!bookingOn && shown.length > 0 && (
          <p className="mb-6 border border-gold/40 p-4 text-sm text-gray-200" role="note">
            Online booking opens soon. To reserve a place now, register your interest for a date and we’ll contact you.
          </p>
        )}
        {shown.length === 0 ? (
          <EmptyNote>
            No production dates are published {chosen ? `for ${chosen.name} ` : ""}yet. Tell us when suits you and we’ll let you know when a suitable date is planned.
            <div className="mt-4">
              <CtaLink href={`/creative/availability${chosen ? `?package=${chosen.slug}` : ""}`}>Register your availability</CtaLink>
            </div>
          </EmptyNote>
        ) : (
          <div className="space-y-12">
            {months.map((m) => (
              <section key={m.label} aria-label={m.label}>
                <h3 className="mb-4 font-creative-display text-2xl tracking-wide text-gold">{m.label}</h3>
                <div className="space-y-4">
                  {m.days.map((d) => (
                    <DayCard
                      key={d.id}
                      day={d}
                      action={
                        d.state.status === "fully_booked" ? (
                          <CtaLink href={`/creative/waitlist?day=${d.id}`} variant="outline">
                            Join the waiting list
                          </CtaLink>
                        ) : d.state.status === "cancelled" || d.state.status === "postponed" || d.state.status === "closed" ? undefined : d.state.bookable && d.bookingOpensAt ? (
                          <span className="flex flex-col items-start gap-1 text-sm">
                            <span>Booking opens {longDate(d.bookingOpensAt)}, {shortTime(d.bookingOpensAt)}</span>
                            {partners && <a className="text-gold underline" href={`/creative/book?day=${d.id}${chosen ? `&package=${chosen.slug}` : ""}`}>Brand partners: book now</a>}
                          </span>
                        ) : d.state.bookable ? (
                          <CtaLink href={`/creative/book?day=${d.id}${chosen ? `&package=${chosen.slug}` : ""}`}>Book a session</CtaLink>
                        ) : (
                          <CtaLink href={`/creative/availability?date=${londonDay(d.startsAt)}${chosen ? `&package=${chosen.slug}` : ""}`} variant="outline">
                            Register interest for this date
                          </CtaLink>
                        )
                      }
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        {shown.length > 0 && (
          <div className="mt-12 border-t border-white/10 pt-8">
            <h3 className="font-creative-display text-2xl tracking-wide text-white">None of these dates suit you?</h3>
            <p className="mt-2 max-w-2xl text-sm text-gray-300">Tell us when you’re available. It doesn’t reserve anything: we use it to plan new production days, and contact you when one fits.</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <CtaLink href="/creative/availability">Register your availability</CtaLink>
              <CtaLink href="/creative/private-production" variant="outline">Request a private production</CtaLink>
            </div>
          </div>
        )}
      </Section>
    </>
  );
}
