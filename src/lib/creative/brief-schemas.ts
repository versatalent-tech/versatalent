import { z } from 'zod';
import { briefContentSchema } from './brief';

export const briefSaveSchema = z.object({ content: briefContentSchema });
export const briefChangeRequestSchema = z.object({
  message: z.string().trim().min(5, 'Say what you’d like to change').max(2000, 'Keep it under 2000 characters'),
});
export const briefDecisionSchema = z
  .object({ approve: z.boolean(), comment: z.string().trim().max(2000).nullable().optional() })
  .refine((d) => d.approve || (d.comment && d.comment.length >= 3), { message: 'Say what needs changing', path: ['comment'] });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time');
export const briefUnlockSchema = z.union([
  z.object({ lock: z.literal(true) }),
  z.object({ until_date: date, until_time: time }),
]);
