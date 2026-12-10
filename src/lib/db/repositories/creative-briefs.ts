/**
 * VersaTalent Creative, step 4a (migration 055): creative briefs.
 *
 * The customer edits a working copy (creative_briefs.content) while the brief
 * is open: before the day's brief deadline, or while staff have unlocked it.
 * Sending it adds a numbered version that staff approve or send back; versions
 * are never edited, so the approved one stays what the team works from until
 * a newer one is approved. Reference files live in the private document store.
 *
 * creative_briefs.status describes the working copy:
 *   draft              changes not sent yet
 *   submitted          the latest version is waiting for a decision
 *   changes_requested  the team sent the latest version back
 *   approved           the latest version is approved and unchanged since
 */
import { randomUUID } from 'node:crypto';
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { BookingError } from './creative-bookings';
import { deleteDocumentFiles, readDocumentFile, saveDocumentFile } from '../../services/document-storage';
import { notifyCreativeAdmins } from '../../notifications/notify';
import { creativeBriefChangeRequested, creativeBriefMissing, creativeBriefSubmitted } from '../../notifications/team-messages';
import {
  MAX_BRIEF_FILES,
  MAX_BRIEF_FILE_BYTES,
  briefChanges,
  briefContent,
  briefFromBooking,
  briefOpen,
  briefReady,
  sniffBriefFile,
  type BriefContent,
  type BriefKey,
} from '../../creative/brief';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actorId = (actor: AuditActor) => (actor.userId && UUID.test(actor.userId) ? actor.userId : null);
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export type BriefStatus = 'missing' | 'draft' | 'submitted' | 'changes_requested' | 'approved';

export interface BriefVersion {
  version: number;
  content: BriefContent;
  submittedAt: string;
  decision: 'approved' | 'changes_requested' | null;
  decisionComment: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
}

export interface BriefFile {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  caption: string | null;
  byCustomer: boolean;
  createdAt: string;
}

export interface BriefView {
  bookingId: string;
  reference: string;
  /** Only reserved and postponed bookings have a brief */
  available: boolean;
  status: BriefStatus;
  dueAt: string;
  unlockedUntil: string | null;
  /** The customer can edit now */
  open: boolean;
  content: BriefContent;
  staffComment: string | null;
  changeRequest: string | null;
  changeRequestedAt: string | null;
  approved: BriefVersion | null;
  /** Fields changed since the approved version (empty when nothing's approved) */
  changedSinceApproved: BriefKey[];
  versions: BriefVersion[];
  files: BriefFile[];
}

interface BookingRow {
  id: string;
  reference: string;
  reservation_status: string;
  details: Record<string, unknown> | null;
  customer_id: string;
  name: string;
  brand: string | null;
  due_at: string;
}

async function bookingFor(where: { customerId: string; reference: string } | { bookingId: string }): Promise<BookingRow> {
  const rows =
    'bookingId' in where
      ? await sql`
          SELECT b.id, b.reference, b.reservation_status, b.details, b.customer_id, c.name, c.brand, creative_brief_due(b.id) AS due_at
          FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id
          WHERE b.id = ${where.bookingId}
        `
      : await sql`
          SELECT b.id, b.reference, b.reservation_status, b.details, b.customer_id, c.name, c.brand, creative_brief_due(b.id) AS due_at
          FROM creative_bookings b JOIN creative_customers c ON c.id = b.customer_id
          WHERE b.reference = ${where.reference} AND b.customer_id = ${where.customerId}
        `;
  if (!rows[0]) throw new BookingError('NOT_FOUND');
  return rows[0] as BookingRow;
}

const customerName = (b: BookingRow) => [b.name, b.brand].filter(Boolean).join(', ');
const isAvailable = (b: BookingRow) => b.reservation_status === 'reserved' || b.reservation_status === 'postponed';

async function view(b: BookingRow, now = new Date()): Promise<BriefView> {
  const [briefRows, versionRows, fileRows] = await Promise.all([
    sql`SELECT * FROM creative_briefs WHERE booking_id = ${b.id}`,
    sql`SELECT * FROM creative_brief_versions WHERE booking_id = ${b.id} ORDER BY version DESC`,
    sql`SELECT id, filename, content_type, size_bytes, caption, uploaded_by_customer, created_at FROM creative_brief_files WHERE booking_id = ${b.id} ORDER BY created_at`,
  ]);
  const r = briefRows[0];
  const versions: BriefVersion[] = versionRows.map((v) => ({
    version: v.version,
    content: briefContent(v.content),
    submittedAt: iso(v.submitted_at)!,
    decision: v.decision,
    decisionComment: v.decision_comment,
    decidedAt: iso(v.decided_at),
    decidedBy: v.decided_by_name,
  }));
  const approved = versions.find((v) => v.decision === 'approved') ?? null;
  const content = r ? briefContent(r.content) : briefFromBooking(b.details ?? {});
  const dueAt = iso(b.due_at)!;
  const unlockedUntil = iso(r?.unlocked_until);
  return {
    bookingId: b.id,
    reference: b.reference,
    available: isAvailable(b),
    status: r ? r.status : 'missing',
    dueAt,
    unlockedUntil,
    open: isAvailable(b) && briefOpen({ dueAt, unlockedUntil, now }),
    content,
    staffComment: r?.staff_comment ?? null,
    changeRequest: r?.change_request ?? null,
    changeRequestedAt: iso(r?.change_requested_at),
    approved,
    changedSinceApproved: approved ? briefChanges(approved.content, content) : [],
    versions,
    files: fileRows.map((f) => ({
      id: f.id,
      filename: f.filename,
      contentType: f.content_type,
      sizeBytes: f.size_bytes,
      caption: f.caption,
      byCustomer: f.uploaded_by_customer,
      createdAt: iso(f.created_at)!,
    })),
  };
}

/** The customer's view: staff names are left out */
export async function getCustomerBrief(customerId: string, reference: string): Promise<BriefView | null> {
  try {
    const v = await view(await bookingFor({ customerId, reference }));
    return { ...v, versions: v.versions.map((x) => ({ ...x, decidedBy: null })), approved: v.approved && { ...v.approved, decidedBy: null } };
  } catch (error) {
    if (error instanceof BookingError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

export async function getAdminBrief(bookingId: string): Promise<BriefView> {
  return view(await bookingFor({ bookingId }));
}

/** Throws unless the customer may change the brief now */
async function openForCustomer(customerId: string, reference: string): Promise<BookingRow> {
  const b = await bookingFor({ customerId, reference });
  if (!isAvailable(b)) throw new BookingError('BRIEF_UNAVAILABLE');
  const rows = await sql`SELECT unlocked_until FROM creative_briefs WHERE booking_id = ${b.id}`;
  if (!briefOpen({ dueAt: iso(b.due_at)!, unlockedUntil: iso(rows[0]?.unlocked_until) })) throw new BookingError('BRIEF_LOCKED');
  return b;
}

/** Save the working copy. Any change makes it a draft again (not sent). */
export async function saveBriefDraft(customerId: string, reference: string, content: BriefContent): Promise<BriefView> {
  const b = await openForCustomer(customerId, reference);
  await sql`
    INSERT INTO creative_briefs (booking_id, content, status) VALUES (${b.id}, ${JSON.stringify(content)}::jsonb, 'draft')
    ON CONFLICT (booking_id) DO UPDATE SET
      status = CASE WHEN creative_briefs.content = EXCLUDED.content THEN creative_briefs.status ELSE 'draft' END,
      content = EXCLUDED.content,
      updated_at = now()
  `;
  return view(b);
}

/** Save and send: adds the next version for the team to review */
export async function submitBrief(customerId: string, reference: string, content: BriefContent): Promise<BriefView> {
  if (!briefReady(content)) throw new BookingError('BRIEF_EMPTY');
  const b = await openForCustomer(customerId, reference);
  const latest = (await sql`SELECT content, decision FROM creative_brief_versions WHERE booking_id = ${b.id} ORDER BY version DESC LIMIT 1`)[0];
  if (latest && latest.decision !== 'changes_requested' && briefChanges(briefContent(latest.content), content).length === 0) {
    throw new BookingError('INVALID_STATUS', 'Nothing has changed since you last sent your brief');
  }
  const json = JSON.stringify(content);
  const [, inserted] = await sql.transaction([
    sql`
      INSERT INTO creative_briefs (booking_id, content, status, submitted_at) VALUES (${b.id}, ${json}::jsonb, 'submitted', now())
      ON CONFLICT (booking_id) DO UPDATE SET content = EXCLUDED.content, status = 'submitted', submitted_at = now(), updated_at = now()
    `,
    sql`
      INSERT INTO creative_brief_versions (booking_id, version, content)
      SELECT ${b.id}, COALESCE(MAX(version), 0) + 1, ${json}::jsonb FROM creative_brief_versions WHERE booking_id = ${b.id}
      RETURNING version
    `,
  ]);
  const version = (inserted as { version: number }[])[0].version;
  await logAudit({ name: `Customer: ${b.reference}` }, 'creative_brief_submitted', 'creative_booking', b.id, { after: { version } });
  await notifyCreativeAdmins(creativeBriefSubmitted({ bookingId: b.id, reference: b.reference, customer: customerName(b), version }));
  await sql`UPDATE creative_brief_versions SET announced_at = now() WHERE booking_id = ${b.id} AND version = ${version}`;
  return view(b);
}

/** After the deadline: ask the team for a change (they can unlock the brief) */
export async function requestBriefChange(customerId: string, reference: string, message: string): Promise<BriefView> {
  const b = await bookingFor({ customerId, reference });
  if (!isAvailable(b)) throw new BookingError('BRIEF_UNAVAILABLE');
  const rows = await sql`
    INSERT INTO creative_briefs (booking_id, content, status, change_request, change_requested_at)
    VALUES (${b.id}, ${JSON.stringify(briefFromBooking(b.details ?? {}))}::jsonb, 'draft', ${message}, now())
    ON CONFLICT (booking_id) DO UPDATE SET change_request = EXCLUDED.change_request, change_requested_at = now(), updated_at = now()
    RETURNING change_requested_at
  `;
  await logAudit({ name: `Customer: ${b.reference}` }, 'creative_brief_change_requested', 'creative_booking', b.id, { after: { message } });
  await notifyCreativeAdmins(creativeBriefChangeRequested({ bookingId: b.id, reference: b.reference, customer: customerName(b), at: iso(rows[0].change_requested_at)! }));
  return view(b);
}

/** Staff decide on the latest version that is waiting */
export async function decideBrief(bookingId: string, approve: boolean, comment: string | null, actor: AuditActor): Promise<BriefView> {
  const b = await bookingFor({ bookingId });
  const decision = approve ? 'approved' : 'changes_requested';
  const rows = await sql`
    UPDATE creative_brief_versions SET decision = ${decision}, decision_comment = ${comment}, decided_at = now(),
      decided_by = ${actorId(actor)}, decided_by_name = ${actor.name ?? null}
    WHERE booking_id = ${bookingId} AND decision IS NULL
      AND version = (SELECT MAX(version) FROM creative_brief_versions WHERE booking_id = ${bookingId})
    RETURNING version
  `;
  if (!rows[0]) throw new BookingError('BRIEF_NOTHING_TO_REVIEW');
  // Earlier versions nobody decided on are left as they were (superseded)
  await sql`
    UPDATE creative_briefs SET staff_comment = ${comment},
      status = CASE WHEN status = 'submitted' THEN ${decision} ELSE status END,
      approved_at = CASE WHEN ${approve} THEN now() ELSE approved_at END,
      updated_at = now()
    WHERE booking_id = ${bookingId}
  `;
  await logAudit(actor, approve ? 'creative_brief_approved' : 'creative_brief_changes_requested', 'creative_booking', bookingId, {
    after: { version: rows[0].version, comment },
  });
  return view(b);
}

/** Staff let the customer edit after the deadline until a time (null locks it again) */
export async function unlockBrief(bookingId: string, until: string | null, actor: AuditActor): Promise<BriefView> {
  const b = await bookingFor({ bookingId });
  if (until && new Date(until).getTime() <= Date.now()) throw new BookingError('INVALID_STATUS', 'Choose a time in the future');
  await sql`
    INSERT INTO creative_briefs (booking_id, content, status, unlocked_until)
    VALUES (${bookingId}, ${JSON.stringify(briefFromBooking(b.details ?? {}))}::jsonb, 'draft', ${until})
    ON CONFLICT (booking_id) DO UPDATE SET unlocked_until = EXCLUDED.unlocked_until,
      change_request = CASE WHEN EXCLUDED.unlocked_until IS NULL THEN creative_briefs.change_request ELSE NULL END,
      change_requested_at = CASE WHEN EXCLUDED.unlocked_until IS NULL THEN creative_briefs.change_requested_at ELSE NULL END,
      updated_at = now()
  `;
  await logAudit(actor, until ? 'creative_brief_unlocked' : 'creative_brief_locked', 'creative_booking', bookingId, { after: { until } });
  return view(b);
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export async function addBriefFile(
  who: { customerId: string; reference: string } | { bookingId: string; actor: AuditActor },
  file: { filename: string; bytes: ArrayBuffer; caption: string | null }
): Promise<BriefFile> {
  const b = 'customerId' in who ? await openForCustomer(who.customerId, who.reference) : await bookingFor({ bookingId: who.bookingId });
  if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_BRIEF_FILE_BYTES) throw new BookingError('FILE_TOO_BIG');
  const type = sniffBriefFile(new Uint8Array(file.bytes.slice(0, 16)));
  if (!type) throw new BookingError('FILE_TYPE');
  const filename = file.filename.replace(/[\\/\r\n"]/g, '_').trim().slice(0, 200) || 'reference';
  const key = `creative-brief-${b.id}-${randomUUID()}`;
  await saveDocumentFile(key, file.bytes);
  const byCustomer = 'customerId' in who;
  const userId = 'actor' in who ? actorId(who.actor) : null;
  let rows;
  try {
    // The count and the insert in one statement, so two uploads at once can't pass 10
    rows = await sql`
      INSERT INTO creative_brief_files (booking_id, filename, content_type, size_bytes, blob_key, caption, uploaded_by_customer, uploaded_by)
      SELECT ${b.id}, ${filename}, ${type}, ${file.bytes.byteLength}, ${key}, ${file.caption}, ${byCustomer}, ${userId}
      WHERE (SELECT count(*) FROM creative_brief_files WHERE booking_id = ${b.id}) < ${MAX_BRIEF_FILES}
      RETURNING id, filename, content_type, size_bytes, caption, uploaded_by_customer, created_at
    `;
  } catch (error) {
    await deleteDocumentFiles([key]);
    throw error;
  }
  if (!rows[0]) {
    await deleteDocumentFiles([key]);
    throw new BookingError('FILE_LIMIT');
  }
  const f = rows[0];
  return { id: f.id, filename: f.filename, contentType: f.content_type, sizeBytes: f.size_bytes, caption: f.caption, byCustomer: f.uploaded_by_customer, createdAt: iso(f.created_at)! };
}

/** Customers remove their own uploads while the brief is open; staff remove any */
export async function removeBriefFile(who: { customerId: string; reference: string } | { bookingId: string; actor: AuditActor }, fileId: string): Promise<void> {
  const b = 'customerId' in who ? await openForCustomer(who.customerId, who.reference) : await bookingFor({ bookingId: who.bookingId });
  const rows = 'customerId' in who
    ? await sql`DELETE FROM creative_brief_files WHERE id = ${fileId} AND booking_id = ${b.id} AND uploaded_by_customer RETURNING blob_key`
    : await sql`DELETE FROM creative_brief_files WHERE id = ${fileId} AND booking_id = ${b.id} RETURNING blob_key`;
  if (!rows[0]) throw new BookingError('NOT_FOUND', 'File not found');
  await deleteDocumentFiles([rows[0].blob_key]);
  if ('actor' in who) await logAudit(who.actor, 'creative_brief_file_removed', 'creative_booking', b.id, { after: { file_id: fileId } });
}

/** A file and whose booking it belongs to, for the download route to check */
export async function readBriefFile(fileId: string): Promise<{ customerId: string; filename: string; contentType: string; data: ArrayBuffer } | null> {
  const rows = await sql`
    SELECT f.blob_key, f.filename, f.content_type, b.customer_id
    FROM creative_brief_files f JOIN creative_bookings b ON b.id = f.booking_id WHERE f.id = ${fileId}
  `;
  if (!rows[0]) return null;
  const data = await readDocumentFile(rows[0].blob_key);
  return data ? { customerId: rows[0].customer_id, filename: rows[0].filename, contentType: rows[0].content_type, data } : null;
}

// ---------------------------------------------------------------------------
// Summaries and the hourly check
// ---------------------------------------------------------------------------

/** Brief state per live booking on a day */
export async function dayBriefSummary(dayId: string): Promise<{ approved: number; toReview: number; missing: number; changes: number }> {
  const rows = await sql`
    SELECT
      count(*) FILTER (WHERE br.status = 'approved')::int AS approved,
      count(*) FILTER (WHERE br.status = 'submitted')::int AS to_review,
      count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM creative_brief_versions v WHERE v.booking_id = b.id))::int AS missing,
      count(*) FILTER (WHERE br.status IN ('changes_requested', 'draft') AND EXISTS (SELECT 1 FROM creative_brief_versions v WHERE v.booking_id = b.id))::int AS changes
    FROM creative_bookings b LEFT JOIN creative_briefs br ON br.booking_id = b.id
    WHERE b.day_id = ${dayId} AND b.reservation_status = 'reserved'
  `.catch(() => [{ approved: 0, to_review: 0, missing: 0, changes: 0 }]);
  const r = rows[0];
  return { approved: r.approved, toReview: r.to_review, missing: r.missing, changes: r.changes };
}

/** Tell the team about briefs not sent within 3 days of their deadline (once each) */
export async function checkMissingBriefs(now = new Date()): Promise<number> {
  const rows = await sql`
    SELECT b.id, b.reference, c.name, c.brand, creative_brief_due(b.id) AS due_at
    FROM creative_bookings b
    JOIN creative_customers c ON c.id = b.customer_id
    JOIN creative_production_days d ON d.id = b.day_id
    WHERE b.reservation_status = 'reserved' AND d.status IN ('open', 'confirmed', 'closed')
      AND NOT EXISTS (SELECT 1 FROM creative_brief_versions v WHERE v.booking_id = b.id)
      AND creative_brief_due(b.id) > ${now.toISOString()}
      AND creative_brief_due(b.id) <= ${new Date(now.getTime() + 3 * 86_400_000).toISOString()}
  `;
  for (const r of rows) {
    await notifyCreativeAdmins(
      creativeBriefMissing({ bookingId: r.id, reference: r.reference, customer: [r.name, r.brand].filter(Boolean).join(', '), dueAt: iso(r.due_at)! })
    );
  }
  return rows.length;
}
