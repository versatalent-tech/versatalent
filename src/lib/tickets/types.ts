/**
 * Ticket sales: shared options and helpers. No imports: used by the API,
 * the buying page and the admin.
 */

/** How long an unpaid order keeps its tickets */
export const HOLD_MINUTES = 30;

/**
 * Session storage key for an order on its way to SumUp from the buying page,
 * so coming back with the Back button can cancel it. The order page clears it.
 */
export const ticketCheckoutKey = (eventId: string) => `vt-ticket-checkout:${eventId}`;

export const AGE_RANGES = ['18-24', '25-34', '35-44', '45-54', '55+'] as const;

export const HEARD_FROM = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  friend: 'A friend',
  artist: 'One of the artists',
  versatalent_card: 'A VersaTalent card',
  flyer_poster: 'Flyer or poster',
  venue: 'The venue',
  newsletter: 'Our newsletter',
  google: 'Google',
  other: 'Other',
} as const;
export type HeardFrom = keyof typeof HEARD_FROM;

export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: 'Awaiting payment',
  paid: 'Paid',
  payment_failed: 'Payment failed',
  expired: 'Expired',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};

/**
 * An Instagram handle from whatever was typed: "@name", "name",
 * "instagram.com/name" or a full link. Null if it can't be a handle.
 */
export function normaliseInstagram(input: string): string | null {
  let v = input.trim();
  const link = v.match(/^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/([^/?#\s]+)/i);
  if (link) v = link[1];
  v = v.replace(/^@+/, '').trim().toLowerCase();
  // Instagram usernames: letters, numbers, full stops and underscores, up to 30
  if (!/^[a-z0-9._]{1,30}$/.test(v) || v.startsWith('.') || v.endsWith('.') || v.includes('..')) return null;
  return v;
}

export function instagramUrl(handle: string): string {
  return `https://www.instagram.com/${encodeURIComponent(handle)}/`;
}

export function formatPrice(cents: number, currency = 'GBP'): string {
  if (cents === 0) return 'Free';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency, minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
}

export const MEMBER_TIERS = ['silver', 'gold', 'black'] as const;
export type MemberTier = (typeof MEMBER_TIERS)[number];

/** Who a ticket type is for: no tiers and not founding-only means everyone */
export interface TicketAccess {
  member_tiers: MemberTier[];
  /** The buyer must also be an active Founding member */
  founding_only: boolean;
}

/** Can this buyer (null = no card or pass) buy the ticket? ticket_order_create() applies the same rule */
export function canBuyTicket(access: TicketAccess, member: { tier: string | null; founding: boolean } | null): boolean {
  if (access.member_tiers.length > 0 && !access.member_tiers.some((t) => t === member?.tier)) return false;
  return !access.founding_only || member?.founding === true;
}

/** e.g. "Silver and Gold members", "Gold Founding members"; null for everyone */
export function ticketAccessLabel({ member_tiers, founding_only }: TicketAccess): string | null {
  if (member_tiers.length === 0 && !founding_only) return null;
  const tiers = MEMBER_TIERS.filter((t) => member_tiers.includes(t)).map((t) => t.charAt(0).toUpperCase() + t.slice(1));
  const list = tiers.length > 2 ? `${tiers.slice(0, -1).join(', ')} and ${tiers[tiers.length - 1]}` : tiers.join(' and ');
  return [list, founding_only ? 'Founding' : '', 'members'].filter(Boolean).join(' ');
}

/** A ticket type as the buying page sees it */
export interface PublicTicketType {
  id: string;
  name: string;
  description: string | null;
  price_cents: number;
  currency: string;
  max_per_order: number;
  /** null = no limit shown; 0 = sold out */
  remaining: number | null;
  on_sale: boolean;
  /** Why it can't be bought yet, e.g. "On sale from 1 Nov, 10:00" */
  note: string | null;
  /** On sale now only through Founding early access */
  early: boolean;
  /** Members this ticket is kept for, e.g. "Gold members"; null = everyone */
  members: string | null;
}

/** Founding early access, as the buying page sees it */
export interface PublicEarlyAccess {
  /** Hours before general sale that Founding members can buy */
  hours: number;
  /** Most early tickets per member per event */
  limit: number;
  /** The buyer is an active Founding member: how many early tickets they can still buy here */
  member_left: number | null;
}

export interface PublicTicketEvent {
  id: string;
  title: string;
  starts_at: string;
  venue: string | null;
  image_url: string | null;
  /** Only the tickets this buyer can buy; others' members' tickets are left out */
  ticket_types: PublicTicketType[];
  /** Members' tickets were left out (no names, prices or tiers are given) */
  hidden_member_tickets: boolean;
  /** Null when early access is off */
  early_access: PublicEarlyAccess | null;
}

/** What the buyer sees after paying */
export interface PublicOrder {
  id: string;
  reference: string;
  status: string;
  event: { id: string | null; title: string; starts_at: string | null; venue: string | null };
  first_name: string;
  email: string;
  quantity: number;
  total_cents: number;
  currency: string;
  items: { name: string; quantity: number; unit_price_cents: number }[];
  points_awarded: number;
  /** The membership the order earns points for, if any */
  member: { first_name: string; tier: string | null } | null;
  can_retry: boolean;
}

/** A membership card holder, as shown to whoever is buying with that card */
export interface CardMember {
  id: string;
  first_name: string;
  tier: string | null;
  /** Has an active V•PRIVILEGE Founding Membership */
  founding: boolean;
}

export interface EventOnSale {
  id: string;
  title: string;
  starts_at: string;
  venue: string | null;
  /** On sale to this Founding member before general sale */
  early: boolean;
}
