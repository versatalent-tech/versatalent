/**
 * Proof galleries (step 5a): references, upload limits and the rules for
 * opening a gallery. No database or framework imports.
 */
import { z } from 'zod';

export const EDITING_STATUSES = ['not_started', 'editing', 'proofs_ready', 'selection_submitted', 'final_review', 'delivered'] as const;
export type EditingStatus = (typeof EDITING_STATUSES)[number];

export const EDITING_STATUS_LABELS: Record<EditingStatus, string> = {
  not_started: 'Not started',
  editing: 'Editing in progress',
  proofs_ready: 'Proof gallery available',
  selection_submitted: 'Selection received',
  final_review: 'Final quality review',
  delivered: 'Content delivered',
};

export type GalleryStatus = 'draft' | 'open' | 'closed';

/** Days a customer has to choose once the gallery opens (decided 11 Dec 2026) */
export const SELECTION_DAYS = 7;

/** Image previews are made in the editor's browser: long edge and size limits */
export const PREVIEW_LONG_EDGE = 2000;
export const THUMB_LONG_EDGE = 600;
export const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
export const THUMB_MAX_BYTES = 512 * 1024;
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024;
export const MAX_PROOFS = 500;

export const IMAGE_TYPES = ['image/jpeg', 'image/webp'] as const;
export const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;

/** VTC-ABC123 and 7 → VTC-ABC123-007 */
export function proofReference(bookingReference: string, number: number): string {
  return `${bookingReference}-${String(number).padStart(3, '0')}`;
}

const filename = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .transform((s) => s.replace(/[\\/\u0000-\u001f]/g, '_'));

export const proofUploadSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('image'),
    filename,
    content_type: z.enum(IMAGE_TYPES),
    size: z.number().int().min(1).max(IMAGE_MAX_BYTES, 'Image previews can be up to 3 MB'),
    width: z.number().int().min(1).max(PREVIEW_LONG_EDGE),
    height: z.number().int().min(1).max(PREVIEW_LONG_EDGE),
    thumb_size: z.number().int().min(1).max(THUMB_MAX_BYTES),
  }),
  z.object({
    kind: z.literal('video'),
    filename,
    content_type: z.enum(VIDEO_TYPES, 'Videos must be MP4, MOV or WebM'),
    size: z.number().int().min(1).max(VIDEO_MAX_BYTES, 'Video previews can be up to 500 MB'),
  }),
]);
export type ProofUpload = z.output<typeof proofUploadSchema>;

export const galleryActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('open'), selection_due_at: z.iso.datetime({ offset: true }).optional() }),
  z.object({ action: z.literal('close') }),
  z.object({ action: z.literal('reopen_selection') }),
  z.object({ action: z.literal('allowance'), included: z.number().int().min(0).max(9999).nullable() }),
]);

export const proofStaffPatchSchema = z
  .object({ hidden: z.boolean().optional(), move: z.enum(['earlier', 'later']).optional(), complimentary: z.boolean().optional() })
  .refine((v) => v.hidden !== undefined || v.move !== undefined || v.complimentary !== undefined, 'Nothing to change');

export const proofCustomerPatchSchema = z
  .object({
    favourite: z.boolean().optional(),
    comment: z.string().trim().max(1000, 'Comments can be up to 1,000 characters').nullable().optional(),
    selected: z.boolean().optional(),
  })
  .refine((v) => v.favourite !== undefined || v.comment !== undefined || v.selected !== undefined, 'Nothing to change');

export const selectionActionSchema = z.object({ action: z.enum(['send', 'change']) });

/** Why a gallery can't open yet, or null when it can */
export function cannotOpen(g: { dayCompleted: boolean; reservationStatus: string; visibleReady: number }): string | null {
  if (g.reservationStatus !== 'reserved') return 'Only a reserved booking can have a proof gallery';
  if (!g.dayCompleted) return 'Mark the production completed before opening the proofs';
  if (g.visibleReady === 0) return 'Add at least one proof the customer can see';
  return null;
}

/** The deadline: 7 days from opening unless staff chose one, which must be in the future */
export function selectionDueAt(now: Date, chosen?: string): Date {
  if (!chosen) return new Date(now.getTime() + SELECTION_DAYS * 86_400_000);
  const d = new Date(chosen);
  if (!(d.getTime() > now.getTime())) throw new RangeError('The selection deadline must be in the future');
  return d;
}

/** Recognise a video by its first bytes: MP4/MOV ("ftyp" box) or WebM (EBML) */
export function sniffVideo(head: Uint8Array): 'mp4' | 'webm' | null {
  if (head.length >= 12 && String.fromCharCode(head[4], head[5], head[6], head[7]) === 'ftyp') return 'mp4';
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'webm';
  return null;
}
