/**
 * What team notifications say (admins, managers, road managers). Road
 * managers see none of the money or client details, so no team message
 * carries either: fees stay on the approvals page, clients on the booking.
 * Pure functions, relative imports only (the reminders job uses them).
 */
import { AGENCY_TIME_ZONE, type Booking } from '../bookings/types';
import type { NotificationMessage } from './types';

const TITLE_MAX = 80;
const BODY_MAX = 200;

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

function message(m: NotificationMessage): NotificationMessage {
  return { ...m, title: cut(m.title, TITLE_MAX), body: cut(m.body, BODY_MAX) };
}

const ukDay = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: AGENCY_TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
const ukTime = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: AGENCY_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
const ukDate = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: AGENCY_TIME_ZONE, day: 'numeric', month: 'short' }).format(new Date(iso));
/** "Sat 14 Nov, 21:00" */
const when = (iso: string) => `${ukDay(iso)}, ${ukTime(iso)}`;
/** "14 Nov" or "14 Nov – 16 Nov" for YYYY-MM-DD days */
const dayRange = (from: string, to: string) => {
  const day = (d: string) => ukDate(`${d}T12:00:00Z`);
  return from === to ? day(from) : `${day(from)} – ${day(to)}`;
};

export const TEAM_LINKS = {
  dashboard: '/admin',
  tasks: '/admin/crm/tasks',
  bookings: '/admin/bookings',
  feeApprovals: '/admin/bookings/fee-approvals',
  talentPortal: '/admin/talent-portal',
  enquiries: '/admin/crm/enquiries',
  membershipCards: '/admin/membership-cards',
  founding: '/admin/founding-members',
  creativeEnquiries: '/admin/creative/enquiries',
  creativeBookings: '/admin/creative/bookings',
  creativeDays: '/admin/creative/days',
  creativeQuotes: '/admin/creative/quotes',
} as const;

/** taskLink: the CRM task list for those who can open it, else the dashboard (road managers' "Your tasks") */
export function teamTaskAssigned(t: { subject: string; due_at: string | null }, taskLink: string): NotificationMessage {
  const due = t.due_at ? ` · due ${ukDate(t.due_at)}` : '';
  return message({ kind: 'task_assigned', title: 'New task for you', body: cut(t.subject, BODY_MAX - due.length) + due, link: taskLink });
}

export function teamTaskDue(t: { id: string; subject: string }, day: string, taskLink: string): NotificationMessage {
  return message({ kind: 'task_due', title: 'Task due tomorrow', body: t.subject, link: taskLink, dedupeKey: `task_due:${t.id}:${day}` });
}

const bookingLine = (b: Pick<Booking, 'title' | 'starts_at' | 'talent'>) => [b.talent.name, b.title, when(b.starts_at)].join(' · ');

/**
 * What the talent's team hears about a booking being created (before = null)
 * or saved. At most one message per talent's team: moved to another talent,
 * new, cancelled, confirmed, rescheduled. Unlike the talent's own
 * notifications this doesn't wait for the booking to be shared.
 */
export function teamBookingChanges(before: Booking | null, after: Booking): { talentId: string; message: NotificationMessage }[] {
  const link = TEAM_LINKS.bookings;
  const out: { talentId: string; message: NotificationMessage }[] = [];
  const add = (talentId: string, kind: NotificationMessage['kind'], title: string, body: string) =>
    out.push({ talentId, message: message({ kind, title, body, link }) });

  if (!before) {
    if (after.status !== 'cancelled') add(after.talent.id, 'booking_shared', 'New booking', bookingLine(after));
    return out;
  }
  if (before.talent.id !== after.talent.id) {
    if (before.status !== 'cancelled') {
      add(before.talent.id, 'booking_cancelled', 'Booking moved to another talent', `${bookingLine(before)} · now ${after.talent.name}`);
    }
    if (after.status !== 'cancelled') add(after.talent.id, 'booking_shared', 'New booking', bookingLine(after));
    return out;
  }
  if (after.status !== before.status && after.status === 'cancelled') {
    add(after.talent.id, 'booking_cancelled', 'Booking cancelled', bookingLine(after));
  } else if (after.status !== before.status && after.status === 'confirmed') {
    add(after.talent.id, 'booking_confirmed', 'Booking confirmed', bookingLine(after));
  } else if (after.status !== 'cancelled' && (before.starts_at !== after.starts_at || before.ends_at !== after.ends_at)) {
    add(after.talent.id, 'booking_changed', 'Booking rescheduled', `${bookingLine(after)}–${ukTime(after.ends_at)}`);
  }
  return out;
}

export function bookingResponse(
  b: { title: string; starts_at: string },
  talentName: string,
  response: 'accepted' | 'declined',
  note: string | null
): NotificationMessage {
  const parts = [b.title, when(b.starts_at)];
  if (note) parts.push(`“${note}”`);
  return message({
    kind: 'booking_response',
    title: `${talentName} ${response} a booking`,
    body: parts.join(' · '),
    link: TEAM_LINKS.bookings,
  });
}

export function timeOffAdded(
  talentName: string,
  a: { starts_on: string; ends_on: string; kind: 'unavailable' | 'tentative'; note: string | null }
): NotificationMessage {
  const parts = [dayRange(a.starts_on, a.ends_on), a.kind === 'tentative' ? 'Maybe available' : 'Unavailable'];
  if (a.note) parts.push(a.note);
  return message({ kind: 'time_off_added', title: `${talentName} added time off`, body: parts.join(' · '), link: TEAM_LINKS.bookings });
}

export function profileSubmitted(talentName: string, fields: string[]): NotificationMessage {
  return message({
    kind: 'profile_submitted',
    title: 'Profile change to review',
    body: `${talentName}: ${fields.map((f) => f.replace('_', ' ')).join(', ')}`,
    link: TEAM_LINKS.talentPortal,
  });
}

export function feeRequestWaiting(b: { title: string; talentName: string }, requestedBy: string | null): NotificationMessage {
  return message({
    kind: 'fee_request_waiting',
    title: 'Fee change to approve',
    body: [b.talentName, b.title, requestedBy ? `from ${requestedBy}` : null].filter(Boolean).join(' · '),
    link: TEAM_LINKS.feeApprovals,
  });
}

export function feeRequestDecided(b: { title: string; talentName: string }, approved: boolean, note: string | null): NotificationMessage {
  return message({
    kind: 'fee_request_decided',
    title: approved ? 'Fee change approved' : 'Fee change not approved',
    body: [b.talentName, b.title, note].filter(Boolean).join(' · '),
    link: TEAM_LINKS.bookings,
  });
}

export function enquiryReceived(e: { form: string; name: string; subject: string | null }): NotificationMessage {
  const label =
    e.form === 'booking' ? 'New booking enquiry' : e.form === 'talent' ? 'New talent application' : e.form === 'brand' ? 'New brand enquiry' : 'New enquiry';
  return message({ kind: 'enquiry_received', title: label, body: [e.name, e.subject].filter(Boolean).join(' · '), link: TEAM_LINKS.enquiries });
}

/** A private production enquiry or availability request from the /creative pages: admins */
export function creativeEnquiryReceived(e: { id: string; kind: 'private_production' | 'availability'; name: string; brand: string | null }): NotificationMessage {
  return message({
    kind: 'creative_enquiry',
    title: e.kind === 'private_production' ? 'New private production enquiry' : 'New Creative availability request',
    body: [e.name, e.brand].filter(Boolean).join(' · '),
    link: `${TEAM_LINKS.creativeEnquiries}?id=${e.id}`,
    dedupeKey: `creative_enquiry:${e.id}`,
  });
}

/**
 * A Creative booking after a verified payment: a new conditional reservation,
 * or one an admin must sort out (paid after its session was lost, or paid twice).
 */
export function creativeBookingPaid(b: {
  id: string;
  reference: string;
  outcome: 'reserved' | 'needs_resolution' | 'overpaid';
  customer: string;
  day: string;
  dayStartsAt: string;
}): NotificationMessage {
  const title =
    b.outcome === 'reserved' ? 'New Creative reservation' : b.outcome === 'overpaid' ? 'Creative booking paid twice: refund one' : 'Creative booking needs you';
  return message({
    kind: 'creative_booking',
    title,
    body: [b.reference, b.customer, b.day, when(b.dayStartsAt)].join(' · '),
    link: `${TEAM_LINKS.creativeBookings}?id=${b.id}`,
    dedupeKey: `creative_booking:${b.id}:${b.outcome}`,
  });
}

/** A new VIP programme member: their first card was paid for (or the fee waived) */
export function memberJoined(m: { requestId: string; name: string; city: string | null }): NotificationMessage {
  return message({
    kind: 'member_joined',
    title: 'New VIP member',
    body: [m.name, m.city, 'card to post'].filter(Boolean).join(' · '),
    link: TEAM_LINKS.membershipCards,
    dedupeKey: `member_joined:${m.requestId}`,
  });
}

/** A Founding Membership was paid for: a new Founding Member, or a renewal */
export function foundingJoined(m: {
  membershipId: string;
  name: string;
  foundingNumber: number | null;
  renewal: boolean;
  inPerson: boolean;
}): NotificationMessage {
  return message({
    kind: 'founding_joined',
    title: m.renewal ? 'Founding Membership renewed' : 'New Founding Member',
    body: [m.name, m.foundingNumber ? `#${m.foundingNumber}` : null, m.inPerson ? 'paid in person' : 'paid online'].filter(Boolean).join(' · '),
    link: TEAM_LINKS.founding,
    dedupeKey: `founding_joined:${m.membershipId}`,
  });
}

/** A production day now meets every minimum it has: an admin can confirm it (never automatic) */
export function creativeDayMinimumReached(d: { id: string; title: string; startsAt: string; bookings: number }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: 'Creative day reached its minimum',
    body: [d.title, when(d.startsAt), `${d.bookings} paid booking${d.bookings === 1 ? '' : 's'}`, 'check models and suppliers, then confirm'].join(' · '),
    link: `${TEAM_LINKS.creativeDays}/${d.id}`,
    dedupeKey: `creative_day_minimum:${d.id}`,
  });
}

/** The booking deadline passed and the day still falls short: extend, postpone or cancel */
export function creativeDayShort(d: { id: string; title: string; startsAt: string; missing: string[] }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: 'Creative day short of its minimum',
    body: [d.title, when(d.startsAt), d.missing.join(', '), 'extend, postpone or cancel'].join(' · '),
    link: `${TEAM_LINKS.creativeDays}/${d.id}`,
    dedupeKey: `creative_day_short:${d.id}`,
  });
}

/** Someone joined the waiting list for a fully booked Creative day */
export function creativeWaitlistJoined(w: { id: string; dayId: string; dayTitle: string; dayStartsAt: string; name: string; brand: string | null; place: number }): NotificationMessage {
  return message({
    kind: 'creative_enquiry',
    title: 'New on a Creative waiting list',
    body: [[w.name, w.brand].filter(Boolean).join(', '), `${w.dayTitle}, ${when(w.dayStartsAt)}`, `number ${w.place} in the queue`].join(' · '),
    link: `${TEAM_LINKS.creativeDays}/${w.dayId}#waitlist`,
    dedupeKey: `creative_waitlist_joined:${w.id}`,
  });
}

/** A session freed up on a day with people waiting; `since` makes each free spell its own message */
export function creativeWaitlistSessionFree(d: { dayId: string; dayTitle: string; dayStartsAt: string; free: number; waiting: number; since: string }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: d.free === 1 ? 'A session is free: offer it to the waiting list' : `${d.free} sessions are free: offer them to the waiting list`,
    body: [`${d.dayTitle}, ${when(d.dayStartsAt)}`, `${d.waiting} ${d.waiting === 1 ? 'person' : 'people'} waiting`].join(' · '),
    link: `${TEAM_LINKS.creativeDays}/${d.dayId}#waitlist`,
    dedupeKey: `creative_waitlist_free:${d.dayId}:${d.since}`,
  });
}

const OFFER_TITLES = {
  accepted: 'New date accepted',
  declined: 'New date declined: refund due',
  lapsed: 'Offer of a new date lapsed',
  withdrawn: 'Offer of a new date withdrawn',
} as const;

/** A customer answered an offer of another session, or it ended without an answer */
export function creativeOfferEnded(o: {
  offerId: string;
  bookingId: string;
  reference: string;
  customer: string;
  outcome: keyof typeof OFFER_TITLES;
}): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: OFFER_TITLES[o.outcome],
    body: [o.reference, o.customer].join(' · '),
    link: `${TEAM_LINKS.creativeBookings}?id=${o.bookingId}`,
    dedupeKey: `creative_offer:${o.offerId}:${o.outcome}`,
  });
}

/** A customer sent their creative brief (once per version) */
export function creativeBriefSubmitted(b: { bookingId: string; reference: string; customer: string; version: number }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: b.version > 1 ? `Creative brief updated (version ${b.version})` : 'Creative brief to review',
    body: [b.reference, b.customer].join(' · '),
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_brief:${b.bookingId}:${b.version}`,
  });
}

/** A customer commented on a proof (once per proof per comment) */
export function creativeProofComment(b: { bookingId: string; reference: string; customer: string; proof: string; comment: string; at: string }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: `Comment on proof ${b.proof}`,
    body: `${b.customer}: ${b.comment.length > 140 ? `${b.comment.slice(0, 139)}…` : b.comment}`,
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_proof_comment:${b.proof}:${b.at}`,
  });
}

/** Finals sent for quality review (once per sending) */
export function creativeFinalsForReview(b: { bookingId: string; reference: string; customer: string; files: number; by: string; at: string }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: 'Final files ready for review',
    body: `${[b.reference, b.customer].join(' · ')} · ${b.files} ${b.files === 1 ? 'file' : 'files'} · sent by ${b.by}`,
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_finals_review:${b.bookingId}:${b.at}`,
  });
}

/** A customer asked to use their content more widely */
export function creativeUsageRequested(b: { bookingId: string; reference: string; customer: string; kinds: string; id: string }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: 'Extended usage requested',
    body: `${[b.reference, b.customer].join(' · ')} · ${b.kinds}`,
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_usage:${b.id}`,
  });
}

/** A customer asked for a change to their delivered content */
export function creativeRevisionRequested(b: { bookingId: string; reference: string; customer: string; about: string; comment: string; id: string }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: `Change requested: ${b.about}`,
    body: `${[b.reference, b.customer].join(' · ')}: ${b.comment.length > 140 ? `${b.comment.slice(0, 139)}…` : b.comment}`,
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_revision:${b.id}`,
  });
}

/** A customer sent their choice of photographs (once per sending) */
export function creativeSelectionSent(b: { bookingId: string; reference: string; customer: string; selected: number; extra: string | null; at: string }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: 'Photo selection received',
    body: `${[b.reference, b.customer].join(' · ')} · ${b.selected} chosen${b.extra ? ` · ${b.extra}` : ''}`,
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_selection:${b.bookingId}:${b.at}`,
  });
}

/** A selection not sent 24 hours before its deadline, or not sent by it (once each per deadline) */
export function creativeSelectionDue(b: { bookingId: string; reference: string; customer: string; dueAt: string; passed: boolean }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: b.passed ? 'Photo selection deadline passed' : 'Photo selection due within a day',
    body: `${[b.reference, b.customer].join(' · ')} · due ${ukDay(b.dueAt)} ${ukTime(b.dueAt)}`,
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_selection_${b.passed ? 'lapsed' : 'due'}:${b.bookingId}:${b.dueAt}`,
  });
}

/** A customer asked to change a locked brief */
export function creativeBriefChangeRequested(b: { bookingId: string; reference: string; customer: string; at: string }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: 'Brief change requested',
    body: [b.reference, b.customer].join(' · '),
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_brief_change:${b.bookingId}:${b.at}`,
  });
}

/** Briefs not sent 3 days before they're due (once per booking) */
export function creativeBriefMissing(b: { bookingId: string; reference: string; customer: string; dueAt: string }): NotificationMessage {
  const due = new Date(b.dueAt).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return message({
    kind: 'creative_booking',
    title: 'Creative brief not sent yet',
    body: `${[b.reference, b.customer].join(' · ')} · due ${due}`,
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_brief_missing:${b.bookingId}`,
  });
}

/** A customer marked their garments sent (once per booking) */
export function creativeGarmentsSent(b: { bookingId: string; reference: string; customer: string; tracking: string }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: 'Garments on the way',
    body: `${[b.reference, b.customer].join(' · ')} · tracking ${b.tracking}`,
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_garments_sent:${b.bookingId}`,
  });
}

/** Garments not received by their deadline (once per booking) */
export function creativeGarmentsLate(b: { bookingId: string; reference: string; customer: string; sent: boolean }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: b.sent ? 'Garments sent but not received' : 'Garments not sent',
    body: `${[b.reference, b.customer].join(' · ')} · past the garment deadline`,
    link: `${TEAM_LINKS.creativeBookings}?id=${b.bookingId}`,
    dedupeKey: `creative_garments_late:${b.bookingId}`,
  });
}

/** A model can't do a Creative day that has bookings with them (once per substitution) */
export function creativeSubstitutionNeeded(d: { substitutionId: string; dayId: string; dayTitle: string; model: string; bookings: number; reason: 'cant_make_it' | 'removed' }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: d.reason === 'cant_make_it' ? 'A model can’t make a Creative day' : 'A model was taken off a Creative day',
    body: `${d.model} · ${d.dayTitle} · ${d.bookings} booking${d.bookings === 1 ? '' : 's'} need a replacement`,
    link: `${TEAM_LINKS.creativeDays}/${d.dayId}`,
    dedupeKey: `creative_substitution:${d.substitutionId}`,
  });
}

/** A customer answered a model replacement (once per answer) */
export function creativeSwapAnswered(d: { subBookingId: string; bookingId: string; reference: string; accepted: boolean; replacement: string }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: d.accepted ? 'Replacement model accepted' : 'Replacement model declined',
    body: `${d.reference} · ${d.replacement}${d.accepted ? '' : ' · move or refund the booking'}`,
    link: `${TEAM_LINKS.creativeBookings}?id=${d.bookingId}`,
    dedupeKey: `creative_swap_answer:${d.subBookingId}`,
  });
}

/** A customer accepted or declined a quotation (or its amendment) */
export function creativeQuoteAnswered(q: { quoteId: string; reference: string; version: number; accepted: boolean; customer: string; reason: string | null }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: q.accepted ? 'Quotation accepted' : 'Quotation declined',
    body: [q.reference, `version ${q.version}`, q.customer, q.accepted ? 'waiting for the reservation payment; confirm the day once checked' : q.reason ? 'reason given' : null]
      .filter(Boolean)
      .join(' · '),
    link: `${TEAM_LINKS.creativeQuotes}/${q.quoteId}`,
    dedupeKey: `creative_quote_answer:${q.quoteId}:${q.version}`,
  });
}

/** Accepting failed because a quoted model is no longer free */
export function creativeQuoteModelLost(q: { quoteId: string; reference: string; version: number }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: 'Quotation could not be accepted',
    body: `${q.reference} · a quoted model is no longer free · send an updated version`,
    link: `${TEAM_LINKS.creativeQuotes}/${q.quoteId}`,
    dedupeKey: `creative_quote_model_lost:${q.quoteId}:${q.version}`,
  });
}

/** An extra payment request was paid */
export function creativeExtraPaid(p: { requestId: string; bookingId: string; reference: string; reason: string; amountPence: number }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: 'Extra payment received',
    body: `${p.reference} · ${p.reason} · £${(p.amountPence / 100).toFixed(2)}`,
    link: `${TEAM_LINKS.creativeBookings}?id=${p.bookingId}`,
    dedupeKey: `creative_extra_paid:${p.requestId}`,
  });
}

/** A day was published and open availability requests fit it: the team can invite those customers */
export function creativeDayMatches(d: { id: string; title: string; startsAt: string; count: number }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: d.count === 1 ? 'A waiting customer fits a new day' : `${d.count} waiting customers fit a new day`,
    body: [d.title, when(d.startsAt), 'invite them from the day page'].join(' · '),
    link: `${TEAM_LINKS.creativeDays}/${d.id}#matching`,
    dedupeKey: `creative_day_matches:${d.id}`,
  });
}

const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;
const PARTNERSHIP_LINK = '/admin/creative/partnerships';

/** A partnership period is due within a week, or overdue (6c): each once */
export function creativePartnershipDue(p: { periodId: string; partnershipId: string; customer: string; number: number; amountPence: number; dueOn: string; overdue: boolean }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: p.overdue ? 'Partnership payment overdue' : 'Partnership payment due soon',
    body: [p.customer, `payment ${p.number}, ${pounds(p.amountPence)}`, `due ${ukDate(`${p.dueOn}T12:00:00Z`)}`, p.overdue ? 'send a reminder' : 'request the payment'].join(' · '),
    link: `${PARTNERSHIP_LINK}?id=${p.partnershipId}`,
    dedupeKey: `creative_partnership_${p.overdue ? 'overdue' : 'due'}:${p.periodId}`,
  });
}

/** A customer paid a partnership period (6c) */
export function creativePartnershipPaid(p: { periodId: string; partnershipId: string; customer: string; number: number; amountPence: number; credits: number; inactive: boolean }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: p.inactive ? 'Partnership payment for an ended agreement' : 'Partnership payment received',
    body: [p.customer, `payment ${p.number}, ${pounds(p.amountPence)}`, p.inactive ? 'check it and refund if needed' : `${p.credits} credit${p.credits === 1 ? '' : 's'} added`].join(' · '),
    link: `${PARTNERSHIP_LINK}?id=${p.partnershipId}`,
    dedupeKey: `creative_partnership_paid:${p.periodId}`,
  });
}

/** A customer accepted a partnership (6c) */
export function creativePartnershipAccepted(p: { partnershipId: string; customer: string; plan: string }): NotificationMessage {
  return message({
    kind: 'creative_booking',
    title: 'Partnership accepted',
    body: [p.customer, p.plan, 'request the first payment'].join(' · '),
    link: `${PARTNERSHIP_LINK}?id=${p.partnershipId}`,
    dedupeKey: `creative_partnership_accepted:${p.partnershipId}`,
  });
}
