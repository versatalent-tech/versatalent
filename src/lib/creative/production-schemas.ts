import { z } from 'zod';

/** Bodies for the 3d staff actions on a booking (amounts in pence) */
const reference = z.string().trim().min(2, 'Enter the reference').max(120);
const pence = z.number().int().min(1, 'Enter an amount').max(10_000_000);
const londonDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
const londonTime = z.string().regex(/^\d{2}:\d{2}$/, 'Choose a time');

export const cancelSchema = z.object({ reason: z.string().trim().min(3, 'Say why the booking is cancelled').max(500) });
export const refundSchema = z.object({
  amount_pence: pence,
  reference,
  reason: z.string().trim().min(3, 'Say why it was refunded').max(500),
});
export const manualPaymentSchema = z.object({ amount_pence: pence, reference, note: z.string().trim().max(500).nullable().optional() });
export const offerSchema = z.object({
  slot_id: z.string().uuid('Choose a session'),
  reply_by_date: londonDate,
  reply_by_time: londonTime,
  note: z.string().trim().max(500).nullable().optional(),
});
export const offerExtendSchema = z.object({ reply_by_date: londonDate, reply_by_time: londonTime });
export const offerAnswerSchema = z.object({ accept: z.boolean() });
