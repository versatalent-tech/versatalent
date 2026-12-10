/**
 * Creative briefs (step 4a): the fields, the open-or-locked rule, what changed
 * between versions, and checking an uploaded file by its content.
 * No database or framework imports, so it's unit-testable.
 */
import { z } from 'zod';

const field = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .optional()
    .transform((v) => v ?? '');

export const BRIEF_FIELDS = [
  { key: 'objectives', label: 'What the content is for', hint: 'Launch, campaign, website, social… what should it achieve?', max: 3000, rows: 4 },
  { key: 'style', label: 'Style and mood', hint: 'Lighting, colours, poses, energy. Name brands or shoots you like.', max: 3000, rows: 4 },
  { key: 'shot_list', label: 'Shot list', hint: 'The shots you want, one per line: full length, detail, flat lay, movement…', max: 5000, rows: 6 },
  { key: 'must_haves', label: 'Must-have shots', hint: 'The few you can’t do without.', max: 2000, rows: 3 },
  { key: 'products', label: 'Products or outfits, in order', hint: 'One per line, in the order you’d like them shot.', max: 4000, rows: 5 },
  { key: 'usage', label: 'Where it will be used, and for how long', hint: 'Website, Instagram, ads, print… and the period.', max: 2000, rows: 3 },
  { key: 'audience', label: 'Who it’s for', hint: 'Your customers, in a sentence or two.', max: 2000, rows: 2 },
  { key: 'dos_donts', label: 'Dos and don’ts', hint: 'Anything to avoid, logos to show or hide, sensitivities.', max: 2000, rows: 3 },
  { key: 'links', label: 'Links', hint: 'Mood boards, Pinterest, past shoots. One per line.', max: 3000, rows: 3 },
  { key: 'notes', label: 'Anything else', hint: '', max: 3000, rows: 3 },
] as const;

export type BriefKey = (typeof BRIEF_FIELDS)[number]['key'];
export type BriefContent = Record<BriefKey, string>;

export const briefContentSchema = z.object(
  Object.fromEntries(BRIEF_FIELDS.map((f) => [f.key, field(f.max)])) as Record<BriefKey, ReturnType<typeof field>>
);

export const emptyBrief = (): BriefContent => Object.fromEntries(BRIEF_FIELDS.map((f) => [f.key, ''])) as BriefContent;

/** Whatever was given at booking, as a starting point */
export function briefFromBooking(details: Record<string, unknown>): BriefContent {
  const t = (k: string) => (typeof details[k] === 'string' ? (details[k] as string).trim() : '');
  const b = emptyBrief();
  b.objectives = t('objectives');
  b.style = [t('aesthetic'), t('preferences')].filter(Boolean).join('\n\n');
  b.usage = [t('usage'), t('formats') && `Formats: ${t('formats')}`].filter(Boolean).join('\n');
  b.audience = t('audience');
  b.links = [t('references'), t('website'), t('socials')].filter(Boolean).join('\n');
  return b;
}

/** Normalise stored content (old rows, missing keys) */
export function briefContent(raw: unknown): BriefContent {
  const b = emptyBrief();
  if (raw && typeof raw === 'object') {
    for (const f of BRIEF_FIELDS) {
      const v = (raw as Record<string, unknown>)[f.key];
      if (typeof v === 'string') b[f.key] = v;
    }
  }
  return b;
}

/** Enough to be worth reviewing */
export const briefReady = (b: BriefContent) => b.objectives.trim().length > 0 && b.shot_list.trim().length > 0;

/** The fields that differ between two versions */
export function briefChanges(from: BriefContent | null, to: BriefContent): BriefKey[] {
  if (!from) return [];
  return BRIEF_FIELDS.filter((f) => from[f.key].trim() !== to[f.key].trim()).map((f) => f.key);
}

/** Customers can edit before the deadline, or while staff have unlocked it */
export function briefOpen(o: { dueAt: string; unlockedUntil: string | null; now?: Date }): boolean {
  const now = (o.now ?? new Date()).getTime();
  return now < new Date(o.dueAt).getTime() || (!!o.unlockedUntil && now < new Date(o.unlockedUntil).getTime());
}

export const MAX_BRIEF_FILES = 10;
export const MAX_BRIEF_FILE_BYTES = 5 * 1024 * 1024;

/** The real type of an upload, from its first bytes; null if it isn't one we take */
export function sniffBriefFile(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' | null {
  const at = (i: number, ...v: number[]) => v.every((b, j) => bytes[i + j] === b);
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf';
  return null;
}

export const BRIEF_STATUS_LABELS: Record<string, string> = {
  missing: 'Not started',
  draft: 'Draft, not sent',
  submitted: 'Sent, waiting for review',
  changes_requested: 'Changes asked for',
  approved: 'Approved',
};
