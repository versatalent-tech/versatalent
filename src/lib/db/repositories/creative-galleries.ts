/**
 * Proof galleries (step 5a, migration 059).
 *
 * Staff (admins and managers) upload watermarked previews straight to R2
 * with presigned links, then confirm; the site checks what arrived before a
 * proof counts. The customer sees an open gallery on their own booking only,
 * through 15-minute view links, and can mark favourites and comment.
 */
import { randomUUID } from 'node:crypto';
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { BookingError } from './creative-bookings';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativeProofComment, creativeSelectionDue, creativeSelectionSent } from '../../notifications/team-messages';
import { createPaymentRequest } from './creative-quotes';
import {
  allowance,
  customerCanChoose,
  customerCanReopen,
  extraReason,
  priceExtras,
  type Allowance,
  type ExtraPrice,
  type PhotoPack,
  type SelectionState,
} from '../../creative/selection';
import {
  MAX_PROOFS,
  PREVIEW_LONG_EDGE,
  THUMB_LONG_EDGE,
  cannotOpen,
  proofReference,
  selectionDueAt,
  sniffVideo,
  type EditingStatus,
  type GalleryStatus,
  type ProofUpload,
} from '../../creative/gallery';
import {
  MediaStorageNotConfiguredError,
  deleteObjects,
  headObject,
  mediaStorageConfigured,
  readObject,
  uploadUrl,
  viewUrl,
} from '../../services/media-storage';

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export interface Proof {
  id: string;
  number: number;
  reference: string;
  kind: 'image' | 'video';
  width: number | null;
  height: number | null;
  url: string;
  thumbUrl: string | null;
  favourite: boolean;
  comment: string | null;
  commentAt: string | null;
  selected: boolean;
  complimentary: boolean;
}

/** The customer's choice of photographs to edit (step 5b) */
export interface Selection {
  allowance: Allowance;
  /** Included from the package and add-ons, before any change by staff */
  fromBooking: number;
  overridden: boolean;
  /** Selected photographs that count (complimentary ones don't) */
  selected: number;
  complimentary: number;
  /** Selected beyond the allowance */
  over: number;
  /** What going over costs now (null: no photo add-ons, staff will price it) */
  estimate: ExtraPrice | null;
  state: SelectionState;
  submittedAt: string | null;
  extraPhotos: number;
  extraPence: number;
  request: { id: string; status: 'open' | 'paid' | 'cancelled'; amountPence: number } | null;
  canChoose: boolean;
  canReopen: boolean;
}

export interface StaffProof extends Proof {
  filename: string;
  contentType: string;
  sizeBytes: number;
  status: 'uploading' | 'ready';
  hidden: boolean;
  createdAt: string;
}

export interface GalleryInfo {
  status: GalleryStatus | 'none';
  openedAt: string | null;
  selectionDueAt: string | null;
}

export interface StaffGallery extends GalleryInfo {
  bookingId: string;
  reference: string;
  customer: { name: string; email: string; brand: string | null };
  editingStatus: EditingStatus;
  reservationStatus: string;
  dayCompleted: boolean;
  storageReady: boolean;
  cannotOpen: string | null;
  selection: Selection;
  allowanceSetBy: string | null;
  allowanceSetAt: string | null;
  proofs: StaffProof[];
}

export interface CustomerGallery extends GalleryInfo {
  reference: string;
  selection: Selection;
  proofs: Proof[];
}

interface BookingRow {
  id: string;
  reference: string;
  reservation_status: string;
  editing_status: EditingStatus;
  day_status: string;
  method: string;
  package_version_id: string;
  name: string;
  email: string;
  brand: string | null;
}

async function bookingFor(where: { bookingId: string } | { customerId: string; reference: string }): Promise<BookingRow> {
  const rows =
    'bookingId' in where
      ? await sql`
          SELECT b.id, b.reference, b.reservation_status, b.editing_status, b.method, b.package_version_id, d.status AS day_status, c.name, c.email, c.brand
          FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id JOIN creative_production_days d ON d.id = b.day_id
          WHERE b.id = ${where.bookingId}`
      : await sql`
          SELECT b.id, b.reference, b.reservation_status, b.editing_status, b.method, b.package_version_id, d.status AS day_status, c.name, c.email, c.brand
          FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id JOIN creative_production_days d ON d.id = b.day_id
          WHERE b.reference = ${where.reference} AND b.customer_id = ${where.customerId}`;
  if (!rows[0]) throw new BookingError('NOT_FOUND');
  return rows[0] as BookingRow;
}

function storage(): void {
  if (!mediaStorageConfigured()) throw new BookingError('MEDIA_STORAGE_OFF');
}

function galleryInfo(row: Record<string, unknown> | undefined): GalleryInfo {
  return {
    status: (row?.status as GalleryStatus) ?? 'none',
    openedAt: iso(row?.opened_at),
    selectionDueAt: iso(row?.selection_due_at),
  };
}

function proofOf(r: Record<string, any>, bookingReference: string): Proof {
  return {
    id: r.id,
    number: r.number,
    reference: proofReference(bookingReference, r.number),
    kind: r.kind,
    width: r.width,
    height: r.height,
    url: viewUrl(r.object_key),
    thumbUrl: r.thumb_key ? viewUrl(r.thumb_key) : null,
    favourite: r.favourite,
    comment: r.comment,
    commentAt: iso(r.comment_at),
    selected: r.selected ?? false,
    complimentary: r.complimentary ?? false,
  };
}

/** Photographs included with the booking: its package version's, plus photo add-ons bought with it */
async function includedFromBooking(b: BookingRow): Promise<number> {
  const rows = await sql`
    SELECT
      COALESCE((SELECT (snapshot->>'photos')::int FROM creative_booking_items WHERE booking_id = ${b.id} AND kind = 'package' LIMIT 1),
               (SELECT photos FROM creative_package_versions WHERE id = ${b.package_version_id}), 0)
      + COALESCE((SELECT sum(a.extra_photos * i.quantity) FROM creative_booking_items i JOIN creative_addons a ON a.id = i.addon_id
                  WHERE i.booking_id = ${b.id} AND i.kind = 'addon'), 0) AS n`;
  return Number(rows[0].n);
}

/** Photo add-ons this booking may buy more photographs with */
async function photoPacks(b: BookingRow): Promise<PhotoPack[]> {
  const rows = await sql`
    SELECT a.id, a.name, a.extra_photos, a.price_pence
    FROM creative_addons a, creative_package_versions pv
    WHERE pv.id = ${b.package_version_id}
      AND a.status = 'active' AND a.extra_photos > 0 AND a.pricing IN ('fixed', 'per_unit') AND a.price_pence IS NOT NULL AND NOT a.needs_approval
      AND ${b.method} = ANY(a.methods)
      AND (cardinality(a.package_ids) = 0 OR pv.package_id = ANY(a.package_ids))
      AND (cardinality(pv.addon_ids) = 0 OR a.id = ANY(pv.addon_ids))`;
  return rows.map((r: any) => ({ addonId: r.id, name: r.name, photos: r.extra_photos, pence: r.price_pence }));
}

async function selectionOf(b: BookingRow, g: Record<string, any> | undefined, rows: Record<string, any>[], now = new Date()): Promise<Selection> {
  const [fromBooking, packs, req] = await Promise.all([
    includedFromBooking(b),
    photoPacks(b),
    g?.request_id ? sql`SELECT id, status, amount_pence FROM creative_payment_requests WHERE id = ${g.request_id}` : Promise.resolve([]),
  ]);
  const request = req[0] ? { id: req[0].id as string, status: req[0].status, amountPence: req[0].amount_pence as number } : null;
  const paidNow = request?.status === 'paid' ? (g?.extra_photos ?? 0) : 0;
  const a = allowance({ fromBooking, override: g?.allowance_override ?? null, paidExtras: (g?.paid_extra_photos ?? 0) + paidNow });
  const chosen = rows.filter((r) => r.selected && r.kind === 'image' && r.status === 'ready' && !r.hidden);
  const counted = chosen.filter((r) => !r.complimentary).length;
  const over = Math.max(0, counted - a.total);
  const submittedAt = iso(g?.selection_submitted_at);
  const state: SelectionState = !submittedAt
    ? 'choosing'
    : g?.price_to_confirm
      ? 'price_to_confirm'
      : request?.status === 'open'
        ? 'awaiting_payment'
        : request?.status === 'paid'
          ? 'paid'
          : 'sent';
  const flags = { status: g?.status ?? 'none', dueAt: iso(g?.selection_due_at), submittedAt, requestStatus: request?.status ?? null, priceToConfirm: !!g?.price_to_confirm };
  return {
    allowance: a,
    fromBooking,
    overridden: g?.allowance_override != null,
    selected: counted,
    complimentary: chosen.length - counted,
    over,
    estimate: priceExtras(over, packs),
    state,
    submittedAt,
    extraPhotos: g?.extra_photos ?? 0,
    extraPence: g?.extra_pence ?? 0,
    request,
    canChoose: customerCanChoose(flags, now),
    canReopen: customerCanReopen(flags, now),
  };
}

export async function getStaffGallery(bookingId: string): Promise<StaffGallery> {
  const b = await bookingFor({ bookingId });
  const [g, rows] = await Promise.all([
    sql`SELECT * FROM creative_galleries WHERE booking_id = ${b.id}`,
    sql`SELECT * FROM creative_proofs WHERE booking_id = ${b.id} ORDER BY position, number`,
  ]);
  const ready = mediaStorageConfigured();
  const proofs: StaffProof[] = ready
    ? rows.map((r: any) => ({
        ...proofOf(r, b.reference),
        filename: r.filename,
        contentType: r.content_type,
        sizeBytes: Number(r.size_bytes),
        status: r.status,
        hidden: r.hidden,
        createdAt: iso(r.created_at)!,
      }))
    : [];
  const visibleReady = rows.filter((r: any) => r.status === 'ready' && !r.hidden).length;
  return {
    ...galleryInfo(g[0]),
    bookingId: b.id,
    reference: b.reference,
    customer: { name: b.name, email: b.email, brand: b.brand },
    editingStatus: b.editing_status,
    reservationStatus: b.reservation_status,
    dayCompleted: b.day_status === 'completed',
    storageReady: ready,
    cannotOpen: cannotOpen({ dayCompleted: b.day_status === 'completed', reservationStatus: b.reservation_status, visibleReady }),
    selection: await selectionOf(b, g[0], rows),
    allowanceSetBy: g[0]?.allowance_set_by ?? null,
    allowanceSetAt: iso(g[0]?.allowance_set_at),
    proofs,
  };
}

/** The customer's open gallery; null when the booking isn't theirs, GALLERY_NOT_OPEN when it isn't open */
export async function getCustomerGallery(customerId: string, reference: string): Promise<CustomerGallery | null> {
  let b: BookingRow;
  try {
    b = await bookingFor({ customerId, reference });
  } catch (error) {
    if (error instanceof BookingError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
  const g = await sql`SELECT * FROM creative_galleries WHERE booking_id = ${b.id}`;
  if (g[0]?.status !== 'open') throw new BookingError('GALLERY_NOT_OPEN');
  storage();
  const rows = await sql`
    SELECT * FROM creative_proofs WHERE booking_id = ${b.id} AND status = 'ready' AND NOT hidden ORDER BY position, number`;
  return { ...galleryInfo(g[0]), reference: b.reference, selection: await selectionOf(b, g[0], rows), proofs: rows.map((r: any) => proofOf(r, b.reference)) };
}

/** For the booking page: is there a gallery to show, and until when */
export async function getGallerySummary(bookingId: string): Promise<(GalleryInfo & { count: number }) | null> {
  const rows = await sql`
    SELECT g.status, g.opened_at, g.selection_due_at,
           (SELECT count(*)::int FROM creative_proofs p WHERE p.booking_id = g.booking_id AND p.status = 'ready' AND NOT p.hidden) AS count
    FROM creative_galleries g WHERE g.booking_id = ${bookingId}`;
  return rows[0] ? { ...galleryInfo(rows[0]), count: rows[0].count } : null;
}

export interface RegisteredProof {
  id: string;
  reference: string;
  upload: { url: string; headers: Record<string, string> };
  thumbUpload: { url: string; headers: Record<string, string> } | null;
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };

/** Register a proof and hand out its upload links; it counts once confirmed */
export async function registerProof(bookingId: string, actor: AuditActor, u: ProofUpload): Promise<RegisteredProof> {
  storage();
  const b = await bookingFor({ bookingId });
  if (b.reservation_status !== 'reserved') throw new BookingError('INVALID_STATUS');
  const count = (await sql`SELECT count(*)::int AS n FROM creative_proofs WHERE booking_id = ${b.id}`)[0].n as number;
  if (count >= MAX_PROOFS) throw new BookingError('PROOF_LIMIT');

  const file = randomUUID();
  const objectKey = `creative/${b.id}/proofs/${file}.${EXT[u.content_type]}`;
  const thumbKey = u.kind === 'image' ? `creative/${b.id}/proofs/${file}-thumb.${EXT[u.content_type]}` : null;
  let row: Record<string, any> | undefined;
  for (let attempt = 0; !row && attempt < 3; attempt++) {
    try {
      row = (
        await sql`
          INSERT INTO creative_proofs (booking_id, number, kind, filename, content_type, size_bytes, width, height, object_key, thumb_key, thumb_size_bytes, position, uploaded_by)
          SELECT ${b.id}, n, ${u.kind}, ${u.filename}, ${u.content_type}, ${u.size}, ${u.kind === 'image' ? u.width : null}, ${u.kind === 'image' ? u.height : null},
                 ${objectKey}, ${thumbKey}, ${u.kind === 'image' ? u.thumb_size : null}, n, ${actor.userId ?? null}
          FROM (SELECT COALESCE(max(number), 0) + 1 AS n FROM creative_proofs WHERE booking_id = ${b.id}) x
          RETURNING id, number`
      )[0];
    } catch (error: any) {
      if (error?.code !== '23505' || attempt === 2) throw error;
    }
  }
  return {
    id: row!.id,
    reference: proofReference(b.reference, row!.number),
    upload: uploadUrl(objectKey, u.content_type, u.size),
    thumbUpload: thumbKey && u.kind === 'image' ? uploadUrl(thumbKey, u.content_type, u.thumb_size) : null,
  };
}

async function proofRow(bookingId: string, proofId: string): Promise<Record<string, any>> {
  const rows = await sql`SELECT * FROM creative_proofs WHERE id = ${proofId} AND booking_id = ${bookingId}`;
  if (!rows[0]) throw new BookingError('NOT_FOUND');
  return rows[0];
}

/** Is this stored image what was declared: JPEG or WebP, the right size, within the long edge */
async function imageMatches(key: string, type: string, maxEdge: number, size?: { width: number; height: number }): Promise<boolean> {
  const sharp = (await import('sharp')).default;
  const meta = await sharp(await readObject(key)).metadata();
  const format = type === 'image/webp' ? 'webp' : 'jpeg';
  if (meta.format !== format || !meta.width || !meta.height) return false;
  if (Math.max(meta.width, meta.height) > maxEdge) return false;
  return !size || (meta.width === size.width && meta.height === size.height);
}

/** Check what arrived; a proof that doesn't match is removed with its files */
export async function confirmProof(bookingId: string, proofId: string, actor: AuditActor): Promise<StaffGallery> {
  storage();
  const p = await proofRow(bookingId, proofId);
  if (p.status === 'ready') return getStaffGallery(bookingId);
  let ok = false;
  try {
    const main = await headObject(p.object_key);
    const thumb = p.thumb_key ? await headObject(p.thumb_key) : null;
    ok =
      !!main &&
      main.size === Number(p.size_bytes) &&
      main.contentType === p.content_type &&
      (p.kind === 'video'
        ? sniffVideo(await readObject(p.object_key, 16)) !== null
        : !!thumb &&
          thumb.size === Number(p.thumb_size_bytes) &&
          (await imageMatches(p.object_key, p.content_type, PREVIEW_LONG_EDGE, { width: p.width, height: p.height })) &&
          (await imageMatches(p.thumb_key, p.content_type, THUMB_LONG_EDGE)));
  } catch (error) {
    if (error instanceof MediaStorageNotConfiguredError) throw new BookingError('MEDIA_STORAGE_OFF');
    console.error('[gallery] Checking an upload failed:', error);
    ok = false;
  }
  if (!ok) {
    await sql`DELETE FROM creative_proofs WHERE id = ${p.id}`;
    await deleteObjects([p.object_key, p.thumb_key]);
    throw new BookingError('PROOF_UPLOAD_INVALID');
  }
  await sql`UPDATE creative_proofs SET status = 'ready', updated_at = now() WHERE id = ${p.id}`;
  await sql`UPDATE creative_bookings SET editing_status = 'editing', updated_at = now() WHERE id = ${bookingId} AND editing_status = 'not_started'`;
  await logAudit(actor, 'creative.proof_added', 'creative_booking', bookingId, { after: { proof: p.number, kind: p.kind } });
  return getStaffGallery(bookingId);
}

/** Hide or show a proof, or move it one place */
export async function updateProof(
  bookingId: string,
  proofId: string,
  change: { hidden?: boolean; move?: 'earlier' | 'later'; complimentary?: boolean },
  actor: AuditActor
): Promise<StaffGallery> {
  const p = await proofRow(bookingId, proofId);
  if (change.complimentary !== undefined) {
    await sql`UPDATE creative_proofs SET complimentary = ${change.complimentary}, updated_at = now() WHERE id = ${p.id}`;
    await logAudit(actor, change.complimentary ? 'creative.proof_complimentary' : 'creative.proof_not_complimentary', 'creative_booking', bookingId, { after: { proof: p.number } });
  }
  if (change.hidden !== undefined) {
    await sql`UPDATE creative_proofs SET hidden = ${change.hidden}, updated_at = now() WHERE id = ${p.id}`;
    await logAudit(actor, change.hidden ? 'creative.proof_hidden' : 'creative.proof_shown', 'creative_booking', bookingId, { after: { proof: p.number } });
  }
  if (change.move) {
    const list = (await sql`SELECT id, position FROM creative_proofs WHERE booking_id = ${bookingId} ORDER BY position, number`) as { id: string; position: number }[];
    const i = list.findIndex((r) => r.id === p.id);
    const j = change.move === 'earlier' ? i - 1 : i + 1;
    if (j >= 0 && j < list.length) {
      [list[i], list[j]] = [list[j], list[i]];
      const ids = list.map((r) => r.id);
      const positions = list.map((_, k) => k + 1);
      await sql`
        UPDATE creative_proofs p SET position = x.position, updated_at = now()
        FROM unnest(${ids}::uuid[], ${positions}::int[]) AS x(id, position) WHERE p.id = x.id`;
    }
  }
  return getStaffGallery(bookingId);
}

export async function deleteProof(bookingId: string, proofId: string, actor: AuditActor): Promise<StaffGallery> {
  const p = await proofRow(bookingId, proofId);
  await sql`DELETE FROM creative_proofs WHERE id = ${p.id}`;
  await deleteObjects([p.object_key, p.thumb_key]);
  await logAudit(actor, 'creative.proof_removed', 'creative_booking', bookingId, { before: { proof: p.number, filename: p.filename } });
  return getStaffGallery(bookingId);
}

/** Open the gallery to the customer (with a deadline), or close it */
export async function galleryAction(
  bookingId: string,
  a: { action: 'open'; selection_due_at?: string } | { action: 'close' },
  actor: AuditActor,
  now = new Date()
): Promise<StaffGallery> {
  const g = await getStaffGallery(bookingId);
  if (a.action === 'open') {
    if (g.cannotOpen) throw new BookingError('GALLERY_CANNOT_OPEN', g.cannotOpen);
    let due: Date;
    try {
      due = selectionDueAt(now, a.selection_due_at);
    } catch (error) {
      throw new BookingError('GALLERY_CANNOT_OPEN', (error as Error).message);
    }
    await sql`
      INSERT INTO creative_galleries (booking_id, status, opened_at, opened_by, selection_due_at)
      VALUES (${bookingId}, 'open', ${now.toISOString()}, ${actor.userId ?? null}, ${due.toISOString()})
      ON CONFLICT (booking_id) DO UPDATE
      SET status = 'open', opened_at = COALESCE(creative_galleries.opened_at, EXCLUDED.opened_at), opened_by = EXCLUDED.opened_by,
          selection_due_at = EXCLUDED.selection_due_at, reminded_at = NULL, lapsed_alerted_at = NULL, updated_at = now()`;
    await sql`UPDATE creative_bookings SET editing_status = 'proofs_ready', updated_at = now() WHERE id = ${bookingId} AND editing_status IN ('not_started', 'editing')`;
    await logAudit(actor, 'creative.gallery_opened', 'creative_booking', bookingId, { after: { selectionDueAt: due.toISOString() } });
  } else {
    await sql`UPDATE creative_galleries SET status = 'closed', updated_at = now() WHERE booking_id = ${bookingId} AND status = 'open'`;
    await sql`UPDATE creative_bookings SET editing_status = 'editing', updated_at = now() WHERE id = ${bookingId} AND editing_status = 'proofs_ready'`;
    await logAudit(actor, 'creative.gallery_closed', 'creative_booking', bookingId);
  }
  return getStaffGallery(bookingId);
}

/** The customer marks a favourite or comments, while the gallery is open */
export async function customerUpdateProof(
  customerId: string,
  reference: string,
  proofId: string,
  change: { favourite?: boolean; comment?: string | null; selected?: boolean }
): Promise<CustomerGallery> {
  const b = await bookingFor({ customerId, reference });
  const g = await sql`SELECT * FROM creative_galleries WHERE booking_id = ${b.id}`;
  if (g[0]?.status !== 'open') throw new BookingError('GALLERY_NOT_OPEN');
  const rows = await sql`SELECT * FROM creative_proofs WHERE id = ${proofId} AND booking_id = ${b.id} AND status = 'ready' AND NOT hidden`;
  const p = rows[0];
  if (!p) throw new BookingError('NOT_FOUND');
  if (change.selected !== undefined) {
    if (p.kind !== 'image') throw new BookingError('SELECTION_VIDEO');
    if (!customerCanChoose({ status: g[0].status, dueAt: iso(g[0].selection_due_at), submittedAt: iso(g[0].selection_submitted_at), requestStatus: null })) {
      throw new BookingError('SELECTION_CLOSED');
    }
    await sql`UPDATE creative_proofs SET selected = ${change.selected}, updated_at = now() WHERE id = ${p.id}`;
  }
  if (change.favourite !== undefined) await sql`UPDATE creative_proofs SET favourite = ${change.favourite}, updated_at = now() WHERE id = ${p.id}`;
  if (change.comment !== undefined) {
    const comment = change.comment?.trim() || null;
    if (comment !== p.comment) {
      const at = (await sql`UPDATE creative_proofs SET comment = ${comment}, comment_at = ${comment ? new Date().toISOString() : null}, updated_at = now() WHERE id = ${p.id} RETURNING comment_at`)[0]
        .comment_at;
      if (comment) {
        await notifyCreativeAdmins(
          creativeProofComment({
            bookingId: b.id,
            reference: b.reference,
            customer: [b.name, b.brand].filter(Boolean).join(', '),
            proof: proofReference(b.reference, p.number),
            comment,
            at: iso(at)!,
          })
        );
      }
    }
  }
  return (await getCustomerGallery(customerId, reference))!;
}

const customerName = (b: BookingRow) => [b.name, b.brand].filter(Boolean).join(', ');

/**
 * The customer sends their choice. Within the allowance it's simply sent;
 * beyond it, the extra photographs are priced at the cheapest mix of photo
 * add-ons and asked for as a payment (the extra editing waits for it), or
 * marked "price to confirm" when no add-on can price them.
 */
export async function submitSelection(customerId: string, reference: string, now = new Date()): Promise<CustomerGallery> {
  const b = await bookingFor({ customerId, reference });
  const g = (await sql`SELECT * FROM creative_galleries WHERE booking_id = ${b.id}`)[0];
  if (g?.status !== 'open') throw new BookingError('GALLERY_NOT_OPEN');
  const rows = await sql`SELECT * FROM creative_proofs WHERE booking_id = ${b.id}`;
  const sel = await selectionOf(b, g, rows, now);
  if (!sel.canChoose) throw new BookingError('SELECTION_CLOSED');
  if (sel.selected + sel.complimentary === 0) throw new BookingError('SELECTION_EMPTY');
  let requestId: string | null = null;
  let extraPhotos = 0;
  let extraPence = 0;
  if (sel.over > 0 && sel.estimate) {
    extraPhotos = sel.estimate.photos;
    extraPence = sel.estimate.pence;
    requestId = await createPaymentRequest(b.id, { reason: extraReason(extraPhotos), amount_pence: extraPence }, { name: `${b.name} (photo selection)` });
  }
  const priceToConfirm = sel.over > 0 && !sel.estimate;
  // Only one sending wins, even if the customer double-clicks
  const updated = await sql`
    UPDATE creative_galleries
    SET selection_submitted_at = ${now.toISOString()}, request_id = ${requestId}, extra_photos = ${extraPhotos}, extra_pence = ${extraPence},
        price_to_confirm = ${priceToConfirm}, updated_at = now()
    WHERE booking_id = ${b.id} AND selection_submitted_at IS NULL
    RETURNING booking_id`;
  if (!updated[0]) {
    if (requestId) await sql`UPDATE creative_payment_requests SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = ${requestId}`;
    throw new BookingError('SELECTION_CLOSED');
  }
  await sql`UPDATE creative_bookings SET editing_status = 'selection_submitted', updated_at = now() WHERE id = ${b.id} AND editing_status IN ('editing', 'proofs_ready')`;
  await logAudit({ name: b.name }, 'creative.selection_sent', 'creative_booking', b.id, { after: { selected: sel.selected, extraPhotos, extraPence, priceToConfirm } });
  await notifyCreativeAdmins(
    creativeSelectionSent({
      bookingId: b.id,
      reference: b.reference,
      customer: customerName(b),
      selected: sel.selected + sel.complimentary,
      extra: requestId ? `${extraReason(extraPhotos)} to pay` : priceToConfirm ? `${sel.over} beyond the allowance: price to confirm` : null,
      at: now.toISOString(),
    })
  );
  return (await getCustomerGallery(customerId, reference))!;
}

/** Undo a sending: an unpaid extra payment is cancelled, a paid one kept for good */
async function reopenSelection(bookingId: string): Promise<void> {
  const g = (await sql`SELECT * FROM creative_galleries WHERE booking_id = ${bookingId}`)[0];
  if (!g?.selection_submitted_at) return;
  const req = g.request_id ? (await sql`SELECT status FROM creative_payment_requests WHERE id = ${g.request_id}`)[0] : null;
  if (req?.status === 'open') {
    await sql`UPDATE creative_payment_requests SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = ${g.request_id} AND status = 'open'`;
  }
  const kept = req?.status === 'paid' ? g.extra_photos : 0;
  await sql`
    UPDATE creative_galleries
    SET selection_submitted_at = NULL, request_id = NULL, extra_photos = 0, extra_pence = 0, price_to_confirm = false,
        paid_extra_photos = paid_extra_photos + ${kept}, updated_at = now()
    WHERE booking_id = ${bookingId}`;
  await sql`UPDATE creative_bookings SET editing_status = 'proofs_ready', updated_at = now() WHERE id = ${bookingId} AND editing_status = 'selection_submitted'`;
}

/** The customer changes their mind while the extra payment is unpaid, before the deadline */
export async function customerReopenSelection(customerId: string, reference: string): Promise<CustomerGallery> {
  const b = await bookingFor({ customerId, reference });
  const g = (await sql`SELECT * FROM creative_galleries WHERE booking_id = ${b.id}`)[0];
  if (g?.status !== 'open') throw new BookingError('GALLERY_NOT_OPEN');
  const rows = await sql`SELECT * FROM creative_proofs WHERE booking_id = ${b.id}`;
  if (!(await selectionOf(b, g, rows)).canReopen) throw new BookingError('SELECTION_CLOSED');
  await reopenSelection(b.id);
  await logAudit({ name: b.name }, 'creative.selection_reopened_by_customer', 'creative_booking', b.id);
  return (await getCustomerGallery(customerId, reference))!;
}

/** Staff let the customer choose again (any unpaid extra payment is cancelled) */
export async function staffReopenSelection(bookingId: string, actor: AuditActor): Promise<StaffGallery> {
  await bookingFor({ bookingId });
  await reopenSelection(bookingId);
  await logAudit(actor, 'creative.selection_reopened', 'creative_booking', bookingId);
  return getStaffGallery(bookingId);
}

/** Staff set how many photographs are included (null: back to the package and add-ons) */
export async function setAllowance(bookingId: string, included: number | null, actor: AuditActor): Promise<StaffGallery> {
  await bookingFor({ bookingId });
  await sql`
    INSERT INTO creative_galleries (booking_id, allowance_override, allowance_set_by, allowance_set_at)
    VALUES (${bookingId}, ${included}, ${included === null ? null : actor.name ?? 'Staff'}, ${included === null ? null : new Date().toISOString()})
    ON CONFLICT (booking_id) DO UPDATE
    SET allowance_override = EXCLUDED.allowance_override, allowance_set_by = EXCLUDED.allowance_set_by,
        allowance_set_at = EXCLUDED.allowance_set_at, updated_at = now()`;
  await logAudit(actor, 'creative.allowance_set', 'creative_booking', bookingId, { after: { included } });
  return getStaffGallery(bookingId);
}

/** Hourly: tell the team about selections due within a day, or past their deadline, once each */
export async function checkSelectionDeadlines(now = new Date()): Promise<number> {
  const soon = new Date(now.getTime() + 86_400_000).toISOString();
  const rows = await sql`
    SELECT g.booking_id, g.selection_due_at, g.reminded_at, g.lapsed_alerted_at, b.reference, c.name, c.brand
    FROM creative_galleries g JOIN creative_bookings b ON b.id = g.booking_id JOIN creative_customers c ON c.id = b.customer_id
    WHERE g.status = 'open' AND g.selection_submitted_at IS NULL AND g.selection_due_at <= ${soon}
      AND ((g.selection_due_at > ${now.toISOString()} AND g.reminded_at IS NULL) OR (g.selection_due_at <= ${now.toISOString()} AND g.lapsed_alerted_at IS NULL))`;
  for (const r of rows) {
    const passed = new Date(r.selection_due_at).getTime() <= now.getTime();
    const claimed = passed
      ? await sql`UPDATE creative_galleries SET lapsed_alerted_at = now() WHERE booking_id = ${r.booking_id} AND lapsed_alerted_at IS NULL RETURNING 1`
      : await sql`UPDATE creative_galleries SET reminded_at = now() WHERE booking_id = ${r.booking_id} AND reminded_at IS NULL RETURNING 1`;
    if (!claimed[0]) continue;
    await notifyCreativeAdmins(
      creativeSelectionDue({ bookingId: r.booking_id, reference: r.reference, customer: [r.name, r.brand].filter(Boolean).join(', '), dueAt: iso(r.selection_due_at)!, passed })
    );
  }
  return rows.length;
}

/** Hourly: uploads never confirmed within a day are removed with their files */
export async function cleanupStaleProofUploads(now = new Date()): Promise<number> {
  const rows = await sql`
    DELETE FROM creative_proofs WHERE status = 'uploading' AND created_at < ${new Date(now.getTime() - 86_400_000).toISOString()}
    RETURNING object_key, thumb_key`;
  await deleteObjects(rows.flatMap((r: any) => [r.object_key, r.thumb_key]));
  return rows.length;
}
