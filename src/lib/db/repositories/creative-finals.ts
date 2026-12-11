/**
 * Final delivery (step 5c, migration 061).
 *
 * Staff (admins and managers) upload full-resolution files straight to R2,
 * the site checks what arrived, and an approver releases the set. Customers
 * see approved files only, on their own booking, through 15-minute download
 * links. Replacements stay hidden until approved; then the old file goes.
 */
import { randomUUID } from 'node:crypto';
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { BookingError } from './creative-bookings';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativeFinalsForReview, creativeRevisionRequested } from '../../notifications/team-messages';
import { FINAL_EXT, MAX_FINALS, deliveryBlocked, finalMatches, matchProofNumber, safeFilename, type FinalUpload } from '../../creative/delivery';
import { proofReference, type EditingStatus } from '../../creative/gallery';
import { retentionWarning } from '../../creative/licence';
import { checkCompletion, ensureLicence } from './creative-licences';
import {
  MediaStorageNotConfiguredError,
  deleteObjects,
  downloadUrl,
  headObject,
  mediaStorageConfigured,
  readObject,
  uploadUrl,
  viewUrl,
} from '../../services/media-storage';

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export interface FinalFile {
  id: string;
  number: number;
  filename: string;
  contentType: string;
  sizeBytes: number;
  /** The proof it was edited from, e.g. VTC-2QV4RQ-003 */
  proofReference: string | null;
}

export interface StaffFinal extends FinalFile {
  status: 'uploading' | 'ready';
  proofId: string | null;
  replacesId: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  uploadedBy: string | null;
  firstDownloadedAt: string | null;
  /** A 15-minute link to look at it */
  viewUrl: string | null;
}

export interface Revision {
  id: string;
  finalId: string | null;
  about: string;
  comment: string;
  status: 'open' | 'answered';
  answer: string | null;
  answeredBy: string | null;
  answeredAt: string | null;
  createdAt: string;
}

export interface StaffDelivery {
  bookingId: string;
  reference: string;
  customer: { name: string; email: string };
  editingStatus: EditingStatus;
  storageReady: boolean;
  reviewRequestedAt: string | null;
  reviewRequestedBy: string | null;
  deliveredAt: string | null;
  deliveredBy: string | null;
  keepUntil: string | null;
  finalsRemovedAt: string | null;
  /** Why "Approve and deliver" is refused (null: it isn't) */
  blocked: string | null;
  /** Chosen proofs with no final yet */
  missing: string[];
  finals: StaffFinal[];
  proofs: { id: string; reference: string; selected: boolean }[];
  revisions: Revision[];
}

export interface CustomerDelivery {
  reference: string;
  deliveredAt: string;
  /** Files are removed after this */
  keepUntil: string | null;
  /** When they were removed (the list is then empty) */
  removedAt: string | null;
  /** Within the warning days before removal */
  warning: boolean;
  files: FinalFile[];
  totalBytes: number;
  revisions: Revision[];
  canAskRevision: boolean;
}

interface BookingRow {
  id: string;
  reference: string;
  reservation_status: string;
  editing_status: EditingStatus;
  payment_status: string;
  day_status: string;
  name: string;
  email: string;
  brand: string | null;
}

async function booking(where: { bookingId: string } | { customerId: string; reference: string }): Promise<BookingRow> {
  const rows =
    'bookingId' in where
      ? await sql`
          SELECT b.id, b.reference, b.reservation_status, b.editing_status, b.payment_status, d.status AS day_status, c.name, c.email, c.brand
          FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id JOIN creative_production_days d ON d.id = b.day_id WHERE b.id = ${where.bookingId}`
      : await sql`
          SELECT b.id, b.reference, b.reservation_status, b.editing_status, b.payment_status, d.status AS day_status, c.name, c.email, c.brand
          FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id JOIN creative_production_days d ON d.id = b.day_id
          WHERE b.reference = ${where.reference} AND b.customer_id = ${where.customerId}`;
  if (!rows[0]) throw new BookingError('NOT_FOUND');
  return rows[0] as BookingRow;
}

function storage(): void {
  if (!mediaStorageConfigured()) throw new BookingError('MEDIA_STORAGE_OFF');
}

const customerName = (b: BookingRow) => [b.name, b.brand].filter(Boolean).join(', ');

function fileOf(r: Record<string, any>, reference: string): FinalFile {
  return {
    id: r.id,
    number: r.number,
    filename: r.filename,
    contentType: r.content_type,
    sizeBytes: Number(r.size_bytes),
    proofReference: r.proof_number ? proofReference(reference, r.proof_number) : null,
  };
}

function revisionOf(r: Record<string, any>): Revision {
  return {
    id: r.id,
    finalId: r.final_id,
    about: r.final_label ?? 'All files',
    comment: r.comment,
    status: r.status,
    answer: r.answer,
    answeredBy: r.answered_by,
    answeredAt: iso(r.answered_at),
    createdAt: iso(r.created_at)!,
  };
}

/** Where the extra edits stand, as far as delivery cares */
async function selectionState(bookingId: string): Promise<string | null> {
  const rows = await sql`
    SELECT g.selection_submitted_at, g.price_to_confirm, r.status AS request_status
    FROM creative_galleries g LEFT JOIN creative_payment_requests r ON r.id = g.request_id
    WHERE g.booking_id = ${bookingId}`;
  const g = rows[0];
  if (!g?.selection_submitted_at) return null;
  if (g.price_to_confirm) return 'price_to_confirm';
  if (g.request_status === 'open') return 'awaiting_payment';
  return 'sent';
}

export async function getStaffDelivery(bookingId: string): Promise<StaffDelivery> {
  const b = await booking({ bookingId });
  const [g, finals, proofs, revisions, state] = await Promise.all([
    sql`SELECT * FROM creative_galleries WHERE booking_id = ${b.id}`,
    sql`SELECT f.*, p.number AS proof_number FROM creative_finals f LEFT JOIN creative_proofs p ON p.id = f.proof_id
        WHERE f.booking_id = ${b.id} ORDER BY f.number`,
    sql`SELECT id, number, selected, kind FROM creative_proofs WHERE booking_id = ${b.id} AND status = 'ready' ORDER BY number`,
    sql`SELECT * FROM creative_revision_requests WHERE booking_id = ${b.id} ORDER BY created_at DESC`,
    selectionState(b.id),
  ]);
  const ready = mediaStorageConfigured();
  const linked = new Set(finals.map((f: any) => f.proof_id).filter(Boolean));
  const readyUnapproved = finals.filter((f: any) => f.status === 'ready' && !f.approved_at).length;
  return {
    bookingId: b.id,
    reference: b.reference,
    customer: { name: b.name, email: b.email },
    editingStatus: b.editing_status,
    storageReady: ready,
    reviewRequestedAt: iso(g[0]?.review_requested_at),
    reviewRequestedBy: g[0]?.review_requested_by ?? null,
    deliveredAt: iso(g[0]?.delivered_at),
    deliveredBy: g[0]?.delivered_by ?? null,
    keepUntil: iso(g[0]?.keep_until),
    finalsRemovedAt: iso(g[0]?.finals_removed_at),
    blocked: deliveryBlocked({ readyUnapproved, paymentStatus: b.payment_status, selectionState: state, dayCompleted: b.day_status === 'completed' }),
    missing: proofs.filter((p: any) => p.selected && p.kind === 'image' && !linked.has(p.id)).map((p: any) => proofReference(b.reference, p.number)),
    finals: finals.map((f: any) => ({
      ...fileOf(f, b.reference),
      status: f.status,
      proofId: f.proof_id,
      replacesId: f.replaces_id,
      approvedAt: iso(f.approved_at),
      approvedBy: f.approved_by,
      uploadedBy: f.uploaded_by,
      firstDownloadedAt: iso(f.first_downloaded_at),
      viewUrl: ready && f.status === 'ready' ? viewUrl(f.object_key) : null,
    })),
    proofs: proofs.map((p: any) => ({ id: p.id, reference: proofReference(b.reference, p.number), selected: p.selected })),
    revisions: revisions.map(revisionOf),
  };
}

export interface RegisteredFinal {
  id: string;
  number: number;
  upload: { url: string; headers: Record<string, string> };
}

/** Register a final and hand out its upload link; it counts once confirmed */
export async function registerFinal(bookingId: string, actor: AuditActor, u: FinalUpload): Promise<RegisteredFinal> {
  storage();
  const b = await booking({ bookingId });
  if (b.reservation_status !== 'reserved') throw new BookingError('INVALID_STATUS');
  const count = (await sql`SELECT count(*)::int AS n FROM creative_finals WHERE booking_id = ${b.id}`)[0].n as number;
  if (count >= MAX_FINALS) throw new BookingError('FINAL_LIMIT');
  if (u.replaces_id) {
    const old = await sql`SELECT 1 FROM creative_finals WHERE id = ${u.replaces_id} AND booking_id = ${b.id} AND approved_at IS NOT NULL`;
    if (!old[0]) throw new BookingError('NOT_FOUND');
  }
  // The proof it comes from: as chosen, or named in the file
  let proofId = u.proof_id ?? null;
  if (proofId) {
    if (!(await sql`SELECT 1 FROM creative_proofs WHERE id = ${proofId} AND booking_id = ${b.id}`)[0]) throw new BookingError('NOT_FOUND');
  } else {
    const n = matchProofNumber(u.filename, b.reference);
    if (n) proofId = (await sql`SELECT id FROM creative_proofs WHERE booking_id = ${b.id} AND number = ${n}`)[0]?.id ?? null;
  }
  if (!proofId && u.replaces_id) proofId = (await sql`SELECT proof_id FROM creative_finals WHERE id = ${u.replaces_id}`)[0]?.proof_id ?? null;

  const objectKey = `creative/${b.id}/finals/${randomUUID()}.${FINAL_EXT[u.content_type]}`;
  let row: Record<string, any> | undefined;
  for (let attempt = 0; !row && attempt < 3; attempt++) {
    try {
      row = (
        await sql`
          INSERT INTO creative_finals (booking_id, number, filename, content_type, size_bytes, object_key, proof_id, replaces_id, uploaded_by)
          SELECT ${b.id}, n, ${safeFilename(u.filename)}, ${u.content_type}, ${u.size}, ${objectKey}, ${proofId}, ${u.replaces_id ?? null}, ${actor.name ?? null}
          FROM (SELECT COALESCE(max(number), 0) + 1 AS n FROM creative_finals WHERE booking_id = ${b.id}) x
          RETURNING id, number`
      )[0];
    } catch (error: any) {
      if (error?.code !== '23505' || attempt === 2) throw error;
    }
  }
  return { id: row!.id, number: row!.number, upload: uploadUrl(objectKey, u.content_type, u.size) };
}

async function finalRow(bookingId: string, finalId: string): Promise<Record<string, any>> {
  const rows = await sql`SELECT * FROM creative_finals WHERE id = ${finalId} AND booking_id = ${bookingId}`;
  if (!rows[0]) throw new BookingError('NOT_FOUND');
  return rows[0];
}

/** Check what arrived (size, type, first bytes); a final that doesn't match is removed */
export async function confirmFinal(bookingId: string, finalId: string, actor: AuditActor): Promise<StaffDelivery> {
  storage();
  const f = await finalRow(bookingId, finalId);
  if (f.status === 'ready') return getStaffDelivery(bookingId);
  let ok = false;
  try {
    const head = await headObject(f.object_key);
    ok = !!head && head.size === Number(f.size_bytes) && head.contentType === f.content_type && finalMatches(f.content_type, await readObject(f.object_key, 32));
  } catch (error) {
    if (error instanceof MediaStorageNotConfiguredError) throw new BookingError('MEDIA_STORAGE_OFF');
    console.error('[finals] Checking an upload failed:', error);
    ok = false;
  }
  if (!ok) {
    await sql`DELETE FROM creative_finals WHERE id = ${f.id}`;
    await deleteObjects([f.object_key]);
    throw new BookingError('FINAL_UPLOAD_INVALID');
  }
  await sql`UPDATE creative_finals SET status = 'ready', updated_at = now() WHERE id = ${f.id}`;
  await logAudit(actor, 'creative.final_added', 'creative_booking', bookingId, { after: { final: f.number, file: f.filename, replaces: f.replaces_id } });
  return getStaffDelivery(bookingId);
}

/** Link a final to the proof it was edited from (or to none) */
export async function linkFinal(bookingId: string, finalId: string, proofId: string | null, actor: AuditActor): Promise<StaffDelivery> {
  const f = await finalRow(bookingId, finalId);
  if (proofId && !(await sql`SELECT 1 FROM creative_proofs WHERE id = ${proofId} AND booking_id = ${bookingId}`)[0]) throw new BookingError('NOT_FOUND');
  await sql`UPDATE creative_finals SET proof_id = ${proofId}, updated_at = now() WHERE id = ${f.id}`;
  await logAudit(actor, 'creative.final_linked', 'creative_booking', bookingId, { after: { final: f.number, proof: proofId } });
  return getStaffDelivery(bookingId);
}

/** Remove a final and its file (a delivered one disappears from the customer's page too) */
export async function deleteFinal(bookingId: string, finalId: string, actor: AuditActor): Promise<StaffDelivery> {
  const f = await finalRow(bookingId, finalId);
  await sql`DELETE FROM creative_finals WHERE id = ${f.id}`;
  await deleteObjects([f.object_key]);
  await logAudit(actor, 'creative.final_removed', 'creative_booking', bookingId, { before: { final: f.number, file: f.filename, delivered: !!f.approved_at } });
  return getStaffDelivery(bookingId);
}

async function ensureGallery(bookingId: string): Promise<void> {
  await sql`INSERT INTO creative_galleries (booking_id) VALUES (${bookingId}) ON CONFLICT (booking_id) DO NOTHING`;
}

/** Send the new files for quality review: the team is alerted */
export async function requestReview(bookingId: string, actor: AuditActor, now = new Date()): Promise<StaffDelivery> {
  const b = await booking({ bookingId });
  const waiting = (await sql`SELECT count(*)::int AS n FROM creative_finals WHERE booking_id = ${b.id} AND status = 'ready' AND approved_at IS NULL`)[0].n as number;
  if (waiting === 0) throw new BookingError('DELIVERY_BLOCKED', 'There are no new files to review');
  await ensureGallery(b.id);
  await sql`UPDATE creative_galleries SET review_requested_at = ${now.toISOString()}, review_requested_by = ${actor.name ?? null}, updated_at = now() WHERE booking_id = ${b.id}`;
  await sql`UPDATE creative_bookings SET editing_status = 'final_review', updated_at = now() WHERE id = ${b.id} AND editing_status <> 'delivered'`;
  await logAudit(actor, 'creative.finals_sent_for_review', 'creative_booking', b.id, { after: { files: waiting } });
  await notifyCreativeAdmins(
    creativeFinalsForReview({ bookingId: b.id, reference: b.reference, customer: customerName(b), files: waiting, by: actor.name ?? 'Staff', at: now.toISOString() })
  );
  return getStaffDelivery(b.id);
}

/** Approve the new files and release them; replaced files are deleted */
export async function approveDelivery(bookingId: string, actor: AuditActor): Promise<StaffDelivery> {
  const d = await getStaffDelivery(bookingId);
  if (d.blocked) throw new BookingError('DELIVERY_BLOCKED', d.blocked);
  const by = actor.name ?? 'Staff';
  const approved = await sql`
    UPDATE creative_finals SET approved_at = now(), approved_by = ${by}, updated_at = now()
    WHERE booking_id = ${bookingId} AND status = 'ready' AND approved_at IS NULL
    RETURNING number, replaces_id`;
  const replaced = approved.map((r: any) => r.replaces_id).filter(Boolean);
  if (replaced.length) {
    const gone = await sql`DELETE FROM creative_finals WHERE booking_id = ${bookingId} AND id = ANY(${replaced}::uuid[]) RETURNING object_key`;
    await deleteObjects(gone.map((r: any) => r.object_key));
  }
  await ensureGallery(bookingId);
  await sql`
    UPDATE creative_galleries
    SET delivered_at = COALESCE(delivered_at, now()), delivered_by = COALESCE(delivered_by, ${by}),
        keep_until = COALESCE(keep_until, now() + make_interval(months => schedule_setting_int('creative.final_retention_months', 12))),
        updated_at = now()
    WHERE booking_id = ${bookingId}`;
  await sql`UPDATE creative_bookings SET editing_status = 'delivered', updated_at = now() WHERE id = ${bookingId}`;
  await logAudit(actor, 'creative.finals_delivered', 'creative_booking', bookingId, { after: { files: approved.map((r: any) => r.number), replaced: replaced.length } });
  const delivered = (await sql`SELECT delivered_at FROM creative_galleries WHERE booking_id = ${bookingId}`)[0].delivered_at;
  await ensureLicence(bookingId, new Date(delivered));
  await checkCompletion(bookingId);
  return getStaffDelivery(bookingId);
}

export async function answerRevision(bookingId: string, revisionId: string, answer: string, actor: AuditActor): Promise<StaffDelivery> {
  const rows = await sql`
    UPDATE creative_revision_requests SET status = 'answered', answer = ${answer}, answered_by = ${actor.name ?? 'Staff'}, answered_at = now()
    WHERE id = ${revisionId} AND booking_id = ${bookingId} AND status = 'open' RETURNING id`;
  if (!rows[0]) throw new BookingError('REVISION_CLOSED');
  await logAudit(actor, 'creative.revision_answered', 'creative_booking', bookingId, { after: { revision: revisionId } });
  return getStaffDelivery(bookingId);
}

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------

/** The customer's delivered files; null when the booking isn't theirs, DELIVERY_NOT_READY before delivery */
export async function getCustomerDelivery(customerId: string, reference: string): Promise<CustomerDelivery | null> {
  let b: BookingRow;
  try {
    b = await booking({ customerId, reference });
  } catch (error) {
    if (error instanceof BookingError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
  const [g, files, revisions] = await Promise.all([
    sql`SELECT delivered_at, keep_until, finals_removed_at FROM creative_galleries WHERE booking_id = ${b.id}`,
    sql`SELECT f.*, p.number AS proof_number FROM creative_finals f LEFT JOIN creative_proofs p ON p.id = f.proof_id
        WHERE f.booking_id = ${b.id} AND f.approved_at IS NOT NULL ORDER BY f.number`,
    sql`SELECT * FROM creative_revision_requests WHERE booking_id = ${b.id} ORDER BY created_at DESC`,
  ]);
  const removedAt = iso(g[0]?.finals_removed_at);
  if (!g[0]?.delivered_at || (files.length === 0 && !removedAt)) throw new BookingError('DELIVERY_NOT_READY');
  const list = files.map((f: any) => fileOf(f, b.reference));
  return {
    reference: b.reference,
    deliveredAt: iso(g[0].delivered_at)!,
    keepUntil: iso(g[0].keep_until),
    removedAt,
    warning: retentionWarning(iso(g[0].keep_until), !!removedAt),
    files: list,
    totalBytes: list.reduce((n: number, f: FinalFile) => n + f.sizeBytes, 0),
    revisions: revisions.map(revisionOf),
    canAskRevision: !removedAt && !revisions.some((r: any) => r.status === 'open'),
  };
}

/** For the booking page: delivered, and how many files */
export async function getDeliverySummary(
  bookingId: string
): Promise<{ deliveredAt: string; files: number; keepUntil: string | null; removedAt: string | null; warning: boolean } | null> {
  const rows = await sql`
    SELECT g.delivered_at, g.keep_until, g.finals_removed_at,
           (SELECT count(*)::int FROM creative_finals f WHERE f.booking_id = g.booking_id AND f.approved_at IS NOT NULL) AS files
    FROM creative_galleries g WHERE g.booking_id = ${bookingId} AND g.delivered_at IS NOT NULL`;
  const r = rows[0];
  if (!r || (r.files === 0 && !r.finals_removed_at)) return null;
  const removedAt = iso(r.finals_removed_at);
  return { deliveredAt: iso(r.delivered_at)!, files: r.files, keepUntil: iso(r.keep_until), removedAt, warning: retentionWarning(iso(r.keep_until), !!removedAt) };
}

/** A 15-minute download link for one delivered file */
export async function customerDownloadLink(customerId: string, reference: string, finalId: string): Promise<{ url: string; filename: string }> {
  storage();
  const b = await booking({ customerId, reference });
  const rows = await sql`
    UPDATE creative_finals SET first_downloaded_at = COALESCE(first_downloaded_at, now())
    WHERE id = ${finalId} AND booking_id = ${b.id} AND approved_at IS NOT NULL RETURNING object_key, filename`;
  if (!rows[0]) throw new BookingError('NOT_FOUND');
  return { url: downloadUrl(rows[0].object_key, rows[0].filename), filename: rows[0].filename };
}

export async function requestRevision(customerId: string, reference: string, r: { comment: string; final_id?: string | null }): Promise<CustomerDelivery> {
  const b = await booking({ customerId, reference });
  const current = await getCustomerDelivery(customerId, reference);
  if (!current) throw new BookingError('NOT_FOUND');
  if (current.removedAt) throw new BookingError('DELIVERY_NOT_READY', 'Your files have been removed. Contact us if you need them again.');
  let about = 'All files';
  if (r.final_id) {
    const f = current.files.find((x) => x.id === r.final_id);
    if (!f) throw new BookingError('NOT_FOUND');
    about = f.proofReference ? `${f.proofReference} (${f.filename})` : f.filename;
  }
  let id: string;
  try {
    id = (
      await sql`
        INSERT INTO creative_revision_requests (booking_id, final_id, final_label, comment)
        VALUES (${b.id}, ${r.final_id ?? null}, ${about}, ${r.comment}) RETURNING id`
    )[0].id;
  } catch (error: any) {
    if (error?.code === '23505') throw new BookingError('REVISION_OPEN');
    throw error;
  }
  await logAudit({ name: b.name }, 'creative.revision_requested', 'creative_booking', b.id, { after: { about } });
  await notifyCreativeAdmins(creativeRevisionRequested({ bookingId: b.id, reference: b.reference, customer: customerName(b), about, comment: r.comment, id }));
  return (await getCustomerDelivery(customerId, reference))!;
}

/** Hourly: uploads never confirmed within a day are removed with their files */
export async function cleanupStaleFinalUploads(now = new Date()): Promise<number> {
  const rows = await sql`
    DELETE FROM creative_finals WHERE status = 'uploading' AND created_at < ${new Date(now.getTime() - 86_400_000).toISOString()}
    RETURNING object_key`;
  await deleteObjects(rows.map((r: any) => r.object_key));
  return rows.length;
}
