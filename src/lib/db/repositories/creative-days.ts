/**
 * Creative production days (migration 051): the days themselves, their
 * customer slots, the models on them and the day's costing.
 *
 * Models are added, removed, moved and confirmed only through the database
 * functions (creative_roster_add, creative_roster_remove,
 * creative_day_reschedule, creative_day_set_status), which reserve them in
 * the central talent schedule. Nothing here writes schedule entries itself.
 */
import type { z } from 'zod';
import { sql } from '../client';
import { dayBriefSummary } from './creative-briefs';
import { dayGarmentSummary } from './creative-garments';
import { logAudit, type AuditActor } from './audit-log';
import { CreativeError, creativeRethrow, mapVersion, type PackageVersion } from './creative-catalogue';
import { getPlatformSettings } from './platform-settings';
import {
  type BookingLine,
  checkConfirmationRules,
  costProductionDay,
  type DayCostInputs,
  type DayCosting,
  type ModelTerms,
} from '../../creative/finance';
import type { PlannedSlot } from '../../creative/slots';
import type { CreativeDayBlock } from '../../bookings/types';
import type { dayDetailsSchema } from '../../creative/schemas';

export type DayDetailsInput = z.infer<typeof dayDetailsSchema>;
export type DayStatus = 'draft' | 'open' | 'confirmed' | 'closed' | 'postponed' | 'cancelled' | 'completed';

export interface ProductionDay {
  id: string;
  title: string;
  theme: string | null;
  publicDescription: string | null;
  internalNotes: string | null;
  locationId: string | null;
  locationName: string | null;
  startsAt: string;
  endsAt: string;
  format: 'half_day' | 'full_day';
  setupMinutes: number;
  changeoverMinutes: number;
  packDownMinutes: number;
  status: DayStatus;
  published: boolean;
  packageIds: string[];
  methods: string[];
  castingPolicy: 'fixed' | 'customer_choice' | 'admin_led';
  capacity: number | null;
  minBookings: number | null;
  minRevenuePence: number | null;
  minMarginBp: number | null;
  autoConfirm: boolean;
  bookingDeadline: string | null;
  /** When everyone can book; partners earlier (6c, migration 065) */
  publicBookingFrom: string | null;
  paymentDeadline: string | null;
  garmentDeadline: string | null;
  /** Null: 7 days before the day */
  briefDeadline: string | null;
  depositBp: number | null;
  photographerRateId: string | null;
  videographerRateId: string | null;
  studioPence: number | null;
  equipmentPence: number;
  managementPence: number;
  shippingPence: number;
  otherPence: number;
  marginOverrideReason: string | null;
  confirmedAt: string | null;
  sessionCount: number;
  modelCount: number;
}

export interface TimeSlot {
  id: string;
  startsAt: string;
  endsAt: string;
  kind: 'session' | 'break';
  status: 'open' | 'closed';
}

export interface RosterModel {
  id: string;
  talentId: string;
  name: string;
  imageSrc: string | null;
  entryStatus: string | null;
  hourlyPence: number;
  commissionBp: number;
  usagePolicy: 'commissioned' | 'uncommissioned' | 'negotiated';
  usagePence: number;
  directEngagement: boolean;
  paidMinutes: number | null;
}

export interface CostScenario {
  packageId: string;
  packageName: string;
  bookings: number;
  marginBp: number | null;
  contributionPence: number;
  status: DayCosting['status'];
}

export interface DayDetail {
  day: ProductionDay;
  slots: TimeSlot[];
  roster: RosterModel[];
  packages: PackageVersion[];
  costing: DayCosting;
  /** Each eligible fixed-price package booked into every session, 1..n bookings */
  scenarios: CostScenario[];
  breakEven: { packageName: string; bookings: number | null }[];
  confirmation: { met: boolean; missing: string[] };
  studioCostSource: 'day' | 'location' | 'missing';
  /** Customers' bookings on the day */
  bookingSummary: { reserved: number; held: number; postponed: number; needsResolution: number; paidPence: number };
  /** Creative briefs of the paid bookings */
  briefSummary: { approved: number; toReview: number; missing: number; changes: number };
  /** Garments of the paid remote bookings */
  garmentSummary: { remote: number; notSent: number; onTheWay: number; received: number; issues: number; returned: number };
}

const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

function mapDay(r: any): ProductionDay {
  return {
    id: r.id,
    title: r.title,
    theme: r.theme,
    publicDescription: r.public_description,
    internalNotes: r.internal_notes,
    locationId: r.location_id,
    locationName: r.location_name ?? null,
    startsAt: iso(r.starts_at)!,
    endsAt: iso(r.ends_at)!,
    format: r.format,
    setupMinutes: r.setup_minutes,
    changeoverMinutes: r.changeover_minutes,
    packDownMinutes: r.pack_down_minutes,
    status: r.status,
    published: r.published,
    packageIds: r.package_ids ?? [],
    methods: r.methods ?? [],
    castingPolicy: r.casting_policy,
    capacity: r.capacity,
    minBookings: r.min_bookings,
    minRevenuePence: r.min_revenue_pence,
    minMarginBp: r.min_margin_bp,
    autoConfirm: r.auto_confirm,
    bookingDeadline: iso(r.booking_deadline),
    publicBookingFrom: iso(r.public_booking_from ?? null),
    paymentDeadline: iso(r.payment_deadline),
    garmentDeadline: iso(r.garment_deadline),
    briefDeadline: iso(r.brief_deadline),
    depositBp: r.deposit_bp,
    photographerRateId: r.photographer_rate_id,
    videographerRateId: r.videographer_rate_id,
    studioPence: r.studio_pence,
    equipmentPence: r.equipment_pence,
    managementPence: r.management_pence,
    shippingPence: r.shipping_pence,
    otherPence: r.other_pence,
    marginOverrideReason: r.margin_override_reason,
    confirmedAt: iso(r.confirmed_at),
    sessionCount: Number(r.session_count ?? 0),
    modelCount: Number(r.model_count ?? 0),
  };
}

export async function listDays(range: { from: string; to: string }): Promise<ProductionDay[]> {
  const rows = await sql`
    SELECT d.*, l.name AS location_name,
      (SELECT count(*) FROM creative_time_slots s WHERE s.day_id = d.id AND s.kind = 'session') AS session_count,
      (SELECT count(*) FROM creative_production_roster r WHERE r.day_id = d.id AND r.status = 'active') AS model_count
    FROM creative_production_days d
    LEFT JOIN creative_locations l ON l.id = d.location_id
    WHERE d.ends_at > ${range.from} AND d.starts_at < ${range.to}
    ORDER BY d.starts_at
  `;
  return rows.map(mapDay);
}

async function getDayRow(id: string): Promise<ProductionDay | null> {
  const rows = await sql`
    SELECT d.*, l.name AS location_name,
      (SELECT count(*) FROM creative_time_slots s WHERE s.day_id = d.id AND s.kind = 'session') AS session_count,
      (SELECT count(*) FROM creative_production_roster r WHERE r.day_id = d.id AND r.status = 'active') AS model_count
    FROM creative_production_days d
    LEFT JOIN creative_locations l ON l.id = d.location_id
    WHERE d.id = ${id}
  `;
  return rows[0] ? mapDay(rows[0]) : null;
}

function detailValues(d: DayDetailsInput) {
  return {
    title: d.title,
    theme: d.theme ?? null,
    publicDescription: d.public_description ?? null,
    internalNotes: d.internal_notes ?? null,
    locationId: d.location_id ?? null,
    capacity: d.capacity ?? null,
    minBookings: d.min_bookings ?? null,
    minRevenue: d.min_revenue_pence ?? null,
    minMargin: d.min_margin_bp ?? null,
    deposit: d.deposit_bp ?? null,
    photographer: d.photographer_rate_id ?? null,
    videographer: d.videographer_rate_id ?? null,
    studio: d.studio_pence ?? null,
    override: d.margin_override_reason ?? null,
  };
}

export async function createDay(d: DayDetailsInput, when: { start: Date; end: Date }, actor: AuditActor): Promise<string> {
  const v = detailValues(d);
  try {
    const rows = await sql`
      INSERT INTO creative_production_days (
        title, theme, public_description, internal_notes, location_id, starts_at, ends_at, format, setup_minutes,
        changeover_minutes, pack_down_minutes, package_ids, methods, casting_policy, capacity, min_bookings, min_revenue_pence,
        min_margin_bp, auto_confirm, booking_deadline, payment_deadline, garment_deadline, brief_deadline, deposit_bp, photographer_rate_id,
        videographer_rate_id, studio_pence, equipment_pence, management_pence, shipping_pence, other_pence,
        margin_override_reason, created_by
      ) VALUES (
        ${v.title}, ${v.theme}, ${v.publicDescription}, ${v.internalNotes}, ${v.locationId}, ${when.start.toISOString()},
        ${when.end.toISOString()}, ${d.format}, ${d.setup_minutes}, ${d.changeover_minutes}, ${d.pack_down_minutes},
        ${d.package_ids}::uuid[], ${d.methods}::text[], ${d.casting_policy}, ${v.capacity}, ${v.minBookings}, ${v.minRevenue},
        ${v.minMargin}, ${d.auto_confirm}, ${d.booking_deadline ?? null}, ${d.payment_deadline ?? null}, ${d.garment_deadline ?? null},
        ${d.brief_deadline ?? null}, ${v.deposit}, ${v.photographer}, ${v.videographer}, ${v.studio}, ${d.equipment_pence}, ${d.management_pence},
        ${d.shipping_pence}, ${d.other_pence}, ${v.override}, ${actor.userId ?? null}
      ) RETURNING id
    `;
    const id = rows[0].id as string;
    if (d.public_booking_from) await sql`UPDATE creative_production_days SET public_booking_from = ${d.public_booking_from} WHERE id = ${id}`;
    await logAudit(actor, 'creative_day_created', 'creative_day', id, { after: { ...d, starts_at: when.start, ends_at: when.end } });
    return id;
  } catch (error) {
    creativeRethrow(error);
  }
}

/** Save a day's details; with `when`, also move it (and its slots and models) */
export async function updateDay(id: string, d: DayDetailsInput, when: { start: Date; end: Date } | null, actor: AuditActor): Promise<void> {
  const before = await getDayRow(id);
  if (!before) throw new CreativeError('NOT_FOUND');
  if (before.status === 'cancelled' || before.status === 'completed') throw new CreativeError('DAY_CLOSED');
  const v = detailValues(d);
  const update = sql`
    UPDATE creative_production_days SET
      title = ${v.title}, theme = ${v.theme}, public_description = ${v.publicDescription}, internal_notes = ${v.internalNotes},
      location_id = ${v.locationId}, format = ${d.format}, setup_minutes = ${d.setup_minutes},
      changeover_minutes = ${d.changeover_minutes}, pack_down_minutes = ${d.pack_down_minutes}, package_ids = ${d.package_ids}::uuid[],
      methods = ${d.methods}::text[], casting_policy = ${d.casting_policy}, capacity = ${v.capacity}, min_bookings = ${v.minBookings},
      min_revenue_pence = ${v.minRevenue}, min_margin_bp = ${v.minMargin}, auto_confirm = ${d.auto_confirm},
      booking_deadline = ${d.booking_deadline ?? null}, payment_deadline = ${d.payment_deadline ?? null},
      garment_deadline = ${d.garment_deadline ?? null}, brief_deadline = ${d.brief_deadline ?? null}, deposit_bp = ${v.deposit}, photographer_rate_id = ${v.photographer},
      videographer_rate_id = ${v.videographer}, studio_pence = ${v.studio}, equipment_pence = ${d.equipment_pence},
      management_pence = ${d.management_pence}, shipping_pence = ${d.shipping_pence}, other_pence = ${d.other_pence},
      margin_override_reason = ${v.override}, updated_at = now()
    WHERE id = ${id}
  `;
  const moved = when && (when.start.toISOString() !== before.startsAt || when.end.toISOString() !== before.endsAt);
  if (moved) {
    // Customers are never moved without agreeing: postpone and offer them sessions instead
    const live = await sql`
      SELECT 1 FROM creative_bookings WHERE day_id = ${id} AND reservation_status IN ('held', 'reserved', 'needs_resolution') LIMIT 1
    `.catch(() => []);
    if (live.length) throw new CreativeError('SLOT_BOOKED', 'Customers have booked sessions on this day, so it can’t be moved. Postpone it and offer them other sessions instead.');
  }
  try {
    await sql.transaction(
      moved
        ? [
            sql`SELECT set_config('versatalent.actor_id', ${actor.userId ?? ''}, true)`,
            sql`SELECT creative_day_reschedule(${id}, ${when!.start.toISOString()}, ${when!.end.toISOString()})`,
            update,
          ]
        : [update]
    );
  } catch (error) {
    creativeRethrow(error);
  }
  // Only touched when the form sends it, so days work the same without partnerships
  if (d.public_booking_from !== undefined) await sql`UPDATE creative_production_days SET public_booking_from = ${d.public_booking_from} WHERE id = ${id}`;
  await logAudit(actor, moved ? 'creative_day_moved' : 'creative_day_updated', 'creative_day', id, {
    before,
    after: { ...d, ...(moved ? { starts_at: when!.start, ends_at: when!.end } : {}) },
  });
}

/** Replace a day's slots with a new plan. Refused (SLOT_BOOKED) once a customer holds or has reserved a session. */
export async function replaceSlots(id: string, slots: PlannedSlot[], actor: AuditActor): Promise<void> {
  const day = await getDayRow(id);
  if (!day) throw new CreativeError('NOT_FOUND');
  if (day.status === 'cancelled' || day.status === 'completed') throw new CreativeError('DAY_CLOSED');
  try {
    await sql.transaction([
      sql`DELETE FROM creative_time_slots WHERE day_id = ${id}`,
      ...slots.map(
        (s) => sql`INSERT INTO creative_time_slots (day_id, starts_at, ends_at, kind) VALUES (${id}, ${s.startsAt.toISOString()}, ${s.endsAt.toISOString()}, ${s.kind})`
      ),
    ]);
  } catch (error) {
    creativeRethrow(error);
  }
  await logAudit(actor, 'creative_day_slots_planned', 'creative_day', id, {
    after: slots.map((s) => ({ kind: s.kind, starts_at: s.startsAt, ends_at: s.endsAt })),
  });
}

export async function setSlotStatus(dayId: string, slotId: string, status: 'open' | 'closed', actor: AuditActor): Promise<void> {
  const rows = await sql`UPDATE creative_time_slots SET status = ${status} WHERE id = ${slotId} AND day_id = ${dayId} RETURNING id`;
  if (rows.length === 0) throw new CreativeError('NOT_FOUND');
  await logAudit(actor, `creative_slot_${status}`, 'creative_day', dayId, { after: { slot: slotId } });
}

export async function addToRoster(dayId: string, talentId: string, actor: AuditActor): Promise<string> {
  const talent = await sql`SELECT industry FROM talents WHERE id = ${talentId}`;
  if (talent.length > 0 && talent[0].industry !== 'modeling') throw new CreativeError('NOT_A_MODEL');
  try {
    const results = await sql.transaction([
      sql`SELECT set_config('versatalent.actor_id', ${actor.userId ?? ''}, true)`,
      sql`SELECT creative_roster_add(${dayId}, ${talentId}, ${actor.userId ?? null}) AS id`,
    ]);
    const rosterId = (results[1] as any[])[0].id as string;
    await logAudit(actor, 'creative_roster_added', 'creative_day', dayId, { after: { talent_id: talentId, roster_id: rosterId } });
    return rosterId;
  } catch (error) {
    creativeRethrow(error);
  }
}

export async function removeFromRoster(dayId: string, rosterId: string, actor: AuditActor): Promise<void> {
  const rows = await sql`SELECT talent_id FROM creative_production_roster WHERE id = ${rosterId} AND day_id = ${dayId}`;
  if (rows.length === 0) throw new CreativeError('NOT_FOUND');
  try {
    await sql.transaction([
      sql`SELECT set_config('versatalent.actor_id', ${actor.userId ?? ''}, true)`,
      sql`SELECT creative_roster_remove(${rosterId})`,
    ]);
  } catch (error) {
    creativeRethrow(error);
  }
  await logAudit(actor, 'creative_roster_removed', 'creative_day', dayId, { after: { talent_id: rows[0].talent_id, roster_id: rosterId } });
}

export async function setRosterPaidMinutes(dayId: string, rosterId: string, minutes: number | null, actor: AuditActor): Promise<void> {
  const rows = await sql`
    UPDATE creative_production_roster SET paid_minutes = ${minutes}, updated_at = now()
    WHERE id = ${rosterId} AND day_id = ${dayId} AND status = 'active' RETURNING id
  `;
  if (rows.length === 0) throw new CreativeError('NOT_FOUND');
  await logAudit(actor, 'creative_roster_hours_changed', 'creative_day', dayId, { after: { roster_id: rosterId, paid_minutes: minutes } });
}

/** Eligible models, with whether each is already busy for the day's times (any blocking entry or rule) */
export async function rosterCandidates(dayId: string): Promise<{ talentId: string; name: string; busy: boolean; onDay: boolean }[]> {
  const rows = await sql`
    SELECT t.id, t.name,
      EXISTS (SELECT 1 FROM creative_production_roster r WHERE r.day_id = d.id AND r.talent_id = t.id AND r.status = 'active') AS on_day,
      (
        EXISTS (
          SELECT 1 FROM talent_schedule_entries e
          WHERE e.talent_id = t.id AND schedule_is_blocking(e.status, e.hold_expires_at)
            AND tstzrange(e.blocked_start, e.blocked_end) && tstzrange(d.starts_at, d.ends_at)
            AND e.source_type <> 'creative_production'
        )
        OR EXISTS (
          SELECT 1 FROM talent_schedule_entries e
          WHERE e.talent_id = t.id AND e.source_type = 'creative_production' AND schedule_is_blocking(e.status, e.hold_expires_at)
            AND tstzrange(e.blocked_start, e.blocked_end) && tstzrange(d.starts_at, d.ends_at)
            AND e.source_id NOT IN (SELECT r.id::text FROM creative_production_roster r WHERE r.day_id = d.id)
        )
        OR schedule_rules_block(t.id, d.starts_at, d.ends_at)
        OR COALESCE((SELECT s.suspended FROM talent_schedule_settings s WHERE s.talent_id = t.id), false)
      ) AS busy
    FROM creative_production_days d
    CROSS JOIN talents t
    JOIN talent_creative_profiles p ON p.talent_id = t.id AND p.eligible AND t.industry = 'modeling'
    WHERE d.id = ${dayId} AND t.is_active IS NOT FALSE
    ORDER BY t.name
  `;
  return rows.map((r: any) => ({ talentId: r.id, name: r.name, busy: r.busy, onDay: r.on_day }));
}

async function costInputsFor(day: ProductionDay, roster: RosterModel[]) {
  const [settings, rates, location] = await Promise.all([
    getPlatformSettings(),
    sql`SELECT * FROM creative_supplier_rates WHERE id = ANY(${[day.photographerRateId, day.videographerRateId].filter(Boolean)}::uuid[])`,
    day.locationId ? sql`SELECT * FROM creative_locations WHERE id = ${day.locationId}` : Promise.resolve([] as any[]),
  ]);
  const photo = rates.find((r: any) => r.id === day.photographerRateId);
  const video = rates.find((r: any) => r.id === day.videographerRateId);
  const loc = location[0];

  let studioPence: number | null = day.studioPence;
  let studioCostSource: DayDetail['studioCostSource'] = 'day';
  if (studioPence === null) {
    const fromLocation = loc ? (day.format === 'full_day' ? loc.full_day_pence : loc.half_day_pence ?? loc.full_day_pence) : null;
    studioPence = fromLocation;
    studioCostSource = fromLocation === null || fromLocation === undefined ? 'missing' : 'location';
  }

  const dayMinutes = Math.round((new Date(day.endsAt).getTime() - new Date(day.startsAt).getTime()) / 60000);
  const models: ModelTerms[] = roster.map((m) => ({
    hourlyPence: m.hourlyPence,
    paidMinutes: m.paidMinutes ?? dayMinutes,
    commissionBp: m.commissionBp,
    directEngagement: m.directEngagement,
    usagePolicy: m.usagePolicy,
    usagePerCustomerPence: m.usagePolicy === 'negotiated' ? 0 : m.usagePence,
    negotiatedUsagePence: m.usagePolicy === 'negotiated' ? m.usagePence : undefined,
  }));

  const base: Omit<DayCostInputs, 'bookings'> = {
    vatRegistered: settings['creative.vat_registered'].value === true,
    vatRateBp: Number(settings['creative.vat_rate_bp'].value),
    studioPence: studioPence ?? 0,
    equipmentPence: day.equipmentPence,
    photographer: photo ? { basePence: photo.base_pence, includedPhotos: photo.included_photos, extraPhotoPence: photo.extra_photo_pence ?? 0 } : null,
    videographer: video
      ? { basePence: video.base_pence, includedVideos: video.included_videos, extraVideoPence: video.extra_video_pence, landscapeEditPence: video.landscape_edit_pence }
      : null,
    models,
    productionManagementPence: day.managementPence,
    shippingPence: day.shippingPence,
    paymentFeeBp: Number(settings['creative.payment_fee_bp'].value),
    otherPence: day.otherPence,
    contingencyBp: Number(settings['creative.contingency_bp'].value),
    targetMarginBp: Number(settings['creative.target_margin_bp'].value),
    warningMarginBp: Number(settings['creative.warning_margin_bp'].value),
  };
  const unconfirmed: string[] = [];
  if (studioCostSource === 'missing') unconfirmed.push('Studio cost not set');
  else if (studioCostSource === 'location' && loc && !loc.costs_confirmed) unconfirmed.push('Studio cost is an estimate');
  if (photo && !photo.confirmed) unconfirmed.push('Photographer rate not confirmed');
  if (video && !video.confirmed) unconfirmed.push('Videographer rate not confirmed');
  return { base, studioCostSource, unconfirmed };
}

/** The day's reservations as costing lines: what each customer pays, their photos and videos, refunds */
async function dayBookingLines(dayId: string): Promise<BookingLine[]> {
  const rows = await sql`
    SELECT b.total_pence, b.refunded_pence, b.discount_pence, v.photos, v.videos,
           -- A partnership credit's value counts as income (migration 065; read safely before it)
           COALESCE((to_jsonb(b)->>'credit_value_pence')::int, 0) AS credit_value_pence,
           COALESCE((SELECT SUM(i.total_pence) FROM creative_booking_items i WHERE i.booking_id = b.id AND i.kind = 'addon'), 0)::int AS addon_pence
    FROM creative_bookings b JOIN creative_package_versions v ON v.id = b.package_version_id
    WHERE b.day_id = ${dayId} AND b.reservation_status = 'reserved'
  `.catch((error: any) => {
    // Before migration 053 there are no bookings
    if (/does not exist/.test(String(error?.message))) return [];
    throw error;
  });
  return rows.map((r: any) => ({
    chargedPence: r.total_pence + r.credit_value_pence,
    refundedPence: r.refunded_pence,
    discountPence: r.discount_pence,
    addonPence: r.addon_pence,
    includedPhotos: r.photos ?? 0,
    includedVideos: r.videos ?? 0,
  }));
}

export async function getDayDetail(id: string): Promise<DayDetail | null> {
  const day = await getDayRow(id);
  if (!day) return null;
  const [slotRows, rosterRows, packageRows] = await Promise.all([
    sql`SELECT * FROM creative_time_slots WHERE day_id = ${id} ORDER BY starts_at`,
    sql`
      SELECT r.*, t.name, t.image_src, e.status AS entry_status
      FROM creative_production_roster r
      JOIN talents t ON t.id = r.talent_id
      LEFT JOIN talent_schedule_entries e ON e.id = r.schedule_entry_id
      WHERE r.day_id = ${id} AND r.status = 'active'
      ORDER BY t.name
    `,
    sql`
      SELECT v.* FROM creative_packages p JOIN creative_package_versions v ON v.id = p.current_version_id
      WHERE p.id = ANY(${day.packageIds}::uuid[]) ORDER BY p.display_order
    `,
  ]);
  const slots: TimeSlot[] = slotRows.map((s: any) => ({ id: s.id, startsAt: iso(s.starts_at)!, endsAt: iso(s.ends_at)!, kind: s.kind, status: s.status }));
  const roster: RosterModel[] = rosterRows.map((r: any) => ({
    id: r.id,
    talentId: r.talent_id,
    name: r.name,
    imageSrc: r.image_src,
    entryStatus: r.entry_status,
    hourlyPence: r.hourly_pence,
    commissionBp: r.commission_bp,
    usagePolicy: r.usage_policy,
    usagePence: r.usage_pence,
    directEngagement: r.direct_engagement,
    paidMinutes: r.paid_minutes,
  }));
  const packages = packageRows.map(mapVersion);
  const { base, studioCostSource, unconfirmed } = await costInputsFor(day, roster);

  // Reservations (paid at least the deposit) count towards the day's numbers
  const bookings = await dayBookingLines(id);
  const costing = costProductionDay({ ...base, bookings });
  costing.unknownCosts.push(...unconfirmed);

  const sessions = slots.filter((s) => s.kind === 'session' && s.status === 'open').length;
  const maxBookings = Math.max(1, Math.min(day.capacity ?? sessions, sessions || 1, 12));
  const scenarios: CostScenario[] = [];
  const breakEven: DayDetail['breakEven'] = [];
  for (const p of packages.filter((p) => p.pricing === 'fixed')) {
    const price = p.pricePence;
    for (let n = 1; n <= maxBookings; n++) {
      const c = costProductionDay({
        ...base,
        bookings: Array.from({ length: n }, () => ({ chargedPence: price, includedPhotos: p.photos, includedVideos: p.videos })),
      });
      scenarios.push({ packageId: p.packageId, packageName: p.name, bookings: n, marginBp: c.marginBp, contributionPence: c.contributionPence, status: c.status });
    }
    const first = scenarios.find((s) => s.packageId === p.packageId && s.status === 'on_target');
    breakEven.push({ packageName: p.name, bookings: first ? first.bookings : null });
  }

  const confirmation = checkConfirmationRules(
    { minBookings: day.minBookings, minRevenuePence: day.minRevenuePence, minMarginBp: day.minMarginBp },
    { paidBookings: bookings.length, netRevenuePence: costing.netRevenuePence, marginBp: costing.marginBp, unknownCosts: costing.unknownCosts }
  );

  const summaryRows = await sql`
    SELECT
      count(*) FILTER (WHERE reservation_status = 'reserved')::int AS reserved,
      count(*) FILTER (WHERE reservation_status = 'held' AND hold_expires_at > now())::int AS held,
      count(*) FILTER (WHERE reservation_status = 'postponed')::int AS postponed,
      count(*) FILTER (WHERE reservation_status = 'needs_resolution')::int AS needs_resolution,
      COALESCE(SUM(paid_pence - refunded_pence) FILTER (WHERE reservation_status IN ('reserved', 'postponed', 'needs_resolution')), 0)::int AS paid
    FROM creative_bookings WHERE day_id = ${id}
  `.catch(() => [{ reserved: 0, held: 0, postponed: 0, needs_resolution: 0, paid: 0 }]);
  const r0 = summaryRows[0];
  const bookingSummary = { reserved: r0.reserved, held: r0.held, postponed: r0.postponed, needsResolution: r0.needs_resolution, paidPence: r0.paid };

  const [briefSummary, garmentSummary] = await Promise.all([dayBriefSummary(id), dayGarmentSummary(id)]);

  return { day, slots, roster, packages, costing, scenarios, breakEven, confirmation, studioCostSource, bookingSummary, briefSummary, garmentSummary };
}

/**
 * Change status or publication. Publishing needs sessions and an open day;
 * confirming below the warning margin needs a recorded reason.
 */
export async function changeDayStatus(
  id: string,
  change: { status?: DayStatus; published?: boolean; overrideReason?: string | null },
  actor: AuditActor
): Promise<void> {
  const detail = await getDayDetail(id);
  if (!detail) throw new CreativeError('NOT_FOUND');
  const { day } = detail;

  if (change.status === 'confirmed' && day.status !== 'confirmed') {
    if (detail.roster.length === 0) throw new CreativeError('NOT_READY', 'Add the models before confirming the day');
    // No paid bookings yet means a certain loss: that needs a reason too
    const atRisk = detail.costing.status === 'below_warning' || (detail.costing.status === 'no_revenue' && detail.costing.totalCostsPence > 0);
    if (atRisk && !(change.overrideReason || day.marginOverrideReason)) {
      throw new CreativeError('MARGIN_REASON_REQUIRED');
    }
  }
  const targetStatus = change.status ?? day.status;
  if (change.published) {
    if (targetStatus === 'draft') throw new CreativeError('NOT_READY', 'Open the day for reservations before publishing it');
    if (detail.slots.filter((s) => s.kind === 'session').length === 0) throw new CreativeError('NOT_READY', 'Plan the sessions before publishing');
    if (detail.day.packageIds.length === 0) throw new CreativeError('NOT_READY', 'Choose which packages can be booked on the day');
  }

  try {
    const statements = [sql`SELECT set_config('versatalent.actor_id', ${actor.userId ?? ''}, true)`];
    if (change.status && change.status !== day.status) {
      statements.push(sql`SELECT creative_day_set_status(${id}, ${change.status}, ${actor.userId ?? null})`);
    }
    if (change.overrideReason) {
      statements.push(sql`UPDATE creative_production_days SET margin_override_reason = ${change.overrideReason} WHERE id = ${id}`);
    }
    if (change.published !== undefined) {
      statements.push(sql`UPDATE creative_production_days SET published = ${change.published}, updated_at = now() WHERE id = ${id}`);
    }
    await sql.transaction(statements);
  } catch (error) {
    creativeRethrow(error);
  }
  await logAudit(actor, 'creative_day_status_changed', 'creative_day', id, {
    before: { status: day.status, published: day.published },
    after: change,
  });
}

/** Copy a day to another date: details and slot plan, no models (they're reserved separately) */
export async function duplicateDay(id: string, date: string, toInstant: (date: string, time: string) => Date, actor: AuditActor): Promise<string> {
  const detail = await getDayDetail(id);
  if (!detail) throw new CreativeError('NOT_FOUND');
  const { day, slots } = detail;
  const shift = (iso: string) => {
    const t = new Date(iso);
    const hhmm = t.toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
    return toInstant(date, hhmm);
  };
  const start = shift(day.startsAt);
  const end = shift(day.endsAt);
  const newId = await createDay(
    {
      title: day.title,
      theme: day.theme,
      public_description: day.publicDescription,
      internal_notes: day.internalNotes,
      location_id: day.locationId,
      format: day.format,
      setup_minutes: day.setupMinutes,
      changeover_minutes: day.changeoverMinutes,
      pack_down_minutes: day.packDownMinutes,
      package_ids: day.packageIds,
      methods: day.methods as DayDetailsInput['methods'],
      casting_policy: day.castingPolicy,
      capacity: day.capacity,
      min_bookings: day.minBookings,
      min_revenue_pence: day.minRevenuePence,
      min_margin_bp: day.minMarginBp,
      auto_confirm: day.autoConfirm,
      booking_deadline: null,
      payment_deadline: null,
      garment_deadline: null,
      brief_deadline: null,
      deposit_bp: day.depositBp,
      photographer_rate_id: day.photographerRateId,
      videographer_rate_id: day.videographerRateId,
      studio_pence: day.studioPence,
      equipment_pence: day.equipmentPence,
      management_pence: day.managementPence,
      shipping_pence: day.shippingPence,
      other_pence: day.otherPence,
      margin_override_reason: null,
    },
    { start, end },
    actor
  );
  if (slots.length > 0) {
    await replaceSlots(
      newId,
      slots.map((s) => ({ startsAt: shift(s.startsAt), endsAt: shift(s.endsAt), kind: s.kind })),
      actor
    );
  }
  return newId;
}

/** The latest day that isn't cancelled: its costs are the basis for new days built from suggestions */
export async function referenceDay(): Promise<ProductionDay | null> {
  const rows = await sql`
    SELECT d.*, l.name AS location_name, 0 AS session_count, 0 AS model_count
    FROM creative_production_days d
    LEFT JOIN creative_locations l ON l.id = d.location_id
    WHERE d.status <> 'cancelled'
    ORDER BY d.starts_at DESC
    LIMIT 1
  `;
  return rows[0] ? mapDay(rows[0]) : null;
}

/**
 * What a day not yet created would make, with the same costing as real days:
 * the reference day's studio, crew and other costs, these models on their
 * usual terms, and one booking at the package price per customer.
 */
export async function estimateDay(e: {
  reference: ProductionDay;
  start: Date;
  end: Date;
  format: 'half_day' | 'full_day';
  talentIds: string[];
  bookings: number;
  package: { pricePence: number; photos: number; videos: number } | null;
}): Promise<{ contributionPence: number; marginBp: number | null; status: DayCosting['status']; unknownCosts: string[] }> {
  const terms = await sql`
    SELECT t.id, t.name, t.image_src,
      COALESCE(p.hourly_pence, schedule_setting_int('creative.model_hourly_rate_pence', 3500)) AS hourly_pence,
      CASE WHEN p.direct_engagement THEN 0 ELSE COALESCE(p.commission_bp, schedule_setting_int('creative.agency_commission_bp', 3500)) END AS commission_bp,
      p.usage_policy, COALESCE(p.usage_pence, schedule_setting_int('creative.model_usage_payment_pence', 2500)) AS usage_pence,
      p.direct_engagement
    FROM talents t JOIN talent_creative_profiles p ON p.talent_id = t.id
    WHERE t.id = ANY(${e.talentIds}::uuid[])
  `;
  const roster: RosterModel[] = terms.map((r: any) => ({
    id: r.id,
    talentId: r.id,
    name: r.name,
    imageSrc: r.image_src,
    entryStatus: null,
    hourlyPence: r.hourly_pence,
    commissionBp: r.commission_bp,
    usagePolicy: r.usage_policy,
    usagePence: r.usage_pence,
    directEngagement: r.direct_engagement,
    paidMinutes: null,
  }));
  const day: ProductionDay = { ...e.reference, startsAt: e.start.toISOString(), endsAt: e.end.toISOString(), format: e.format };
  const { base, unconfirmed } = await costInputsFor(day, roster);
  const p = e.package;
  const costing = costProductionDay({
    ...base,
    bookings: p ? Array.from({ length: e.bookings }, () => ({ chargedPence: p.pricePence, includedPhotos: p.photos, includedVideos: p.videos })) : [],
  });
  const unknownCosts = [...costing.unknownCosts, ...unconfirmed];
  if (!p) unknownCosts.push('No fixed-price package to estimate revenue');
  return { contributionPence: costing.contributionPence, marginBp: costing.marginBp, status: costing.status, unknownCosts };
}


/**
 * Creative production days for the bookings calendar: scheduled days only
 * (not drafts, postponed or cancelled). Team members who see every talent
 * get every day; scoped ones (talent managers) only days with one of their
 * talents on the roster, and only those talents' names.
 */
export async function listCalendarDays(
  scope: { all: boolean; talentIds: string[] },
  range: { from: string; to: string; talentId?: string },
  canOpen: boolean
): Promise<CreativeDayBlock[]> {
  const talentId = range.talentId ?? null;
  const rows = await sql`
    SELECT d.id, d.title, d.starts_at, d.ends_at, d.status, l.name AS location,
      COALESCE((
        SELECT array_agg(t.name ORDER BY t.name)
        FROM creative_production_roster r JOIN talents t ON t.id = r.talent_id
        WHERE r.day_id = d.id AND r.status = 'active'
          AND (${scope.all} OR r.talent_id = ANY(${scope.talentIds}::uuid[]))
      ), '{}') AS models
    FROM creative_production_days d
    LEFT JOIN creative_locations l ON l.id = d.location_id
    WHERE d.status IN ('open', 'confirmed', 'closed', 'completed')
      AND d.starts_at < ${range.to} AND d.ends_at > ${range.from}
      AND (${scope.all} OR EXISTS (
        SELECT 1 FROM creative_production_roster r
        WHERE r.day_id = d.id AND r.status = 'active' AND r.talent_id = ANY(${scope.talentIds}::uuid[])
      ))
      AND (${talentId}::uuid IS NULL OR EXISTS (
        SELECT 1 FROM creative_production_roster r WHERE r.day_id = d.id AND r.status = 'active' AND r.talent_id = ${talentId}::uuid
      ))
    ORDER BY d.starts_at
    LIMIT 500
  `;
  return rows.map((r: any) => ({
    id: r.id,
    title: r.title,
    starts_at: iso(r.starts_at)!,
    ends_at: iso(r.ends_at)!,
    status: r.status,
    location: r.location ?? null,
    models: r.models ?? [],
    href: canOpen ? `/admin/creative/days/${r.id}` : null,
  }));
}
