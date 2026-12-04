import { createHmac, timingSafeEqual } from 'crypto';
import { z } from 'zod';

/**
 * Sellbird (the outreach tool, run on the agency's own computer) tells the CRM
 * what happens to the people it emails. Every call is signed the way Sellbird
 * signs its webhooks:
 *
 *   Sellbird-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">
 *
 * keyed with SELLBIRD_WEBHOOK_SECRET, which both sides hold.
 */

export const SIGNATURE_TOLERANCE_SECONDS = 300;

export function sellbirdSecret(): string | null {
  const secret = process.env.SELLBIRD_WEBHOOK_SECRET?.trim();
  return secret && secret.length >= 16 ? secret : null;
}

export function signSellbirdBody(secret: string, body: string, timestamp: number): string {
  const mac = createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex');
  return `t=${timestamp},v1=${mac}`;
}

/** True when `header` signs `body` with `secret` and is at most five minutes old. */
export function verifySellbirdSignature(
  secret: string,
  body: string,
  header: string | null,
  nowSeconds = Math.floor(Date.now() / 1000)
): boolean {
  if (!header) return false;
  const parts = new Map(
    header
      .split(',')
      .map((part) => part.trim().split('='))
      .filter((pair) => pair.length === 2) as [string, string][]
  );
  const timestamp = Number(parts.get('t'));
  const given = parts.get('v1') ?? '';
  if (!Number.isInteger(timestamp) || Math.abs(nowSeconds - timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  const expected = signSellbirdBody(secret, body, timestamp).split('v1=')[1];
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(given, 'hex'));
}

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const sellbirdPersonSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  name: text(200),
  first_name: text(100),
  last_name: text(100),
  title: text(200),
  company: text(200),
  website: text(500),
  domain: text(253),
  industry: text(200),
  city: text(200),
});
export type SellbirdPerson = z.infer<typeof sellbirdPersonSchema>;

export const sellbirdEventSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.string().min(1).max(100),
  created_at: z.string().max(100).optional(),
  data: z.record(z.string(), z.unknown()).default({}),
});

export const emailApprovedSchema = z.object({
  person: sellbirdPersonSchema,
  email: z.object({
    subject: z.string().trim().max(500).default(''),
    body: z.string().max(20000).default(''),
    step: z.coerce.number().int().min(1).max(100).default(1),
  }),
});

export const replyReceivedSchema = z.object({
  person: sellbirdPersonSchema,
  intent: z.string().trim().max(100).default(''),
  text: z.string().max(20000).default(''),
});

export const meetingBookedSchema = z.object({
  person: sellbirdPersonSchema,
  meeting: z
    .object({
      starts_at: z.string().max(100).nullish(),
      ends_at: z.string().max(100).nullish(),
      location: z.string().max(300).nullish(),
    })
    .partial()
    .default({}),
});

/** Replies that mean "yes": they want the casting brief, or a call. */
export const POSITIVE_INTENTS = new Set(['accepted_offer', 'offer_accepted', 'interested', 'meeting_request']);
/** Replies that mean "stop emailing me". */
export const STOP_INTENTS = new Set(['not_interested', 'unsubscribe']);

/** Sellbird only prospects brands and agencies; the company's own words decide which. */
export function organisationTypeFor(person: Pick<SellbirdPerson, 'company' | 'industry'>): 'agency' | 'brand' {
  const words = `${person.company ?? ''} ${person.industry ?? ''}`.toLowerCase();
  return /\b(agency|agencies|marketing|advertising|creative studio|pr\b|public relations|media group|talent management)/.test(words)
    ? 'agency'
    : 'brand';
}

/** "Sam Example" from whatever name parts Sellbird had, else the address. */
export function displayName(person: SellbirdPerson): string {
  const parts = [person.first_name, person.last_name].filter(Boolean).join(' ');
  return person.name || parts || person.email;
}

/** The bare host ("example.com") of a website or domain, for matching companies. */
export function domainOf(person: Pick<SellbirdPerson, 'website' | 'domain' | 'email'>): string | null {
  const raw = person.domain || person.website;
  if (raw) {
    try {
      const host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname.toLowerCase();
      return host.replace(/^www\./, '') || null;
    } catch {
      return null;
    }
  }
  return null;
}
