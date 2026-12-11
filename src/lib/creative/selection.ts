/**
 * Choosing photographs to edit (step 5b): the allowance, and the price of
 * photographs beyond it. No database or framework imports.
 */

export interface PhotoPack {
  addonId: string;
  name: string;
  photos: number;
  pence: number;
}

export interface ExtraPrice {
  /** Photographs the mix covers (can be more than asked, when that's cheaper) */
  photos: number;
  pence: number;
  lines: { addonId: string; name: string; quantity: number; pence: number }[];
}

/**
 * The cheapest mix of photo packs covering at least `n` photographs, any
 * number of each (decided 11 Dec 2026). Null when nothing can price it.
 */
export function priceExtras(n: number, packs: PhotoPack[]): ExtraPrice | null {
  if (n <= 0) return { photos: 0, pence: 0, lines: [] };
  const usable = packs.filter((p) => p.photos > 0 && p.pence >= 0);
  if (usable.length === 0) return null;
  // best[k]: cheapest way to buy exactly k photographs; look up to n + the largest pack
  const limit = n + Math.max(...usable.map((p) => p.photos));
  const best: number[] = new Array(limit + 1).fill(Infinity);
  const via: number[] = new Array(limit + 1).fill(-1);
  best[0] = 0;
  for (let k = 1; k <= limit; k++) {
    usable.forEach((p, i) => {
      if (p.photos <= k && best[k - p.photos] + p.pence < best[k]) {
        best[k] = best[k - p.photos] + p.pence;
        via[k] = i;
      }
    });
  }
  // The cheapest total at or above n; on a tie, the fewest photographs
  let pick = -1;
  for (let k = n; k <= limit; k++) if (best[k] < Infinity && (pick < 0 || best[k] < best[pick])) pick = k;
  if (pick < 0) return null;
  const count = new Map<number, number>();
  for (let k = pick; k > 0; k -= usable[via[k]].photos) count.set(via[k], (count.get(via[k]) ?? 0) + 1);
  const lines = [...count.entries()]
    .sort(([a], [b]) => usable[b].photos - usable[a].photos)
    .map(([i, quantity]) => ({ addonId: usable[i].addonId, name: usable[i].name, quantity, pence: usable[i].pence * quantity }));
  return { photos: pick, pence: best[pick], lines };
}

/** "3 additional edited photographs" */
export function extraReason(photos: number): string {
  return photos === 1 ? '1 additional edited photograph' : `${photos} additional edited photographs`;
}

export interface Allowance {
  /** From the package and its photo add-ons, or what staff set */
  included: number;
  /** Paid for through selections */
  paidExtras: number;
  total: number;
}

export function allowance(a: { fromBooking: number; override: number | null; paidExtras: number }): Allowance {
  const included = a.override ?? a.fromBooking;
  return { included, paidExtras: a.paidExtras, total: included + a.paidExtras };
}

export type SelectionState = 'choosing' | 'sent' | 'awaiting_payment' | 'price_to_confirm' | 'paid';

/** Can the customer still change what they've chosen */
export function customerCanChoose(g: { status: string; dueAt: string | null; submittedAt: string | null; requestStatus: string | null }, now = new Date()): boolean {
  if (g.status !== 'open' || !g.dueAt || new Date(g.dueAt).getTime() <= now.getTime()) return false;
  return !g.submittedAt;
}

/** Can the customer take back a sent selection: only while its extra payment is unpaid, before the deadline */
export function customerCanReopen(g: { status: string; dueAt: string | null; submittedAt: string | null; requestStatus: string | null; priceToConfirm: boolean }, now = new Date()): boolean {
  if (g.status !== 'open' || !g.dueAt || new Date(g.dueAt).getTime() <= now.getTime() || !g.submittedAt) return false;
  return g.requestStatus === 'open' || g.priceToConfirm;
}
