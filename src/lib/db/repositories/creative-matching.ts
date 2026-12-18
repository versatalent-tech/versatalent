/**
 * VersaTalent Creative, step 6b: matching suggestions (Spec A §18), migration 064.
 *
 * Suggestions are worked out from the open availability requests each time
 * they're read (src/lib/creative/matching.ts) and never stored. Staff can
 * build a draft day from one, link requests to a day, and record that a
 * customer was invited. Linking or inviting reserves nothing, and no email
 * is sent from here: staff send the prefilled one themselves.
 */
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { CreativeError, creativeRethrow } from './creative-catalogue';
import { addToRoster, createDay, estimateDay, getDayDetail, referenceDay } from './creative-days';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativeDayMatches } from '../../notifications/team-messages';
import { londonLocalToInstant } from '../../time/london';
import { SITE_URL } from '../../site-url';
import {
  OPEN_REQUEST_STATUSES,
  addModels,
  buildSuggestions,
  contactable,
  fitOnDate,
  inviteMailto,
  pickModels,
  toMatchRequest,
  type MatchPackage,
  type MatchRequest,
  type Suggestion,
} from '../../creative/matching';

export interface PackageInfo extends MatchPackage {
  pricing: 'fixed' | 'from';
  pricePence: number;
  photos: number;
  videos: number;
  modelCount: number;
}

const londonToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const londonDate = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

async function loadRequests(statuses: readonly string[]): Promise<MatchRequest[]> {
  const rows = await sql`
    SELECT id, name, brand, email, status, marketing_consent, details
    FROM creative_enquiries
    WHERE kind = 'availability' AND status = ANY(${statuses as string[]}::text[])
    ORDER BY created_at
  `;
  return rows.map((r: any) => toMatchRequest({ id: r.id, name: r.name, brand: r.brand, email: r.email, status: r.status, marketingConsent: r.marketing_consent, details: r.details }));
}

export async function loadPackages(): Promise<PackageInfo[]> {
  const rows = await sql`
    SELECT p.id, p.slug, v.name, v.delivery_days, v.methods, v.pricing, v.price_pence, v.photos, v.videos, v.model_count
    FROM creative_packages p JOIN creative_package_versions v ON v.id = p.current_version_id
    WHERE p.status = 'published'
    ORDER BY p.display_order, v.name
  `;
  return rows.map((r: any) => ({
    packageId: r.id,
    slug: r.slug,
    name: r.name,
    deliveryDays: r.delivery_days,
    methods: r.methods ?? [],
    pricing: r.pricing,
    pricePence: r.price_pence,
    photos: r.photos,
    videos: r.videos,
    modelCount: r.model_count,
  }));
}

/** Eligible models free for the whole of each window (no blocking entry, rule or suspension) */
export async function freeModels(windows: { key: string; start: Date; end: Date }[]): Promise<Map<string, { talentId: string; name: string }[]>> {
  const out = new Map<string, { talentId: string; name: string }[]>();
  if (windows.length === 0) return out;
  const rows = await sql`
    WITH w AS (
      SELECT * FROM unnest(${windows.map((x) => x.key)}::text[], ${windows.map((x) => x.start.toISOString())}::timestamptz[], ${windows.map((x) => x.end.toISOString())}::timestamptz[]) AS w(key, s, e)
    )
    SELECT w.key, t.id, t.name
    FROM w CROSS JOIN talents t
    JOIN talent_creative_profiles p ON p.talent_id = t.id AND p.eligible AND t.industry = 'modeling'
    WHERE t.is_active IS NOT FALSE
      AND NOT COALESCE((SELECT st.suspended FROM talent_schedule_settings st WHERE st.talent_id = t.id), false)
      AND NOT EXISTS (
        SELECT 1 FROM talent_schedule_entries e
        WHERE e.talent_id = t.id AND schedule_is_blocking(e.status, e.hold_expires_at)
          AND tstzrange(e.blocked_start, e.blocked_end) && tstzrange(w.s, w.e)
      )
      AND NOT schedule_rules_block(t.id, w.s, w.e)
    ORDER BY t.name
  `;
  for (const r of rows as any[]) {
    const list = out.get(r.key) ?? [];
    list.push({ talentId: r.id, name: r.name });
    out.set(r.key, list);
  }
  return out;
}

export interface SuggestionView extends Suggestion {
  /** Admins only: what a day like this would make, from the reference day's costs */
  estimate?: { contributionPence: number; marginBp: number | null; status: string; unknownCosts: string[]; basis: string } | null;
  /** The models a draft day would start with: preferred ones first, as many as the package uses */
  draftTalentIds: string[];
}

const windowFor = (s: Pick<Suggestion, 'date' | 'times'>) => ({
  start: londonLocalToInstant(s.date, s.times.start, { gap: 'forward' }),
  end: londonLocalToInstant(s.date, s.times.end, { gap: 'forward' }),
});

/** Suggested dates from the open availability requests; money only with `finance` */
export async function getSuggestions(opts: { finance: boolean; minRequests?: number }): Promise<{ suggestions: SuggestionView[]; openRequests: number; reference: string | null }> {
  const today = londonToday();
  const [requests, packages] = await Promise.all([loadRequests(OPEN_REQUEST_STATUSES), loadPackages()]);
  const dayRows = await sql`
    SELECT id, title, status, starts_at FROM creative_production_days
    WHERE status <> 'cancelled' AND starts_at >= ${today}::date AND starts_at < (${today}::date + 200)
  `;
  const existingDays = dayRows.map((d: any) => ({ id: d.id, title: d.title, status: d.status, date: londonDate(new Date(d.starts_at).toISOString()) }));
  const built = buildSuggestions(requests, packages, { today, existingDays, minRequests: opts.minRequests ?? 1, limit: 20 });
  const free = await freeModels(built.map((s) => ({ key: s.date, ...windowFor(s) })));
  const byId = new Map(packages.map((p) => [p.packageId, p]));
  const list: SuggestionView[] = addModels(built, free).map((s) => ({
    ...s,
    draftTalentIds: pickModels(s, (s.package ? byId.get(s.package.packageId)?.modelCount : null) ?? 1),
  }));

  let referenceTitle: string | null = null;
  if (opts.finance) {
    const reference = await referenceDay();
    referenceTitle = reference?.title ?? null;
    await Promise.all(
      list.map(async (s) => {
        if (!reference) {
          s.estimate = null;
          return;
        }
        const pkg = s.package ? byId.get(s.package.packageId) ?? null : null;
        const { start, end } = windowFor(s);
        const e = await estimateDay({
          reference,
          start,
          end,
          format: s.times.format,
          talentIds: s.draftTalentIds,
          bookings: s.requests.length,
          package: pkg && pkg.pricing === 'fixed' ? pkg : null,
        });
        s.estimate = { ...e, basis: reference.title };
      })
    );
  }
  return { suggestions: list, openRequests: requests.length, reference: referenceTitle };
}

async function linkRows(dayId: string, enquiryIds: string[], actorId: string | null) {
  if (enquiryIds.length === 0) return;
  await sql.transaction([
    sql`
      INSERT INTO creative_enquiry_days (enquiry_id, day_id, linked_by)
      SELECT unnest(${enquiryIds}::uuid[]), ${dayId}, ${actorId}
      ON CONFLICT (enquiry_id, day_id) DO NOTHING
    `,
    sql`
      UPDATE creative_enquiries SET matched_day_id = ${dayId}, status = CASE WHEN status = 'new' THEN 'in_review' ELSE status END, updated_at = now()
      WHERE id = ANY(${enquiryIds}::uuid[]) AND kind = 'availability'
    `,
  ]);
}

/**
 * A draft production day from a suggestion: the reference day's studio,
 * crew and costs, the chosen models on its roster (held provisionally in the
 * schedule like any day's models) and the requests linked. It stays a draft
 * and unpublished, and no customer is reserved.
 */
export async function createDraftDay(
  input: { date: string; start: string; end: string; format: 'half_day' | 'full_day'; methods: ('in_person' | 'remote')[]; packageId: string | null; talentIds: string[]; enquiryIds: string[] },
  actor: AuditActor
): Promise<{ id: string; added: number; notAdded: string[] }> {
  const reference = await referenceDay();
  const requests = await sql`SELECT id FROM creative_enquiries WHERE id = ANY(${input.enquiryIds}::uuid[]) AND kind = 'availability' AND status <> 'spam'`;
  if (requests.length !== input.enquiryIds.length) throw new CreativeError('NOT_FOUND', 'A request was not found');
  const start = londonLocalToInstant(input.date, input.start, { gap: 'forward' });
  const end = londonLocalToInstant(input.date, input.end, { gap: 'forward' });
  if (end <= start) throw new CreativeError('TIMES_INVALID');
  const packageIds = input.packageId ? [input.packageId] : reference?.packageIds ?? [];
  const id = await createDay(
    {
      title: `Production day ${input.date}`,
      theme: null,
      public_description: null,
      internal_notes: `Built from ${input.enquiryIds.length} availability request${input.enquiryIds.length === 1 ? '' : 's'}.${reference ? ` Costs copied from "${reference.title}".` : ''}`,
      location_id: reference?.locationId ?? null,
      format: input.format,
      setup_minutes: reference?.setupMinutes ?? 60,
      changeover_minutes: reference?.changeoverMinutes ?? 15,
      pack_down_minutes: reference?.packDownMinutes ?? 60,
      package_ids: packageIds,
      methods: input.methods.length ? input.methods : ['in_person'],
      casting_policy: reference?.castingPolicy ?? 'customer_choice',
      capacity: null,
      min_bookings: reference?.minBookings ?? null,
      min_revenue_pence: reference?.minRevenuePence ?? null,
      min_margin_bp: reference?.minMarginBp ?? null,
      auto_confirm: false,
      booking_deadline: null,
      payment_deadline: null,
      garment_deadline: null,
      brief_deadline: null,
      deposit_bp: reference?.depositBp ?? null,
      photographer_rate_id: reference?.photographerRateId ?? null,
      videographer_rate_id: reference?.videographerRateId ?? null,
      studio_pence: reference?.studioPence ?? null,
      equipment_pence: reference?.equipmentPence ?? 0,
      management_pence: reference?.managementPence ?? 0,
      shipping_pence: reference?.shippingPence ?? 0,
      other_pence: reference?.otherPence ?? 0,
      margin_override_reason: null,
    },
    { start, end },
    actor
  );
  // Models one by one: someone may have become busy since the page was read
  let added = 0;
  const notAdded: string[] = [];
  for (const talentId of input.talentIds) {
    try {
      await addToRoster(id, talentId, actor);
      added++;
    } catch (error) {
      if (error instanceof CreativeError) notAdded.push(talentId);
      else throw error;
    }
  }
  await linkRows(id, input.enquiryIds, actor.userId ?? null);
  await logAudit(actor, 'creative_day_from_suggestion', 'creative_day', id, { after: { ...input, added, notAdded } });
  return { id, added, notAdded };
}

export interface DayMatch {
  enquiryId: string;
  name: string;
  brand: string | null;
  email: string;
  status: string;
  linked: boolean;
  invitedAt: string | null;
  fits: boolean;
  reasons: string[];
  reason: string | null;
  /** May they be contacted about this day */
  contactable: boolean;
  /** Prefilled email, once the day is published and they may be contacted */
  mailto: string | null;
}

/** Requests linked to a day, and other open ones that fit it */
export async function dayMatches(dayId: string): Promise<{ published: boolean; open: boolean; bookingUrl: string; matches: DayMatch[] }> {
  const detail = await getDayDetail(dayId);
  if (!detail) throw new CreativeError('NOT_FOUND');
  const { day, packages: versions } = detail;
  const date = londonDate(day.startsAt);
  const packages = await loadPackages();
  const daySlugs = packages.filter((p) => day.packageIds.includes(p.packageId)).map((p) => p.slug);
  const bySlug = new Map(packages.map((p) => [p.slug, p]));

  const linkedRows = await sql`
    SELECT e.id, e.name, e.brand, e.email, e.status, e.marketing_consent, e.details, l.invited_at
    FROM creative_enquiry_days l JOIN creative_enquiries e ON e.id = l.enquiry_id
    WHERE l.day_id = ${dayId}
    ORDER BY e.created_at
  `;
  const linkedIds = new Set(linkedRows.map((r: any) => r.id));
  const others = (await loadRequests([...OPEN_REQUEST_STATUSES, 'closed'])).filter((r) => !linkedIds.has(r.id));

  const bookable = day.published && ['open', 'confirmed'].includes(day.status);
  const bookingUrl = `${SITE_URL}/creative/book?day=${day.id}`;
  const fitFor = (r: MatchRequest) => fitOnDate(r, date, { pkg: r.packageSlug ? bySlug.get(r.packageSlug) ?? null : null, day: { date, methods: day.methods, packageSlugs: daySlugs } });
  const view = (r: MatchRequest, linked: boolean, invitedAt: string | null): DayMatch => {
    const fit = fitFor(r);
    const ok = contactable(r);
    const pkgName = r.packageSlug && daySlugs.includes(r.packageSlug) ? bySlug.get(r.packageSlug)?.name ?? null : versions.length === 1 ? versions[0].name : null;
    return {
      enquiryId: r.id,
      name: r.name,
      brand: r.brand,
      email: r.email,
      status: r.status,
      linked,
      invitedAt,
      fits: fit.fits,
      reasons: fit.reasons,
      reason: fit.reason,
      contactable: ok,
      mailto: bookable && ok ? inviteMailto({ email: r.email, name: r.name, dayTitle: day.title, date, bookingUrl, packageName: pkgName }) : null,
    };
  };

  const matches: DayMatch[] = linkedRows.map((r: any) =>
    view(
      toMatchRequest({ id: r.id, name: r.name, brand: r.brand, email: r.email, status: r.status, marketingConsent: r.marketing_consent, details: r.details }),
      true,
      r.invited_at ? new Date(r.invited_at).toISOString() : null
    )
  );
  // Others are listed only when they fit and may be contacted
  for (const r of others) {
    const m = view(r, false, null);
    if (m.fits && m.contactable) matches.push(m);
  }
  return { published: day.published, open: bookable, bookingUrl, matches };
}

export async function linkRequests(dayId: string, enquiryIds: string[], actor: AuditActor): Promise<void> {
  const day = await sql`SELECT status FROM creative_production_days WHERE id = ${dayId}`;
  if (day.length === 0) throw new CreativeError('NOT_FOUND');
  if (['cancelled', 'completed'].includes(day[0].status)) throw new CreativeError('DAY_CLOSED');
  const found = await sql`SELECT id FROM creative_enquiries WHERE id = ANY(${enquiryIds}::uuid[]) AND kind = 'availability' AND status <> 'spam'`;
  if (found.length !== enquiryIds.length) throw new CreativeError('NOT_FOUND', 'A request was not found');
  try {
    await linkRows(dayId, enquiryIds, actor.userId ?? null);
  } catch (error) {
    creativeRethrow(error);
  }
  await logAudit(actor, 'creative_enquiries_linked', 'creative_day', dayId, { after: { enquiryIds } });
}

export async function unlinkRequest(dayId: string, enquiryId: string, actor: AuditActor): Promise<void> {
  const rows = await sql`DELETE FROM creative_enquiry_days WHERE day_id = ${dayId} AND enquiry_id = ${enquiryId} RETURNING invited_at`;
  if (rows.length === 0) throw new CreativeError('NOT_FOUND');
  await sql`UPDATE creative_enquiries SET matched_day_id = NULL, updated_at = now() WHERE id = ${enquiryId} AND matched_day_id = ${dayId}`;
  await logAudit(actor, 'creative_enquiry_unlinked', 'creative_day', dayId, { before: { enquiryId, invitedAt: rows[0].invited_at } });
}

/** Staff sent the invitation themselves: record it. The day must be bookable and the customer contactable. */
export async function markInvited(dayId: string, enquiryId: string, actor: AuditActor): Promise<void> {
  const { open, matches } = await dayMatches(dayId);
  const m = matches.find((x) => x.enquiryId === enquiryId);
  if (!m) throw new CreativeError('NOT_FOUND');
  if (!open) throw new CreativeError('NOT_INVITABLE', 'Publish the day and open it for reservations before inviting customers');
  if (!m.contactable) throw new CreativeError('NOT_INVITABLE', 'This customer hasn’t agreed to be contacted about production dates');
  await sql.transaction([
    sql`
      INSERT INTO creative_enquiry_days (enquiry_id, day_id, linked_by, invited_by, invited_at)
      VALUES (${enquiryId}, ${dayId}, ${actor.userId ?? null}, ${actor.userId ?? null}, now())
      ON CONFLICT (enquiry_id, day_id) DO UPDATE SET invited_by = EXCLUDED.invited_by, invited_at = now()
    `,
    sql`UPDATE creative_enquiries SET status = 'invited', matched_day_id = ${dayId}, handled_by = ${actor.userId ?? null}, updated_at = now() WHERE id = ${enquiryId}`,
  ]);
  await logAudit(actor, 'creative_enquiry_invited', 'creative_enquiry', enquiryId, { after: { dayId } });
}

/** After a day is published: tell the team when waiting customers fit it (once per day) */
export async function alertMatchesOnPublish(dayId: string): Promise<number> {
  try {
    const { open, matches } = await dayMatches(dayId);
    const waiting = matches.filter((m) => m.fits && m.contactable && !m.invitedAt);
    if (!open || waiting.length === 0) return 0;
    const day = await sql`SELECT title, starts_at FROM creative_production_days WHERE id = ${dayId}`;
    await notifyCreativeAdmins(creativeDayMatches({ id: dayId, title: day[0].title, startsAt: new Date(day[0].starts_at).toISOString(), count: waiting.length }));
    return waiting.length;
  } catch (error) {
    console.error('Matching alert failed:', error);
    return 0;
  }
}

