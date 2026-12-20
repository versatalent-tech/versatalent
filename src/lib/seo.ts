import type { Metadata } from 'next';
import type { Event } from '@/lib/db/types';
import { AGENCY_CONTACT } from '@/lib/site-contact';
import { SITE_URL } from '@/lib/site-url';

export const SITE_NAME = 'VersaTalent';

/** Branded 1200×630 card used when a page has no picture of its own */
export const DEFAULT_SHARE_IMAGE = {
  url: '/images/og-default.jpg',
  width: 1200,
  height: 630,
  alt: 'VersaTalent, talent agency in Leeds: models, music, sport and creative production',
};

/**
 * Title, description, canonical address and link previews (WhatsApp,
 * iMessage, social) for one public page. Without `image`, the site's branded
 * share card (DEFAULT_SHARE_IMAGE) is used. The title is used exactly as
 * given: a section's title template (VersaTalent Creative's) doesn't add to it.
 */
export function pageMetadata({
  title,
  description,
  path,
  image,
  type = 'website',
}: {
  title: string;
  description: string;
  path: string;
  image?: string | null;
  type?: 'website' | 'article' | 'profile';
}): Metadata {
  const url = `${SITE_URL}${path}`;
  const images = image ? [{ url: new URL(image, SITE_URL).toString() }] : [{ ...DEFAULT_SHARE_IMAGE, url: `${SITE_URL}${DEFAULT_SHARE_IMAGE.url}` }];
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type, siteName: SITE_NAME, locale: 'en_GB', images },
    twitter: { card: 'summary_large_image', title, description, images: images.map((i) => i.url) },
  };
}

/** The agency, for Google's knowledge panel and local results */
export function organizationJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${SITE_URL}/#organization`,
    name: SITE_NAME,
    legalName: 'VersaTalent Management Ltd',
    url: SITE_URL,
    logo: `${SITE_URL}/favicon.png`,
    email: AGENCY_CONTACT.email,
    telephone: AGENCY_CONTACT.phone,
    address: { '@type': 'PostalAddress', addressLocality: 'Leeds', addressCountry: 'GB' },
    sameAs: ['https://www.instagram.com/versatalent'],
  };
}

const EVENT_STATUS: Record<string, string> = {
  cancelled: 'https://schema.org/EventCancelled',
};

/** One event, so it can appear in Google's event listings */
export function eventJsonLd(event: Event) {
  const path = `/events/${event.slug || event.id}`;
  const price = event.price;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.title,
    description: event.description || undefined,
    startDate: new Date(event.start_time).toISOString(),
    endDate: event.end_time ? new Date(event.end_time).toISOString() : undefined,
    eventStatus: EVENT_STATUS[event.status] ?? 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    image: event.image_url ? [new URL(event.image_url, SITE_URL).toString()] : undefined,
    url: `${SITE_URL}${path}`,
    location: event.venue?.name
      ? {
          '@type': 'Place',
          name: event.venue.name,
          address: {
            '@type': 'PostalAddress',
            streetAddress: event.venue.address || undefined,
            addressLocality: event.venue.city || undefined,
            addressCountry: event.venue.country || undefined,
          },
        }
      : undefined,
    organizer: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    offers: price
      ? {
          '@type': 'Offer',
          url: `${SITE_URL}${path}`,
          price: price.isFree ? 0 : price.min,
          priceCurrency: price.currency || 'GBP',
          availability: 'https://schema.org/InStock',
        }
      : undefined,
  };
}

/**
 * JSON for a <script type="application/ld+json">. "<" is escaped so text
 * typed into the admin (event descriptions) can't close the script tag.
 */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
