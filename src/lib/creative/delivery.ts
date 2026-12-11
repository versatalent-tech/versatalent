/**
 * Final delivery (step 5c): what can be uploaded, recognising files, and
 * when a set may be released. No database or framework imports.
 */
import { z } from 'zod';

export const FINAL_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/tiff', 'image/webp'] as const;
export const FINAL_VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
export const FINAL_IMAGE_MAX_BYTES = 200 * 1024 * 1024;
/** R2 accepts single uploads up to about 5 GiB */
export const FINAL_VIDEO_MAX_BYTES = 5_000_000_000;
export const MAX_FINALS = 500;

export const FINAL_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/tiff': 'tif',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

const uuid = z.string().uuid();

export const finalUploadSchema = z
  .object({
    filename: z.string().trim().min(1).max(200),
    content_type: z.enum([...FINAL_IMAGE_TYPES, ...FINAL_VIDEO_TYPES]),
    size: z.number().int().min(1),
    proof_id: uuid.nullable().optional(),
    replaces_id: uuid.nullable().optional(),
  })
  .refine((v) => v.size <= (v.content_type.startsWith('image/') ? FINAL_IMAGE_MAX_BYTES : FINAL_VIDEO_MAX_BYTES), {
    message: 'Photos can be up to 200 MB and videos up to 5 GB',
    path: ['size'],
  });
export type FinalUpload = z.infer<typeof finalUploadSchema>;

export const finalPatchSchema = z.object({ proof_id: uuid.nullable() });
export const deliveryActionSchema = z.object({ action: z.enum(['request_review', 'approve']) });
export const revisionRequestSchema = z.object({
  comment: z.string().trim().min(3, 'Tell us what you’d like changed').max(2000, 'Up to 2,000 characters'),
  final_id: uuid.nullable().optional(),
});
export const revisionAnswerSchema = z.object({ answer: z.string().trim().min(1, 'Write a reply').max(2000) });

/** What the first bytes say the file is (null: not one we accept) */
export function sniffFinal(head: Uint8Array): (typeof FINAL_IMAGE_TYPES)[number] | 'video' | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, j) => head[i + j] === b);
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0x49, 0x49, 0x2a, 0x00) || at(0, 0x4d, 0x4d, 0x00, 0x2a)) return 'image/tiff';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (head.length >= 12 && at(4, 0x66, 0x74, 0x79, 0x70)) return 'video'; // ftyp: MP4 and MOV
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return 'video'; // WebM
  return null;
}

/** Does what arrived match what was declared */
export function finalMatches(declared: string, head: Uint8Array): boolean {
  const seen = sniffFinal(head);
  if (!seen) return false;
  return declared.startsWith('video/') ? seen === 'video' : seen === declared;
}

/** The proof number named in a file, e.g. "VTC-2QV4RQ-003 edit.tif" → 3 for booking VTC-2QV4RQ */
export function matchProofNumber(filename: string, bookingReference: string): number | null {
  const ref = bookingReference.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`${ref}[-_ ]?(\\d{3,4})(?!\\d)`, 'i').exec(filename);
  return m ? Number(m[1]) : null;
}

/** Why the set can't be released yet (null: it can) */
export function deliveryBlocked(b: { readyUnapproved: number; paymentStatus: string; selectionState: string | null; dayCompleted: boolean }): string | null {
  if (b.readyUnapproved === 0) return 'There are no new files to approve';
  if (!b.dayCompleted) return 'The production day isn’t marked completed yet';
  // A partial refund (say, an add-on taken off) still leaves the booking settled
  if (b.paymentStatus !== 'paid' && b.paymentStatus !== 'partially_refunded') return 'The booking isn’t paid in full yet';
  if (b.selectionState === 'awaiting_payment') return 'The extra edits aren’t paid yet';
  if (b.selectionState === 'price_to_confirm') return 'The price for the extra edits hasn’t been agreed yet';
  return null;
}

/** A safe name inside a ZIP or a download: no folders, no control characters */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const clean = base.replace(/[\u0000-\u001f\u007f"<>:|?*]/g, '_').trim();
  return clean.slice(0, 200) || 'file';
}
