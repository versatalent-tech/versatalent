/**
 * VersaTalent Creative, step 4b (migration 056): garment tracking for remote
 * productions.
 *
 * Customers register the items they send and mark the parcel sent, accepting
 * the garment terms (a copy is kept). They can change the list until staff
 * mark it received. Staff record what arrived and its condition, the items
 * used, the return and its arrival, and handle damage, loss or missing items
 * through a documented issue. Photos live in the private document store.
 */
import { randomUUID } from 'node:crypto';
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { BookingError } from './creative-bookings';
import { deleteDocumentFiles, readDocumentFile, saveDocumentFile } from '../../services/document-storage';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativeGarmentsLate, creativeGarmentsSent } from '../../notifications/team-messages';
import { MAX_BRIEF_FILE_BYTES } from '../../creative/brief';
import { checkCompletion } from './creative-licences';
import {
  MAX_GARMENTS,
  MAX_GARMENT_PHOTOS,
  declaredTotal,
  garmentStatus,
  issueProblem,
  sniffGarmentPhoto,
  uncoveredPence,
  type GarmentStatus,
} from '../../creative/garments';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actorId = (actor: AuditActor) => (actor.userId && UUID.test(actor.userId) ? actor.userId : null);
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const day = (v: unknown) => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);

export interface GarmentSettings {
  address: string;
  instructions: string;
  deadlineDays: number;
  returnChargePence: number;
  liabilityCapPence: number;
  terms: string;
}

export interface GarmentPhoto {
  id: string;
  garmentId: string | null;
  issueId: string | null;
  kind: 'product' | 'condition' | 'issue';
  filename: string;
  byCustomer: boolean;
}

export interface Garment {
  id: string;
  name: string;
  sku: string | null;
  size: string | null;
  colour: string | null;
  quantity: number;
  declaredValuePence: number;
  handlingNotes: string | null;
  receivedQuantity: number | null;
  condition: 'good' | 'marks' | 'damaged' | null;
  conditionNotes: string | null;
  /** Staff only */
  storageLocation: string | null;
  usedInProduction: boolean;
}

export interface GarmentIssue {
  id: string;
  garmentId: string | null;
  garmentName: string | null;
  kind: string;
  description: string;
  foundAt: string;
  declaredValuePence: number | null;
  outcome: string;
  agreedPence: number | null;
  overValueReason: string | null;
  status: 'open' | 'agreed' | 'closed';
  /** Staff only */
  notes: string | null;
  createdBy: string | null;
  closedAt: string | null;
}

export interface GarmentShipment {
  inboundCourier: string | null;
  inboundTracking: string | null;
  sentAt: string | null;
  termsAcceptedAt: string | null;
  expectedOn: string | null;
  receivedAt: string | null;
  receivedBy: string | null;
  returnPackaging: string | null;
  returnCourier: string | null;
  returnTracking: string | null;
  returnedAt: string | null;
  returnConfirmedAt: string | null;
}

export interface GarmentView {
  bookingId: string;
  reference: string;
  /** Garment tracking applies (remote bookings) */
  applies: boolean;
  status: GarmentStatus;
  dueAt: string | null;
  /** The customer can change the list now */
  editable: boolean;
  settings: GarmentSettings;
  items: Garment[];
  shipment: GarmentShipment | null;
  issues: GarmentIssue[];
  photos: GarmentPhoto[];
  declaredTotalPence: number;
  uncoveredPence: number;
}

const DEFAULT_SETTINGS: GarmentSettings = {
  address: 'To be confirmed',
  instructions: '',
  deadlineDays: 5,
  returnChargePence: 0,
  liabilityCapPence: 35_000,
  terms: '',
};

export async function getGarmentSettings(): Promise<GarmentSettings> {
  const rows = await sql`SELECT value FROM creative_site_content WHERE key = 'garment_terms'`;
  const v = (rows[0]?.value ?? {}) as Record<string, unknown>;
  const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
  const str = (x: unknown, d: string) => (typeof x === 'string' ? x : d);
  return {
    address: str(v.address, DEFAULT_SETTINGS.address),
    instructions: str(v.instructions, ''),
    deadlineDays: num(v.deadline_days, 5),
    returnChargePence: num(v.return_charge_pence, 0),
    liabilityCapPence: num(v.liability_cap_pence, DEFAULT_SETTINGS.liabilityCapPence),
    terms: str(v.terms, ''),
  };
}

interface BookingRow {
  id: string;
  reference: string;
  method: string;
  reservation_status: string;
  customer_id: string;
  name: string;
  brand: string | null;
  due_at: string | null;
}

async function bookingFor(where: { customerId: string; reference: string } | { bookingId: string }): Promise<BookingRow> {
  const rows =
    'bookingId' in where
      ? await sql`
          SELECT b.id, b.reference, b.method, b.reservation_status, b.customer_id, c.name, c.brand, creative_garments_due(b.id) AS due_at
          FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id WHERE b.id = ${where.bookingId}
        `
      : await sql`
          SELECT b.id, b.reference, b.method, b.reservation_status, b.customer_id, c.name, c.brand, creative_garments_due(b.id) AS due_at
          FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id
          WHERE b.reference = ${where.reference} AND b.customer_id = ${where.customerId}
        `;
  if (!rows[0]) throw new BookingError('NOT_FOUND');
  return rows[0] as BookingRow;
}
const customerName = (b: BookingRow) => [b.name, b.brand].filter(Boolean).join(', ');
const live = (b: BookingRow) => b.reservation_status === 'reserved' || b.reservation_status === 'postponed';

async function view(b: BookingRow, staff: boolean): Promise<GarmentView> {
  const [settings, itemRows, shipRows, issueRows, photoRows] = await Promise.all([
    getGarmentSettings(),
    sql`SELECT * FROM creative_garments WHERE booking_id = ${b.id} ORDER BY position, created_at`,
    sql`SELECT * FROM creative_garment_shipments WHERE booking_id = ${b.id}`,
    sql`
      SELECT i.*, g.name AS garment_name FROM creative_garment_issues i LEFT JOIN creative_garments g ON g.id = i.garment_id
      WHERE i.booking_id = ${b.id} ORDER BY i.created_at
    `,
    sql`SELECT id, garment_id, issue_id, kind, filename, uploaded_by_customer FROM creative_garment_photos WHERE booking_id = ${b.id} ORDER BY created_at`,
  ]);
  const items: Garment[] = itemRows.map((g) => ({
    id: g.id,
    name: g.name,
    sku: g.sku,
    size: g.size,
    colour: g.colour,
    quantity: g.quantity,
    declaredValuePence: g.declared_value_pence,
    handlingNotes: g.handling_notes,
    receivedQuantity: g.received_quantity,
    condition: g.condition,
    conditionNotes: g.condition_notes,
    storageLocation: staff ? g.storage_location : null,
    usedInProduction: g.used_in_production,
  }));
  const s = shipRows[0];
  const shipment: GarmentShipment | null = s
    ? {
        inboundCourier: s.inbound_courier,
        inboundTracking: s.inbound_tracking,
        sentAt: iso(s.sent_at),
        termsAcceptedAt: iso(s.terms_accepted_at),
        expectedOn: day(s.expected_on),
        receivedAt: iso(s.received_at),
        receivedBy: staff ? s.received_by_name : null,
        returnPackaging: s.return_packaging,
        returnCourier: s.return_courier,
        returnTracking: s.return_tracking,
        returnedAt: iso(s.returned_at),
        returnConfirmedAt: iso(s.return_confirmed_at),
      }
    : null;
  const issues: GarmentIssue[] = issueRows.map((i) => ({
    id: i.id,
    garmentId: i.garment_id,
    garmentName: i.garment_name,
    kind: i.kind,
    description: i.description,
    foundAt: iso(i.found_at)!,
    declaredValuePence: i.declared_value_pence,
    outcome: i.outcome,
    agreedPence: i.agreed_pence,
    overValueReason: staff ? i.over_value_reason : null,
    status: i.status,
    notes: staff ? i.notes : null,
    createdBy: staff ? i.created_by_name : null,
    closedAt: iso(i.closed_at),
  }));
  const withIssue = new Set(issues.map((i) => i.garmentId).filter(Boolean));
  const total = declaredTotal(items);
  return {
    bookingId: b.id,
    reference: b.reference,
    applies: b.method === 'remote',
    status: garmentStatus({
      items: items.map((i) => ({ quantity: i.quantity, receivedQuantity: i.receivedQuantity, condition: i.condition, hasIssue: withIssue.has(i.id) })),
      shipment,
      openIssues: issues.filter((i) => i.status !== 'closed').length,
    }),
    dueAt: iso(b.due_at),
    editable: b.method === 'remote' && live(b) && !shipment?.receivedAt,
    settings,
    items,
    shipment,
    issues,
    photos: photoRows.map((p) => ({ id: p.id, garmentId: p.garment_id, issueId: p.issue_id, kind: p.kind, filename: p.filename, byCustomer: p.uploaded_by_customer })),
    declaredTotalPence: total,
    uncoveredPence: uncoveredPence(total, settings.liabilityCapPence),
  };
}

export async function getCustomerGarments(customerId: string, reference: string): Promise<GarmentView | null> {
  try {
    return await view(await bookingFor({ customerId, reference }), false);
  } catch (error) {
    if (error instanceof BookingError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

export async function getAdminGarments(bookingId: string): Promise<GarmentView> {
  return view(await bookingFor({ bookingId }), true);
}

type Who = { customerId: string; reference: string } | { bookingId: string; actor: AuditActor };

/** The booking, if this person may change its item list now */
async function editableBooking(who: Who): Promise<BookingRow> {
  const b = 'customerId' in who ? await bookingFor(who) : await bookingFor({ bookingId: who.bookingId });
  if (b.method !== 'remote') throw new BookingError('GARMENTS_NOT_REMOTE');
  if ('customerId' in who) {
    if (!live(b)) throw new BookingError('INVALID_STATUS');
    const rows = await sql`SELECT received_at FROM creative_garment_shipments WHERE booking_id = ${b.id}`;
    if (rows[0]?.received_at) throw new BookingError('GARMENTS_LOCKED');
  }
  return b;
}

export interface GarmentInput {
  name: string;
  sku: string | null;
  size: string | null;
  colour: string | null;
  quantity: number;
  declared_value_pence: number;
  handling_notes: string | null;
}

export async function addGarment(who: Who, g: GarmentInput): Promise<void> {
  const b = await editableBooking(who);
  const rows = await sql`
    INSERT INTO creative_garments (booking_id, position, name, sku, size, colour, quantity, declared_value_pence, handling_notes)
    SELECT ${b.id}, COALESCE(MAX(position), 0) + 1, ${g.name}, ${g.sku}, ${g.size}, ${g.colour}, ${g.quantity}, ${g.declared_value_pence}, ${g.handling_notes}
    FROM creative_garments WHERE booking_id = ${b.id}
    HAVING count(*) < ${MAX_GARMENTS}
    RETURNING id
  `;
  if (!rows[0]) throw new BookingError('GARMENTS_LIMIT');
  if ('actor' in who) await logAudit(who.actor, 'creative_garment_added', 'creative_booking', b.id, { after: g });
}

export async function updateGarment(who: Who, garmentId: string, g: GarmentInput): Promise<void> {
  const b = await editableBooking(who);
  const rows = await sql`
    UPDATE creative_garments SET name = ${g.name}, sku = ${g.sku}, size = ${g.size}, colour = ${g.colour}, quantity = ${g.quantity},
      declared_value_pence = ${g.declared_value_pence}, handling_notes = ${g.handling_notes}, updated_at = now()
    WHERE id = ${garmentId} AND booking_id = ${b.id} RETURNING id
  `;
  if (!rows[0]) throw new BookingError('NOT_FOUND', 'Item not found');
  if ('actor' in who) await logAudit(who.actor, 'creative_garment_changed', 'creative_booking', b.id, { after: { id: garmentId, ...g } });
}

export async function removeGarment(who: Who, garmentId: string): Promise<void> {
  const b = await editableBooking(who);
  const photos = await sql`SELECT blob_key FROM creative_garment_photos WHERE garment_id = ${garmentId} AND booking_id = ${b.id}`;
  const rows = await sql`DELETE FROM creative_garments WHERE id = ${garmentId} AND booking_id = ${b.id} RETURNING id`;
  if (!rows[0]) throw new BookingError('NOT_FOUND', 'Item not found');
  await deleteDocumentFiles(photos.map((p) => p.blob_key));
  if ('actor' in who) await logAudit(who.actor, 'creative_garment_removed', 'creative_booking', b.id, { after: { id: garmentId } });
}

/** The customer says the parcel is on its way and accepts the garment terms */
export async function markGarmentsSent(customerId: string, reference: string, d: { courier: string | null; tracking: string }): Promise<GarmentView> {
  const b = await editableBooking({ customerId, reference });
  const count = Number((await sql`SELECT count(*) AS n FROM creative_garments WHERE booking_id = ${b.id}`)[0].n);
  if (count === 0) throw new BookingError('GARMENTS_NONE');
  const settings = await getGarmentSettings();
  const terms = [settings.terms, `Cover limit for this booking: £${(settings.liabilityCapPence / 100).toFixed(2)}.`].filter(Boolean).join('\n\n');
  await sql`
    INSERT INTO creative_garment_shipments (booking_id, inbound_courier, inbound_tracking, sent_at, terms_text, terms_accepted_at)
    VALUES (${b.id}, ${d.courier}, ${d.tracking}, now(), ${terms}, now())
    ON CONFLICT (booking_id) DO UPDATE SET inbound_courier = EXCLUDED.inbound_courier, inbound_tracking = EXCLUDED.inbound_tracking,
      sent_at = now(), terms_text = EXCLUDED.terms_text, terms_accepted_at = now(), updated_at = now()
  `;
  await logAudit({ name: `Customer: ${b.reference}` }, 'creative_garments_sent', 'creative_booking', b.id, { after: d });
  await notifyCreativeAdmins(creativeGarmentsSent({ bookingId: b.id, reference: b.reference, customer: customerName(b), tracking: d.tracking }));
  return view(b, false);
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

/** What arrived: per item quantity, condition, notes and where it's kept */
export async function receiveGarments(
  bookingId: string,
  items: { id: string; received_quantity: number; condition: string; condition_notes: string | null; storage_location: string | null }[],
  actor: AuditActor
): Promise<GarmentView> {
  const b = await bookingFor({ bookingId });
  if (b.method !== 'remote') throw new BookingError('GARMENTS_NOT_REMOTE');
  const known = new Set((await sql`SELECT id FROM creative_garments WHERE booking_id = ${bookingId}`).map((r) => r.id as string));
  if (items.some((i) => !known.has(i.id))) throw new BookingError('NOT_FOUND', 'Item not found');
  await sql.transaction([
    ...items.map(
      (i) => sql`
        UPDATE creative_garments SET received_quantity = ${i.received_quantity}, condition = ${i.condition},
          condition_notes = ${i.condition_notes}, storage_location = ${i.storage_location}, updated_at = now()
        WHERE id = ${i.id} AND booking_id = ${bookingId}
      `
    ),
    sql`
      INSERT INTO creative_garment_shipments (booking_id, received_at, received_by, received_by_name)
      VALUES (${bookingId}, now(), ${actorId(actor)}, ${actor.name ?? null})
      ON CONFLICT (booking_id) DO UPDATE SET
        received_at = COALESCE(creative_garment_shipments.received_at, now()),
        received_by = COALESCE(creative_garment_shipments.received_by, EXCLUDED.received_by),
        received_by_name = COALESCE(creative_garment_shipments.received_by_name, EXCLUDED.received_by_name),
        updated_at = now()
    `,
  ]);
  await logAudit(actor, 'creative_garments_received', 'creative_booking', bookingId, { after: { items } });
  return view(b, true);
}

/** Expected delivery, items used, the return and its arrival */
export async function updateGarmentShipment(
  bookingId: string,
  d: {
    expected_on?: string | null;
    used?: { id: string; used: boolean }[];
    return?: { packaging: string | null; courier: string | null; tracking: string };
    return_confirmed?: true;
  },
  actor: AuditActor
): Promise<GarmentView> {
  const b = await bookingFor({ bookingId });
  if (b.method !== 'remote') throw new BookingError('GARMENTS_NOT_REMOTE');
  const ship = (await sql`SELECT received_at, returned_at FROM creative_garment_shipments WHERE booking_id = ${bookingId}`)[0];
  if ((d.return || d.used?.length) && !ship?.received_at) throw new BookingError('GARMENTS_NOT_RECEIVED');
  if (d.return_confirmed && !ship?.returned_at && !d.return) throw new BookingError('GARMENTS_NOT_RETURNED');
  if (d.expected_on !== undefined) {
    await sql`
      INSERT INTO creative_garment_shipments (booking_id, expected_on) VALUES (${bookingId}, ${d.expected_on})
      ON CONFLICT (booking_id) DO UPDATE SET expected_on = EXCLUDED.expected_on, updated_at = now()
    `;
  }
  for (const u of d.used ?? []) {
    await sql`UPDATE creative_garments SET used_in_production = ${u.used}, updated_at = now() WHERE id = ${u.id} AND booking_id = ${bookingId}`;
  }
  if (d.return) {
    await sql`
      UPDATE creative_garment_shipments SET return_packaging = ${d.return.packaging}, return_courier = ${d.return.courier},
        return_tracking = ${d.return.tracking}, returned_at = COALESCE(returned_at, now()), updated_at = now()
      WHERE booking_id = ${bookingId}
    `;
  }
  if (d.return_confirmed) {
    await sql`UPDATE creative_garment_shipments SET return_confirmed_at = now(), updated_at = now() WHERE booking_id = ${bookingId}`;
  }
  await logAudit(actor, 'creative_garments_updated', 'creative_booking', bookingId, { after: d });
  if (d.return_confirmed) {
    // The last thing a remote booking waits for (migration 062)
    try {
      await checkCompletion(bookingId);
    } catch (error: any) {
      if (!/does not exist/.test(String(error?.message))) throw error;
    }
  }
  return view(b, true);
}

export async function createGarmentIssue(
  bookingId: string,
  d: { garment_id?: string | null; kind: string; description: string },
  actor: AuditActor
): Promise<string> {
  const b = await bookingFor({ bookingId });
  if (b.method !== 'remote') throw new BookingError('GARMENTS_NOT_REMOTE');
  let declared: number | null = null;
  if (d.garment_id) {
    const g = (await sql`SELECT quantity, declared_value_pence FROM creative_garments WHERE id = ${d.garment_id} AND booking_id = ${bookingId}`)[0];
    if (!g) throw new BookingError('NOT_FOUND', 'Item not found');
    declared = g.quantity * g.declared_value_pence;
  }
  const rows = await sql`
    INSERT INTO creative_garment_issues (booking_id, garment_id, kind, description, declared_value_pence, created_by, created_by_name)
    VALUES (${bookingId}, ${d.garment_id ?? null}, ${d.kind}, ${d.description}, ${declared}, ${actorId(actor)}, ${actor.name ?? null})
    RETURNING id
  `;
  await logAudit(actor, 'creative_garment_issue_opened', 'creative_booking', bookingId, { after: { id: rows[0].id, ...d } });
  return rows[0].id;
}

export async function updateGarmentIssue(
  bookingId: string,
  issueId: string,
  d: { outcome?: string; agreed_pence?: number | null; over_value_reason?: string | null; status?: string; notes?: string | null },
  actor: AuditActor
): Promise<void> {
  const cur = (await sql`SELECT * FROM creative_garment_issues WHERE id = ${issueId} AND booking_id = ${bookingId}`)[0];
  if (!cur) throw new BookingError('NOT_FOUND', 'Issue not found');
  const next = {
    outcome: d.outcome ?? cur.outcome,
    agreedPence: d.agreed_pence !== undefined ? d.agreed_pence : cur.agreed_pence,
    overValueReason: d.over_value_reason !== undefined ? d.over_value_reason : cur.over_value_reason,
    status: d.status ?? cur.status,
    notes: d.notes !== undefined ? d.notes : cur.notes,
  };
  const problem = issueProblem({ ...next, declaredValuePence: cur.declared_value_pence });
  if (problem) throw new BookingError('ISSUE_INVALID', problem);
  await sql`
    UPDATE creative_garment_issues SET outcome = ${next.outcome}, agreed_pence = ${next.agreedPence},
      over_value_reason = ${next.overValueReason}, status = ${next.status}, notes = ${next.notes},
      closed_at = CASE WHEN ${next.status} = 'closed' THEN COALESCE(closed_at, now()) ELSE NULL END, updated_at = now()
    WHERE id = ${issueId}
  `;
  await logAudit(actor, 'creative_garment_issue_updated', 'creative_booking', bookingId, { before: cur, after: { id: issueId, ...next } });
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

export async function addGarmentPhoto(
  who: Who,
  target: { garmentId: string | null; issueId: string | null; kind: 'product' | 'condition' | 'issue' },
  file: { filename: string; bytes: ArrayBuffer }
): Promise<string> {
  const byCustomer = 'customerId' in who;
  const b = byCustomer ? await editableBooking(who) : await bookingFor({ bookingId: who.bookingId });
  if (b.method !== 'remote') throw new BookingError('GARMENTS_NOT_REMOTE');
  if (byCustomer && target.kind !== 'product') throw new BookingError('INVALID_STATUS');
  if (target.garmentId && !(await sql`SELECT 1 FROM creative_garments WHERE id = ${target.garmentId} AND booking_id = ${b.id}`)[0]) {
    throw new BookingError('NOT_FOUND', 'Item not found');
  }
  if (target.issueId && !(await sql`SELECT 1 FROM creative_garment_issues WHERE id = ${target.issueId} AND booking_id = ${b.id}`)[0]) {
    throw new BookingError('NOT_FOUND', 'Issue not found');
  }
  if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_BRIEF_FILE_BYTES) throw new BookingError('FILE_TOO_BIG');
  const type = sniffGarmentPhoto(new Uint8Array(file.bytes.slice(0, 16)));
  if (!type) throw new BookingError('FILE_TYPE', 'Upload a JPEG, PNG or WebP photo');
  const filename = file.filename.replace(/[\\/\r\n"]/g, '_').trim().slice(0, 200) || 'photo';
  const key = `creative-garment-${b.id}-${randomUUID()}`;
  await saveDocumentFile(key, file.bytes);
  const userId = 'actor' in who ? actorId(who.actor) : null;
  let rows;
  try {
    rows = await sql`
      INSERT INTO creative_garment_photos (booking_id, garment_id, issue_id, kind, filename, content_type, size_bytes, blob_key, uploaded_by_customer, uploaded_by)
      SELECT ${b.id}, ${target.garmentId}, ${target.issueId}, ${target.kind}, ${filename}, ${type}, ${file.bytes.byteLength}, ${key}, ${byCustomer}, ${userId}
      WHERE (SELECT count(*) FROM creative_garment_photos WHERE booking_id = ${b.id}) < ${MAX_GARMENT_PHOTOS}
      RETURNING id
    `;
  } catch (error) {
    await deleteDocumentFiles([key]);
    throw error;
  }
  if (!rows[0]) {
    await deleteDocumentFiles([key]);
    throw new BookingError('FILE_LIMIT', `A booking can have up to ${MAX_GARMENT_PHOTOS} garment photos`);
  }
  return rows[0].id;
}

/** Customers remove their own product photos while the list is editable; staff remove any */
export async function removeGarmentPhoto(who: Who, photoId: string): Promise<void> {
  const b = 'customerId' in who ? await editableBooking(who) : await bookingFor({ bookingId: who.bookingId });
  const rows =
    'customerId' in who
      ? await sql`DELETE FROM creative_garment_photos WHERE id = ${photoId} AND booking_id = ${b.id} AND uploaded_by_customer RETURNING blob_key`
      : await sql`DELETE FROM creative_garment_photos WHERE id = ${photoId} AND booking_id = ${b.id} RETURNING blob_key`;
  if (!rows[0]) throw new BookingError('NOT_FOUND', 'Photo not found');
  await deleteDocumentFiles([rows[0].blob_key]);
}

export async function readGarmentPhoto(photoId: string): Promise<{ customerId: string; bookingId: string; filename: string; contentType: string; data: ArrayBuffer } | null> {
  const rows = await sql`
    SELECT p.blob_key, p.filename, p.content_type, b.customer_id, b.id AS booking_id
    FROM creative_garment_photos p JOIN creative_bookings b ON b.id = p.booking_id WHERE p.id = ${photoId}
  `;
  if (!rows[0]) return null;
  const data = await readDocumentFile(rows[0].blob_key);
  return data ? { customerId: rows[0].customer_id, bookingId: rows[0].booking_id, filename: rows[0].filename, contentType: rows[0].content_type, data } : null;
}

// ---------------------------------------------------------------------------
// Summaries and the hourly check
// ---------------------------------------------------------------------------

export async function dayGarmentSummary(dayId: string): Promise<{ remote: number; notSent: number; onTheWay: number; received: number; issues: number; returned: number }> {
  const rows = await sql`
    SELECT
      count(*)::int AS remote,
      count(*) FILTER (WHERE s.sent_at IS NULL AND s.received_at IS NULL)::int AS not_sent,
      count(*) FILTER (WHERE s.sent_at IS NOT NULL AND s.received_at IS NULL)::int AS on_the_way,
      count(*) FILTER (WHERE s.received_at IS NOT NULL AND s.return_confirmed_at IS NULL)::int AS received,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM creative_garment_issues i WHERE i.booking_id = b.id AND i.status <> 'closed'))::int AS issues,
      count(*) FILTER (WHERE s.return_confirmed_at IS NOT NULL)::int AS returned
    FROM creative_bookings b LEFT JOIN creative_garment_shipments s ON s.booking_id = b.id
    WHERE b.day_id = ${dayId} AND b.method = 'remote' AND b.reservation_status = 'reserved'
  `.catch(() => [{ remote: 0, not_sent: 0, on_the_way: 0, received: 0, issues: 0, returned: 0 }]);
  const r = rows[0];
  return { remote: r.remote, notSent: r.not_sent, onTheWay: r.on_the_way, received: r.received, issues: r.issues, returned: r.returned };
}

/** Tell the team about remote bookings whose garments haven't arrived by their deadline (once each) */
export async function checkLateGarments(now = new Date()): Promise<number> {
  const rows = await sql`
    SELECT b.id, b.reference, c.name, c.brand, s.sent_at
    FROM creative_bookings b
    JOIN creative_customers c ON c.id = b.customer_id
    JOIN creative_production_days d ON d.id = b.day_id
    LEFT JOIN creative_garment_shipments s ON s.booking_id = b.id
    WHERE b.method = 'remote' AND b.reservation_status = 'reserved' AND d.status IN ('open', 'confirmed', 'closed')
      AND d.starts_at > ${now.toISOString()}
      AND s.received_at IS NULL
      AND creative_garments_due(b.id) <= ${now.toISOString()}
  `;
  for (const r of rows) {
    await notifyCreativeAdmins(
      creativeGarmentsLate({ bookingId: r.id, reference: r.reference, customer: [r.name, r.brand].filter(Boolean).join(', '), sent: !!r.sent_at })
    );
  }
  return rows.length;
}
