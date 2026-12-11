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
import { creativeProofComment } from '../../notifications/team-messages';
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
  proofs: StaffProof[];
}

export interface CustomerGallery extends GalleryInfo {
  reference: string;
  proofs: Proof[];
}

interface BookingRow {
  id: string;
  reference: string;
  reservation_status: string;
  editing_status: EditingStatus;
  day_status: string;
  name: string;
  email: string;
  brand: string | null;
}

async function bookingFor(where: { bookingId: string } | { customerId: string; reference: string }): Promise<BookingRow> {
  const rows =
    'bookingId' in where
      ? await sql`
          SELECT b.id, b.reference, b.reservation_status, b.editing_status, d.status AS day_status, c.name, c.email, c.brand
          FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id JOIN creative_production_days d ON d.id = b.day_id
          WHERE b.id = ${where.bookingId}`
      : await sql`
          SELECT b.id, b.reference, b.reservation_status, b.editing_status, d.status AS day_status, c.name, c.email, c.brand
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
  return { ...galleryInfo(g[0]), reference: b.reference, proofs: rows.map((r: any) => proofOf(r, b.reference)) };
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
export async function updateProof(bookingId: string, proofId: string, change: { hidden?: boolean; move?: 'earlier' | 'later' }, actor: AuditActor): Promise<StaffGallery> {
  const p = await proofRow(bookingId, proofId);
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
          selection_due_at = EXCLUDED.selection_due_at, updated_at = now()`;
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
  change: { favourite?: boolean; comment?: string | null }
): Promise<CustomerGallery> {
  const b = await bookingFor({ customerId, reference });
  const g = await sql`SELECT status FROM creative_galleries WHERE booking_id = ${b.id}`;
  if (g[0]?.status !== 'open') throw new BookingError('GALLERY_NOT_OPEN');
  const rows = await sql`SELECT * FROM creative_proofs WHERE id = ${proofId} AND booking_id = ${b.id} AND status = 'ready' AND NOT hidden`;
  const p = rows[0];
  if (!p) throw new BookingError('NOT_FOUND');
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

/** Hourly: uploads never confirmed within a day are removed with their files */
export async function cleanupStaleProofUploads(now = new Date()): Promise<number> {
  const rows = await sql`
    DELETE FROM creative_proofs WHERE status = 'uploading' AND created_at < ${new Date(now.getTime() - 86_400_000).toISOString()}
    RETURNING object_key, thumb_key`;
  await deleteObjects(rows.flatMap((r: any) => [r.object_key, r.thumb_key]));
  return rows.length;
}
