import type { Metadata } from 'next';
import { getEvent } from '@/lib/db/repositories/events';
import { eventJsonLd, jsonLdString, pageMetadata } from '@/lib/seo';

// Published events only: drafts get no preview and no listing data
async function publishedEvent(id: string) {
  const event = await getEvent(id).catch(() => null);
  return event?.is_published ? event : null;
}

/** Link previews for an event (title, date and venue, its image) */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const event = await publishedEvent(id);
  if (!event) return { title: 'Event | VersaTalent' };

  const date = new Date(event.start_time).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });
  const where = [event.venue?.name, event.venue?.city].filter(Boolean).join(', ');
  const summary = (event.description || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  return pageMetadata({
    title: `${event.title} | VersaTalent Events`,
    description: [`${date}${where ? ` · ${where}` : ''}.`, summary].filter(Boolean).join(' '),
    path: `/events/${event.slug || event.id}`,
    image: event.image_url,
  });
}

/** Adds the event's details for Google's event listings */
export default async function EventLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await publishedEvent(id);
  return (
    <>
      {event && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(eventJsonLd(event)) }} />}
      {children}
    </>
  );
}
