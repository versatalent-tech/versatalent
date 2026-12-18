import type { NextRequest } from 'next/server';
import { requireTeamPermission } from '@/lib/middleware/auth';
import { can } from '@/lib/auth/permissions';
import {
  getDashboardSummary,
  getScopedDashboardSummary,
  type DashboardAttentionItem,
} from '@/lib/db/repositories/dashboard';
import { getCrmAttention, getCrmScope } from '@/lib/db/repositories/crm';
import { countDue } from '@/lib/db/repositories/prospecting';
import { getTalentScope } from '@/lib/db/repositories/team';
import {
  countDeclinedUpcoming,
  countHoldsStartingSoon,
  getBookingScope,
  listUpcomingBookings,
  summariseOwedPayouts,
} from '@/lib/db/repositories/bookings';
import { summariseOwedStaffShares } from '@/lib/db/repositories/staff-shares';
import { countPendingFeeRequests } from '@/lib/db/repositories/fee-requests';
import { formatCurrency } from '@/lib/utils/formatting';
import { sql } from '@/lib/db/client';
import { countCardRequests } from '@/lib/db/repositories/membership';
import { getFoundingSettings, getFoundingStats } from '@/lib/db/repositories/founding';
import { getCampaignSettings, listCandidates } from '@/lib/db/repositories/outreach';
import { countReferralsToReview } from '@/lib/db/repositories/referrals';
import { countQueues } from '@/lib/db/repositories/customer-messages';
import { listExpiringDocuments } from '@/lib/db/repositories/documents';
import { EXPIRY_WARNING_DAYS } from '@/lib/documents/types';
import { STALE_DEAL_DAYS } from '@/lib/crm/types';
import { summariseCreativePay } from '@/lib/db/repositories/creative-payouts';
import { getCreativeTakings, getMoneyOwed } from '@/lib/db/repositories/creative-money-owed';
import { isFeatureEnabled } from '@/lib/db/repositories/platform-settings';
import { creativeAttentionItems } from '@/lib/creative/dashboard';
import { errorResponse, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// GET /api/admin/dashboard - figures for the admin home page, shaped by role
export async function GET(request: NextRequest) {
  const auth = await requireTeamPermission('dashboard.view');
  if ('response' in auth) return auth.response;

  const { session } = auth;
  const viewer = { name: session.name ?? null, role: session.role, canUseCrm: can(session.role, 'crm.view') };

  try {
    const scope = await getTalentScope(session);
    const bookingScope = await getBookingScope(session);
    const [summary, crmItems, upcomingBookings, holdsSoon, declined, profileRequests, owed, cards, founding, renewalsDue, referralsToReview, expiringDocs, teamOwed, feeRequests, ticketMessages] = await Promise.all([
      scope === 'all' ? getDashboardSummary() : getScopedDashboardSummary(scope),
      viewer.canUseCrm ? crmAttentionItems(session) : Promise.resolve([]),
      listUpcomingBookings(bookingScope),
      countHoldsStartingSoon(bookingScope),
      countDeclinedUpcoming(bookingScope),
      can(session.role, 'portal.manage')
        ? sql`SELECT COUNT(*) AS n FROM talent_profile_changes WHERE status = 'pending'`.then((r: any) => Number(r[0].n))
        : Promise.resolve(0),
      can(session.role, 'payouts.manage') ? summariseOwedPayouts(bookingScope) : Promise.resolve({ count: 0, totals: [] }),
      can(session.role, 'venue.manage') ? countCardRequests() : Promise.resolve(null),
      can(session.role, 'venue.manage')
        ? getFoundingSettings().then(getFoundingStats).catch(() => null)
        : Promise.resolve(null),
      can(session.role, 'venue.manage')
        ? getCampaignSettings()
            .then((c) => (c.founding_renewal.enabled ? listCandidates('founding_renewal', request.nextUrl.origin).then((l) => l.length) : 0))
            .catch(() => 0)
        : Promise.resolve(0),
      can(session.role, 'venue.manage') ? countReferralsToReview().catch(() => 0) : Promise.resolve(0),
      can(session.role, 'bookings.edit')
        ? listExpiringDocuments(bookingScope, EXPIRY_WARNING_DAYS, session.role === 'admin').catch(() => [])
        : Promise.resolve([]),
      can(session.role, 'payouts.team') ? summariseOwedStaffShares() : Promise.resolve({ count: 0, totals: [] }),
      can(session.role, 'fees.approve') ? countPendingFeeRequests() : Promise.resolve(0),
      // Before migration 046 runs the tables don't exist: show nothing rather than fail
      can(session.role, 'venue.manage') ? countQueues().catch(() => null) : Promise.resolve(null),
    ]);

    const bookingItems: DashboardAttentionItem[] =
      holdsSoon > 0 && can(session.role, 'bookings.edit')
        ? [{
            key: 'holds-soon',
            severity: 'medium',
            label: `${plural(holdsSoon, 'booking')} in the next 14 days still on hold`,
            detail: 'Confirm with the client or release the date.',
            href: '/admin/bookings',
          }]
        : [];
    if (declined > 0 && can(session.role, 'bookings.edit')) {
      bookingItems.unshift({
        key: 'declined-bookings',
        severity: 'high',
        label: `${plural(declined, 'upcoming booking')} declined by the talent`,
        detail: 'Find a replacement or cancel with the client.',
        href: '/admin/bookings',
      });
    }
    if (owed.count > 0) {
      bookingItems.push({
        key: 'payouts-owed',
        severity: 'medium',
        label: `${plural(owed.count, 'finished job')} not paid to the talent yet`,
        detail: `${owed.totals.map((t) => formatCurrency(t.cents, t.currency)).join(' + ')} owed in total.`,
        href: '/admin/bookings/payouts',
      });
    }
    if (feeRequests > 0) {
      bookingItems.push({
        key: 'fee-requests',
        severity: 'medium',
        label: `${plural(feeRequests, 'fee change')} waiting for approval`,
        detail: "Managers' changes to fees or commission.",
        href: '/admin/bookings/fee-approvals',
      });
    }
    if (teamOwed.count > 0) {
      bookingItems.push({
        key: 'team-pay-owed',
        severity: 'medium',
        label: `${plural(teamOwed.count, 'team share')} from finished jobs not paid yet`,
        detail: `${teamOwed.totals.map((t) => formatCurrency(t.cents, t.currency)).join(' + ')} owed to managers and road managers.`,
        href: '/admin/bookings/payouts?tab=team',
      });
    }
    const cardsToSend = cards ? cards.to_post + cards.card_assigned : 0;
    if (cardsToSend > 0) {
      bookingItems.unshift({
        key: 'cards-to-post',
        severity: 'high',
        label: `${plural(cardsToSend, 'membership card')} to post`,
        detail: 'Paid online applications: link a card, write it and post it.',
        href: '/admin/membership-cards',
      });
    }
    if (founding && founding.needs_refund > 0) {
      bookingItems.unshift({
        key: 'founding-refunds',
        severity: 'high',
        label: `${plural(founding.needs_refund, 'Founding Membership payment')} to refund`,
        detail: 'Money arrived that didn’t start a membership year (e.g. paid twice). Refund it in SumUp.',
        href: '/admin/founding-members',
      });
    }
    if (renewalsDue > 0) {
      bookingItems.push({
        key: 'founding-renewals',
        severity: 'medium',
        label: `${plural(renewalsDue, 'Founding Membership')} ending within 30 days`,
        detail: 'Send the renewal reminder from Member outreach, then mark it sent.',
        href: '/admin/outreach',
      });
    }
    if (ticketMessages && ticketMessages.confirmation > 0) {
      bookingItems.push({
        key: 'ticket-confirmations',
        severity: 'medium',
        label: `${plural(ticketMessages.confirmation, 'ticket buyer')} waiting for their tickets`,
        detail: 'Make the PDF, send it with the confirmation message, then mark it sent.',
        href: '/admin/messages',
      });
    }
    if (ticketMessages && ticketMessages.reminder > 0) {
      bookingItems.push({
        key: 'ticket-reminders',
        severity: 'low',
        label: `${plural(ticketMessages.reminder, 'ticket buyer')} to remind about an event in the next 3 days`,
        detail: 'Send the reminder from Customer messages.',
        href: '/admin/messages',
      });
    }
    if (ticketMessages && ticketMessages.follow_up > 0) {
      bookingItems.push({
        key: 'ticket-follow-ups',
        severity: 'low',
        label: `${plural(ticketMessages.follow_up, 'ticket buyer')} to follow up after an event`,
        detail: 'Thank them for coming (or let them know you missed them) from Customer messages.',
        href: '/admin/messages',
      });
    }
    if (referralsToReview > 0) {
      bookingItems.push({
        key: 'referrals-review',
        severity: 'low',
        label: `${plural(referralsToReview, 'referral')} to review`,
        detail: 'Flagged (shared phone or address, or over the yearly limit) before points are paid.',
        href: '/admin/referrals',
      });
    }
    if (expiringDocs.length > 0) {
      bookingItems.push({
        key: 'documents-expiring',
        severity: 'medium',
        label: `${plural(expiringDocs.length, 'talent document')} expired, expiring soon or due for deletion`,
        detail: 'Insurance and ID documents: ask the talent for a new copy, or delete ID documents past their date.',
        href: '/admin/bookings/talent-documents',
      });
    }
    if (profileRequests > 0) {
      bookingItems.push({
        key: 'profile-requests',
        severity: 'low',
        label: `${plural(profileRequests, 'profile change')} waiting for approval`,
        detail: 'Talents suggested edits to their public profiles.',
        href: '/admin/talent-portal',
      });
    }
    // VersaTalent Creative money, for those who see Creative finance (admins), while Creative is on
    const creative = can(session.role, 'creative.finance') ? await creativeMoney(bookingScope) : null;
    if (creative) bookingItems.push(...creative.items);
    const attention = [...crmItems, ...bookingItems, ...summary.attention];

    const data =
      scope === 'all'
        ? { view: 'full' as const, viewer, ...summary, upcoming_bookings: upcomingBookings, attention, creative_takings: creative?.takings ?? null }
        : { view: 'scoped' as const, viewer, ...summary, upcoming_bookings: upcomingBookings, attention };

    const response = successResponse(data);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch (error) {
    console.error('Error building admin dashboard:', error);
    return errorResponse('Failed to load dashboard figures', 500);
  }
}

async function crmAttentionItems(session: Parameters<typeof getCrmScope>[0]): Promise<DashboardAttentionItem[]> {
  const scope = await getCrmScope(session);
  const [crm, prospectingDue] = await Promise.all([
    getCrmAttention(scope, can(session.role, 'enquiries.view')),
    scope.userId ? countDue(scope, scope.userId).catch(() => 0) : Promise.resolve(0),
  ]);
  const items: DashboardAttentionItem[] = [];

  if (crm.new_enquiries) {
    items.push({
      key: 'new-enquiries',
      severity: 'high',
      label: `${crm.new_enquiries} new website ${crm.new_enquiries === 1 ? 'enquiry' : 'enquiries'}`,
      detail: 'Reply quickly: convert to a deal, archive or mark as spam.',
      href: '/admin/crm/enquiries',
    });
  }
  if (crm.overdue_tasks) {
    items.push({
      key: 'overdue-tasks',
      severity: 'high',
      label: `${plural(crm.overdue_tasks, 'overdue task')} of yours`,
      detail: 'Follow-ups that are past their due date.',
      href: '/admin/crm/tasks',
    });
  }
  if (prospectingDue > 0) {
    items.push({
      key: 'prospecting-due',
      severity: 'medium',
      label: `${plural(prospectingDue, 'prospecting step')} due today`,
      detail: 'Send them from your own email, LinkedIn or phone, then record what happened.',
      href: '/admin/crm/prospecting',
    });
  }
  if (crm.stale_deals) {
    items.push({
      key: 'stale-deals',
      severity: 'medium',
      label: `${plural(crm.stale_deals, 'deal')} gone quiet`,
      detail: `No activity for ${STALE_DEAL_DAYS}+ days. Log a follow-up or close them.`,
      href: '/admin/crm',
    });
  }
  return items;
}

/**
 * Creative's money to act on, and its takings. Nothing while Creative's admin
 * is switched off, and nothing rather than a failed dashboard if a Creative
 * query fails (e.g. before migration 067 runs on the database).
 */
async function creativeMoney(scope: Awaited<ReturnType<typeof getBookingScope>>) {
  try {
    if (!(await isFeatureEnabled('creative_admin'))) return null;
    const [pay, owed, takings] = await Promise.all([
      summariseCreativePay(scope).catch(() => ({ owedCount: 0, owedPence: 0, unconfirmedDays: 0 })),
      getMoneyOwed(true),
      getCreativeTakings(),
    ]);
    const customerLines = owed.lines.filter((l) => l.kind !== 'refund');
    const refunds = owed.lines.filter((l) => l.kind === 'refund');
    return {
      items: creativeAttentionItems({
        payOwed: { count: pay.owedCount, pence: pay.owedPence },
        unconfirmedDays: pay.unconfirmedDays,
        customerOwed: {
          count: customerLines.length,
          pence: customerLines.reduce((n, l) => n + l.amountPence, 0),
          overdue: customerLines.filter((l) => l.state === 'overdue').length,
        },
        refundsDue: { count: refunds.length, pence: owed.totals.refund },
      }),
      takings,
    };
  } catch (error) {
    console.error('Dashboard: Creative money unavailable', error);
    return null;
  }
}
