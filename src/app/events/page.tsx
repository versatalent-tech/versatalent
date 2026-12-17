"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { MainLayout } from "@/components/layout/MainLayout";
import { Calendar, MapPin, Clock, Search, ArrowUpRight } from "lucide-react";
import { PageIntro } from "@/components/cinematic/PageIntro";
import { pillClass } from "@/components/home/cinematic/SectionHeading";
import type { Event } from "@/lib/db/types";
import type { Talent } from "@/lib/data/talents";

// Helper function to format event date
function formatEventDate(dateString: string | Date): string {
  const date = new Date(dateString);
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

export default function EventsPage() {
  const [upcomingEvents, setUpcomingEvents] = useState<Event[]>([]);
  const [pastEvents, setPastEvents] = useState<Event[]>([]);
  const [talents, setTalents] = useState<Map<string, Talent>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [showPastEvents, setShowPastEvents] = useState(false);

  useEffect(() => {
    fetchEvents();
  }, []);

  const fetchEvents = async () => {
    try {
      setLoading(true);
      setError(null);

      // Fetch upcoming events, past events, and talents in parallel
      const [upcomingRes, pastRes, talentsRes] = await Promise.all([
        fetch('/api/events?status=upcoming'),
        fetch('/api/events?status=past'),
        fetch('/api/talents')
      ]);

      if (!upcomingRes.ok || !pastRes.ok || !talentsRes.ok) {
        throw new Error('Failed to fetch events');
      }

      const upcomingData = await upcomingRes.json();
      const pastData = await pastRes.json();
      const talentsData = await talentsRes.json();

      // Create talent map for quick lookup
      const talentMap = new Map<string, Talent>();
      talentsData.forEach((talent: Talent) => {
        talentMap.set(talent.id, talent);
      });
      setTalents(talentMap);

      setUpcomingEvents(upcomingData);
      setPastEvents(pastData);
    } catch (err) {
      console.error('Error fetching events:', err);
      setError('Failed to load events. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  const filteredUpcomingEvents = upcomingEvents.filter(event =>
    event.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
    event.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
    event.venue.city.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredPastEvents = pastEvents.filter(event =>
    event.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
    event.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
    event.venue.city.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const EventCard = ({ event }: { event: Event }) => {
    // Get all talents for this event
    const eventTalents = event.talent_ids
      .map(id => talents.get(id))
      .filter(Boolean) as Talent[];

    // Format the featuring text
    const formatFeaturing = () => {
      if (eventTalents.length === 0) return null;
      if (eventTalents.length === 1) return eventTalents[0].name;
      if (eventTalents.length === 2) return `${eventTalents[0].name} & ${eventTalents[1].name}`;
      return `${eventTalents[0].name}, ${eventTalents[1].name} & more`;
    };

    const featuringText = formatFeaturing();

    const currency = event.price?.currency === 'USD' ? '$' : '£';

    return (
      <Link href={`/events/${event.id}`} className="group block">
        <div className="relative aspect-[4/3] overflow-hidden rounded-sm bg-charcoal">
          <Image
            referrerPolicy="no-referrer"
            src={event.image_url || 'https://images.unsplash.com/photo-1540039155733-5bb30b53aa14?w=800'}
            alt={event.title}
            fill
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
            quality={75}
            className="object-cover grayscale-[30%] transition duration-700 ease-out group-hover:scale-[1.04] group-hover:grayscale-0"
          />
          <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
          <div className="absolute left-4 top-4 flex gap-2">
            <span className="rounded-full border border-white/25 bg-black/40 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/90 backdrop-blur-sm">
              {event.type.charAt(0).toUpperCase() + event.type.slice(1)}
            </span>
            {event.price?.isFree && (
              <span className="rounded-full bg-gold px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-black">
                Free
              </span>
            )}
          </div>
          <span
            aria-hidden="true"
            className="absolute bottom-4 right-4 flex h-10 w-10 items-center justify-center rounded-full border border-white/30 text-white transition-colors duration-300 group-hover:border-gold group-hover:bg-gold group-hover:text-black"
          >
            <ArrowUpRight className="h-4 w-4" />
          </span>
        </div>

        <p className="mt-5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-gold">
          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
          {formatEventDate(event.start_time)}
        </p>
        <h3 className="mt-3 line-clamp-2 font-display text-4xl leading-none tracking-wide text-white transition-colors duration-300 group-hover:text-gold">
          {event.title}
        </h3>
        {featuringText && <p className="mt-2 text-sm font-medium text-white/80">Featuring {featuringText}</p>}
        <p className="mt-3 line-clamp-2 text-sm text-white/55">{event.description}</p>

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/10 pt-4 text-xs uppercase tracking-wider text-white/50">
          <span className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
            {event.venue.name}, {event.venue.city}
          </span>
          {event.display_time && (
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
              {event.display_time}
            </span>
          )}
          {!event.price?.isFree && event.price && (
            <span className="ml-auto font-semibold text-white/85">
              From {currency}{event.price.min}
              {event.price.max && ` – ${currency}${event.price.max}`}
            </span>
          )}
        </div>
      </Link>
    );
  };

  const EmptyState = ({ children }: { children: React.ReactNode }) => (
    <div className="rounded-sm border border-white/10 bg-charcoal py-14 text-center">
      <Calendar className="mx-auto mb-4 h-10 w-10 text-white/25" aria-hidden="true" />
      <p className="text-white/55">{children}</p>
    </div>
  );

  return (
    <MainLayout>
      <div className="bg-black text-white">
        <PageIntro
          label="Live"
          title={<>Events &amp; <span className="text-gold">performances</span></>}
          intro="Discover our talent in action at upcoming events and performances."
        />

        <section aria-label="Search events" className="container mx-auto px-4">
          <div className="border-y border-white/10 py-6">
            <div className="relative max-w-md">
              <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" aria-hidden="true" />
              <input
                type="search"
                aria-label="Search events"
                placeholder="Search events..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full rounded-full border border-white/20 bg-transparent py-2.5 pl-11 pr-5 text-sm text-white placeholder:text-white/40 focus:border-gold focus:outline-none"
              />
            </div>
          </div>
        </section>

        <section className="container mx-auto px-4 py-14 md:py-20">
          {loading ? (
            <p className="py-12 text-center text-xs uppercase tracking-[0.3em] text-white/50">Loading events…</p>
          ) : error ? (
            <div className="py-12 text-center">
              <p className="mb-6 text-red-400">{error}</p>
              <button type="button" onClick={fetchEvents} className={pillClass("outline")}>
                Try Again
              </button>
            </div>
          ) : (
            <>
              {/* Upcoming Events */}
              <div className="mb-24">
                <p className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                  What&apos;s next
                </p>
                <h2 className="vt-glow mb-12 font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl lg:text-7xl">
                  Upcoming <span className="text-gold">events</span>
                </h2>
                {filteredUpcomingEvents.length === 0 ? (
                  <EmptyState>No upcoming events found</EmptyState>
                ) : (
                  <ul className="grid grid-cols-1 gap-x-8 gap-y-14 md:grid-cols-2 lg:grid-cols-3" data-reveal-group>
                    {filteredUpcomingEvents.map((event) => (
                      <li key={event.id}>
                        <EventCard event={event} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Past Events */}
              <div className="border-t border-white/10 pt-20">
                <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
                  <div>
                    <p className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                      Archive
                    </p>
                    <h2 className="vt-glow font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl lg:text-7xl">
                      Past <span className="text-gold">events</span>
                    </h2>
                  </div>
                  <button
                    type="button"
                    aria-expanded={showPastEvents}
                    onClick={() => setShowPastEvents(!showPastEvents)}
                    className={pillClass("outline")}
                  >
                    {showPastEvents ? 'Hide past events' : 'Show past events'}
                  </button>
                </div>

                {showPastEvents &&
                  (filteredPastEvents.length === 0 ? (
                    <EmptyState>No past events found</EmptyState>
                  ) : (
                    <ul className="grid grid-cols-1 gap-x-8 gap-y-14 md:grid-cols-2 lg:grid-cols-3" data-reveal-group>
                      {filteredPastEvents.map((event) => (
                        <li key={event.id}>
                          <EventCard event={event} />
                        </li>
                      ))}
                    </ul>
                  ))}
              </div>
            </>
          )}
        </section>
      </div>
    </MainLayout>
  );
}
