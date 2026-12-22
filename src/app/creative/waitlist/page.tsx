import type { Metadata } from "next";
import { CtaLink, EmptyNote, PageIntro, longDate, shortTime } from "@/components/creative/public/ui";
import { WaitlistForm } from "@/components/creative/public/EnquiryForms";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { listPublicDays } from "@/lib/db/repositories/creative-public";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = {
  ...pageMetadata({
    title: "Join the Waiting List | VersaTalent Creative",
    description: "Join the waiting list for a fully booked VersaTalent Creative production day, and we'll contact you if a session becomes free.",
    path: "/creative/waitlist",
  }),
  // One page per day, reached from the calendar: not for search results
  robots: { index: false, follow: true },
};

export default async function CreativeWaitlistPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const { day: dayId } = await searchParams;
  const days = await listPublicDays(await isFeatureEnabled("creative_booking"));
  const day = days.find((d) => d.id === dayId);
  const label = day ? `${day.title}, ${longDate(day.startsAt)}` : "";

  return (
    <>
      <PageIntro title="Join the waiting list">
        {day && (
          <p>
            <strong className="text-white">{day.title}</strong> on {longDate(day.startsAt)}, {shortTime(day.startsAt)}–{shortTime(day.endsAt)}
            {day.city ? ` in ${day.city}` : ""} is fully booked. Join the waiting list and we’ll contact you if a session becomes free. People are contacted in
            the order they joined. Joining doesn’t reserve anything or cost anything.
          </p>
        )}
      </PageIntro>
      <div className="mx-auto max-w-4xl px-5 pb-24 pt-8 md:px-8">
        {!day ? (
          <EmptyNote>
            We couldn’t find that production day. It may have passed or been removed.
            <div className="mt-4">
              <CtaLink href="/creative/calendar">See the production dates</CtaLink>
            </div>
          </EmptyNote>
        ) : day.state.status !== "fully_booked" ? (
          <EmptyNote>
            {day.state.bookable ? "Good news: a session is free on this day, so you can book it now." : "This day isn’t taking a waiting list."}
            <div className="mt-4">
              {day.state.bookable ? (
                <CtaLink href={`/creative/book?day=${day.id}`}>Book a session</CtaLink>
              ) : (
                <CtaLink href="/creative/calendar">See the production dates</CtaLink>
              )}
            </div>
          </EmptyNote>
        ) : (
          <WaitlistForm
            dayId={day.id}
            dayLabel={label}
            packages={day.packages.map((p) => ({ value: p.slug, label: p.name }))}
            methods={day.methods}
          />
        )}
      </div>
    </>
  );
}
