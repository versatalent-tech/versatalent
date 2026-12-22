"use client";

import { useState, useEffect, useRef, type ReactNode } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { MainLayout } from "@/components/layout/MainLayout";
import { formatEventDate, type EventItem } from "@/lib/data/events";
import type { Talent } from "@/lib/data/talents";
import { formatPrice, type PublicTicketEvent } from "@/lib/tickets/types";
import {
  Calendar,
  MapPin,
  Clock,
  Users,
  ExternalLink,
  Ticket,
  ArrowLeft,
  Share2,
  Globe,
} from "lucide-react";
import { useScrollVar } from "@/components/motion/useScrollVar";
import { pillClass } from "@/components/home/cinematic/SectionHeading";
import { Closing } from "@/components/home/cinematic/Closing";

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The event's opening frame: its image full screen, drifting as the page scrolls */
function EventHero({ image, alt, children }: { image: string; alt: string; children: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  useScrollVar(section, { start: 0, end: -1, name: "--hp" });
  return (
    <section
      ref={section}
      className="vt-grain relative -mt-20 flex min-h-[88svh] flex-col justify-end overflow-hidden bg-black text-white"
    >
      <div className="vt-hero-media absolute inset-0">
        <Image referrerPolicy="no-referrer" src={image} alt={alt} fill sizes="100vw" quality={90} priority className="object-cover" />
      </div>
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black via-black/55 to-black/30" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_left_bottom,rgba(212,175,55,0.16),transparent_50%)]"
      />
      <div className="vt-hero-fade relative container mx-auto px-4 pb-14 pt-40 md:pb-20">{children}</div>
    </section>
  );
}

/** A dark panel in the event sidebar */
function Panel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-sm border border-white/10 bg-charcoal p-6" data-reveal>
      <h3 className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold">{label}</h3>
      {children}
    </div>
  );
}

export default function EventDetailPage() {
  const params = useParams();
  const [event, setEvent] = useState<EventItem | null>(null);
  const [talent, setTalent] = useState<Talent | null>(null);
  const [relatedEvents, setRelatedEvents] = useState<EventItem[]>([]);
  const [talents, setTalents] = useState<Map<string, Talent>>(new Map());
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  // Tickets sold on this website (takes the place of an external tickets link)
  const [tickets, setTickets] = useState<PublicTicketEvent | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);

        // Fetch event and all events for related events
        const [eventResponse, eventsResponse, talentsResponse] = await Promise.all([
          fetch(`/api/events/${params.id}`),
          fetch('/api/events'),
          fetch('/api/talents')
        ]);

        if (!eventResponse.ok) {
          setNotFound(true);
          return;
        }

        const eventData = await eventResponse.json();
        const eventsData = await eventsResponse.json();
        const talentsData = await talentsResponse.json();

        // Create talent map
        const talentMap = new Map<string, Talent>();
        talentsData.forEach((t: Talent) => {
          talentMap.set(t.id, t);
        });
        setTalents(talentMap);

        // Set event and talent
        setEvent(eventData);
        fetch(`/api/events/${eventData.id}/tickets`)
          .then((res) => (res.ok ? res.json() : null))
          .then((body) => body?.success && setTickets(body.data))
          .catch(() => undefined);
        setTalent(talentMap.get(eventData.talentIds[0]) || null);

        // Get related events (same type, different ID)
        const related = eventsData
          .filter((e: EventItem) => e.type === eventData.type && e.id !== eventData.id)
          .slice(0, 3);
        setRelatedEvents(related);
      } catch (error) {
        console.error('Error fetching event:', error);
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    };

    if (params.id) {
      fetchData();
    }
  }, [params.id]);

  if (loading) {
    return (
      <MainLayout>
        <div className="-mt-20 flex min-h-screen items-center justify-center bg-black">
          <p className="text-xs uppercase tracking-[0.3em] text-white/50">Loading…</p>
        </div>
      </MainLayout>
    );
  }

  if (notFound || !event) {
    return (
      <MainLayout>
        <div className="-mt-20 flex min-h-screen items-center justify-center bg-black px-4 text-white">
          <div className="text-center">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-gold">Not found</p>
            <h1 className="vt-glow mb-6 font-display text-6xl tracking-wide">Event not found</h1>
            <p className="mb-8 text-white/60">The event you&apos;re looking for doesn&apos;t exist.</p>
            <Link href="/events" className={pillClass("outline")}>
              Back to Events
            </Link>
          </div>
        </div>
      </MainLayout>
    );
  }

  const facts = [
    { icon: Calendar, label: "Date", value: formatEventDate(event.date) },
    { icon: Clock, label: "Time", value: event.time },
    { icon: MapPin, label: "Venue", value: event.venue.name, note: `${event.venue.address}, ${event.venue.city}, ${event.venue.country}` },
    ...(event.expectedAttendance
      ? [{ icon: Users, label: "Expected attendance", value: `${event.expectedAttendance.toLocaleString("en-GB")} people` }]
      : []),
  ].filter((f) => f.value);

  return (
    <MainLayout>
      <EventHero image={event.imageSrc} alt={event.title}>
        <Link
          href="/events"
          className="vt-fade-up mb-8 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.25em] text-white/70 transition-colors hover:text-gold"
          style={{ ["--vt-delay" as string]: "0ms" }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Events
        </Link>

        <p
          className="vt-fade-up mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold uppercase tracking-[0.35em] text-gold"
          style={{ ["--vt-delay" as string]: "50ms" }}
        >
          <span aria-hidden="true" className="h-px w-10 bg-gold/70" />
          {capitalise(event.type)}
          <span aria-hidden="true" className="text-gold/50">·</span>
          <span className="text-white/80">{capitalise(event.status)}</span>
          {event.featured && (
            <span className="rounded-full bg-gold px-3 py-1 text-[10px] tracking-[0.2em] text-black">Featured</span>
          )}
        </p>

        <h1 className="font-display leading-[0.88]">
          <span className="block overflow-hidden pb-[0.04em]">
            <span
              className="vt-rise vt-glow text-[15vw] tracking-wide sm:text-[10vw] lg:text-[8.5rem]"
              style={{ ["--vt-delay" as string]: "100ms" }}
            >
              {event.title}
            </span>
          </span>
        </h1>

        {talent && (
          <p className="vt-fade-up mt-4 text-lg font-medium text-gold md:text-xl" style={{ ["--vt-delay" as string]: "250ms" }}>
            Featuring {talent.name}
          </p>
        )}

        <p
          className="vt-fade-up mt-5 max-w-3xl text-lg leading-relaxed text-white/75 md:text-xl"
          style={{ ["--vt-delay" as string]: "350ms" }}
        >
          {event.description}
        </p>
      </EventHero>

      <div className="bg-black text-white">
        {/* Event Details */}
        <section className="container mx-auto px-4 py-20 md:py-28">
          <div className="grid grid-cols-1 gap-14 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <p className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                The details
              </p>
              <h2 className="vt-glow mb-10 font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl">
                Event <span className="text-gold">details</span>
              </h2>

              <dl className="grid grid-cols-1 border-t border-white/10 md:grid-cols-2" data-reveal-group>
                {facts.map((fact) => (
                  <div key={fact.label} className="flex gap-4 border-b border-white/10 py-6 md:pr-6">
                    <fact.icon className="mt-1 h-5 w-5 flex-shrink-0 text-gold" aria-hidden="true" />
                    <div>
                      <dt className="text-xs uppercase tracking-[0.25em] text-white/45">{fact.label}</dt>
                      <dd className="mt-1 text-lg font-medium text-white">{fact.value}</dd>
                      {"note" in fact && fact.note && <dd className="mt-1 text-sm text-white/55">{fact.note}</dd>}
                    </div>
                  </div>
                ))}
              </dl>

              {event.organizer && (
                <div className="mt-12" data-reveal>
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-white/45">Organised by</h3>
                  <p className="text-lg text-white/80">{event.organizer}</p>
                </div>
              )}

              {event.tags.length > 0 && (
                <div className="mt-12" data-reveal>
                  <h3 className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-white/45">Tags</h3>
                  <ul className="flex flex-wrap gap-2">
                    {event.tags.map((tag, index) => (
                      <li
                        key={index}
                        className="rounded-full border border-white/20 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white/80"
                      >
                        {tag}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Sidebar */}
            <aside className="lg:col-span-1">
              <div className="space-y-6 lg:sticky lg:top-28">
                <div className="rounded-sm border border-gold/40 bg-charcoal p-6" data-reveal>
                  <h3 className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold">Tickets</h3>
                  {event.price?.isFree ? (
                    <p className="mb-6 font-display text-5xl tracking-wide text-white">Free event</p>
                  ) : (
                    <div className="mb-6">
                      <p className="font-display text-5xl tracking-wide text-white">
                        £{event.price?.min}
                        {event.price?.max && event.price.max !== event.price.min && (
                          <span className="text-3xl text-white/50"> – £{event.price.max}</span>
                        )}
                      </p>
                      <p className="mt-1 text-xs uppercase tracking-[0.2em] text-white/45">{event.price?.currency} per ticket</p>
                    </div>
                  )}

                  {tickets && tickets.ticket_types.length > 0 ? (() => {
                    const onSale = tickets.ticket_types.filter((t) => t.on_sale);
                    const from = onSale.length ? Math.min(...onSale.map((t) => t.price_cents)) : null;
                    return onSale.length > 0 ? (
                      <Link href={`/events/${event.id}/tickets`} className={`${pillClass("solid")} w-full`}>
                        <Ticket className="h-4 w-4" aria-hidden="true" />
                        Buy tickets{from !== null && from > 0 ? ` from ${formatPrice(from, onSale[0].currency)}` : ""}
                      </Link>
                    ) : (
                      <p className="text-center text-sm text-white/55">
                        {tickets.ticket_types.find((t) => t.note)?.note ?? "Tickets aren't on sale"}
                      </p>
                    );
                  })() : tickets?.hidden_member_tickets ? (
                    <p className="text-center text-sm text-white/55">
                      Tickets are for certain members only.{" "}
                      <Link href={`/events/${event.id}/tickets`} className="text-gold underline">
                        How to buy with your card
                      </Link>
                    </p>
                  ) : event.ticketsUrl && event.status === 'upcoming' && (
                    <a href={event.ticketsUrl} target="_blank" rel="noopener noreferrer" className={`${pillClass("solid")} w-full`}>
                      <Ticket className="h-4 w-4" aria-hidden="true" />
                      Get Tickets
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </a>
                  )}
                </div>

                <Panel label="Venue">
                  <p className="font-display text-3xl tracking-wide text-white">{event.venue.name}</p>
                  <p className="mt-2 text-sm text-white/60">
                    {event.venue.address}
                    <br />
                    {event.venue.city}, {event.venue.country}
                  </p>
                  {event.venue.capacity && (
                    <p className="mt-4 text-xs uppercase tracking-[0.2em] text-white/45">
                      Capacity <span className="text-white/85">{event.venue.capacity.toLocaleString("en-GB")}</span>
                    </p>
                  )}
                  {event.venue.website && (
                    <a
                      href={event.venue.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-4 inline-flex items-center gap-1.5 text-sm text-gold hover:underline"
                    >
                      <Globe className="h-4 w-4" aria-hidden="true" />
                      Visit venue website
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </Panel>

                <Panel label="Share">
                  <button
                    type="button"
                    className={`${pillClass("outline")} w-full`}
                    onClick={() => {
                      if (navigator.share) {
                        navigator.share({
                          title: event.title,
                          text: event.description,
                          url: window.location.href,
                        });
                      } else {
                        navigator.clipboard.writeText(window.location.href);
                        alert('Link copied to clipboard!');
                      }
                    }}
                  >
                    <Share2 className="h-4 w-4" aria-hidden="true" />
                    Share Event
                  </button>
                </Panel>
              </div>
            </aside>
          </div>
        </section>

        {/* Featured Talent */}
        {talent && (
          <section className="border-t border-white/10 py-20 md:py-28">
            <div className="container mx-auto px-4">
              <p className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                On the bill
              </p>
              <h2 className="vt-glow mb-12 font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl">
                Featured <span className="text-gold">talent</span>
              </h2>
              <Link
                href={`/talents/${talent.id}`}
                className="group grid gap-8 md:grid-cols-[280px_1fr] md:items-center"
                data-reveal
              >
                <div className="relative aspect-[3/4] overflow-hidden rounded-sm bg-charcoal">
                  <Image
                    referrerPolicy="no-referrer"
                    src={talent.imageSrc}
                    alt={talent.name}
                    fill
                    sizes="(max-width: 768px) 100vw, 280px"
                    className="object-cover grayscale-[30%] transition duration-700 group-hover:scale-[1.04] group-hover:grayscale-0"
                  />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.25em] text-gold">{talent.profession}</p>
                  <h3 className="mt-3 font-display text-6xl leading-none tracking-wide text-white transition-colors group-hover:text-gold">
                    {talent.name}
                  </h3>
                  <p className="mt-5 line-clamp-3 max-w-2xl text-white/60">{talent.bio}</p>
                  <span className={`${pillClass("outline")} mt-8`}>View full profile</span>
                </div>
              </Link>
            </div>
          </section>
        )}

        {/* Related Events */}
        {relatedEvents.length > 0 && (
          <section className="border-t border-white/10 py-20 md:py-28">
            <div className="container mx-auto px-4">
              <p className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                More like this
              </p>
              <h2 className="vt-glow mb-12 font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl">
                More {event.type} <span className="text-gold">events</span>
              </h2>

              <ul className="grid grid-cols-1 gap-8 md:grid-cols-3" data-reveal-group>
                {relatedEvents.map((relatedEvent) => {
                  const relatedTalent = talents.get(relatedEvent.talentIds[0]);
                  return (
                    <li key={relatedEvent.id}>
                      <Link href={`/events/${relatedEvent.id}`} className="group block">
                        <div className="relative aspect-[16/10] overflow-hidden rounded-sm bg-charcoal">
                          <Image
                            referrerPolicy="no-referrer"
                            src={relatedEvent.imageSrc}
                            alt={relatedEvent.title}
                            fill
                            sizes="(max-width: 768px) 100vw, 33vw"
                            className="object-cover grayscale-[30%] transition duration-700 group-hover:scale-[1.04] group-hover:grayscale-0"
                          />
                        </div>
                        <p className="mt-4 text-xs font-semibold uppercase tracking-[0.2em] text-gold">
                          {formatEventDate(relatedEvent.date)}
                        </p>
                        <h3 className="mt-2 line-clamp-1 font-display text-3xl tracking-wide text-white transition-colors group-hover:text-gold">
                          {relatedEvent.title}
                        </h3>
                        {relatedTalent && <p className="mt-1 text-sm text-white/60">{relatedTalent.name}</p>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        )}
      </div>

      {/* Same ending as the home page: the ways to reach us */}
      <Closing />
    </MainLayout>
  );
}
