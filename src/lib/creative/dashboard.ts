/**
 * VersaTalent Creative money on the admin dashboard: what needs doing
 * (models to pay, pay to confirm, customer balances to chase, refunds to
 * make), as "Needs attention" items. Pure, so it can be tested.
 */

export interface CreativeAttentionItem {
  key: string;
  severity: 'high' | 'medium' | 'low';
  label: string;
  detail: string;
  href: string;
}

export interface CreativeMoneyFigures {
  /** Confirmed model pay for ended days, not paid out yet */
  payOwed: { count: number; pence: number };
  /** Ended days (last 6 months) with model pay still to confirm */
  unconfirmedDays: number;
  /** Customer balances and payment requests still open */
  customerOwed: { count: number; pence: number; overdue: number };
  /** Refunds the agency owes customers */
  refundsDue: { count: number; pence: number };
}

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const gbp = (pence: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(pence / 100);

export function creativeAttentionItems(f: CreativeMoneyFigures): CreativeAttentionItem[] {
  const items: CreativeAttentionItem[] = [];
  if (f.refundsDue.count > 0) {
    items.push({
      key: 'creative-refunds-due',
      severity: 'high',
      label: `${plural(f.refundsDue.count, 'Creative refund')} to make`,
      detail: `${gbp(f.refundsDue.pence)} owed back to customers. Refund in SumUp, then record it on the booking.`,
      href: '/admin/creative/money-owed',
    });
  }
  if (f.customerOwed.count > 0) {
    items.push({
      key: 'creative-customer-owed',
      severity: f.customerOwed.overdue > 0 ? 'high' : 'medium',
      label: `${gbp(f.customerOwed.pence)} owed by Creative customers`,
      detail:
        f.customerOwed.overdue > 0
          ? `${plural(f.customerOwed.overdue, 'payment')} overdue of ${f.customerOwed.count}. Send a reminder from Money owed.`
          : `${plural(f.customerOwed.count, 'balance or payment request', 'balances or payment requests')}, none overdue yet.`,
      href: '/admin/creative/money-owed',
    });
  }
  if (f.payOwed.count > 0) {
    items.push({
      key: 'creative-pay-owed',
      severity: 'medium',
      label: `${plural(f.payOwed.count, 'Creative day')} not paid to the model yet`,
      detail: `${gbp(f.payOwed.pence)} of confirmed model pay owed in total.`,
      href: '/admin/bookings/payouts',
    });
  }
  if (f.unconfirmedDays > 0) {
    items.push({
      key: 'creative-pay-unconfirmed',
      severity: 'low',
      label: `${plural(f.unconfirmedDays, 'finished Creative day')} with model pay to confirm`,
      detail: 'Confirm each model’s pay on the day’s finance panel, then pay it from Payouts.',
      href: '/admin/creative/days',
    });
  }
  return items;
}
