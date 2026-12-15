import { NextRequest, NextResponse } from 'next/server';
import {
  POSITIVE_INTENTS,
  STOP_INTENTS,
  emailApprovedSchema,
  meetingBookedSchema,
  replyReceivedSchema,
  sellbirdEventSchema,
  sellbirdSecret,
  verifySellbirdSignature,
} from '@/lib/integrations/sellbird';
import { recordApprovedEmail, recordMeeting, recordReply } from '@/lib/db/repositories/sellbird-sync';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 256 * 1024;

/**
 * POST /api/webhooks/sellbird
 * Sellbird (outreach, run on the agency's computer) reports what happens to
 * the brands and agencies it emails, and the CRM follows:
 *
 * - email.approved   an email you approved is going out: client, contact and a
 *                    Lead deal (source Outreach), with the email logged
 * - reply.received   their reply is logged; a yes moves the deal to Qualified,
 *                    a no marks the contact do-not-contact
 * - meeting.booked   Qualified, plus a CRM meeting when the time is known
 * - anything else    acknowledged and ignored (test.ping, lead.created, ...)
 *
 * Signed with SELLBIRD_WEBHOOK_SECRET (Sellbird-Signature header). 2xx tells
 * Sellbird it's done; 5xx makes it retry, which is safe: every write repeats
 * without duplicating.
 */
export async function POST(request: NextRequest) {
  const secret = sellbirdSecret();
  if (!secret) {
    return NextResponse.json({ error: 'Sellbird is not set up on this site' }, { status: 503 });
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Too large' }, { status: 413 });
  }
  if (!verifySellbirdSignature(secret, raw, request.headers.get('sellbird-signature'))) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  let event;
  try {
    event = sellbirdEventSchema.parse(JSON.parse(raw));
  } catch {
    return NextResponse.json({ error: 'Invalid event' }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'email.approved': {
        const parsed = emailApprovedSchema.safeParse(event.data);
        if (!parsed.success) return NextResponse.json({ error: 'Invalid email.approved data' }, { status: 400 });
        const result = await recordApprovedEmail(parsed.data.person, parsed.data.email);
        return NextResponse.json({ received: true, ...result });
      }
      case 'reply.received': {
        const parsed = replyReceivedSchema.safeParse(event.data);
        if (!parsed.success) return NextResponse.json({ error: 'Invalid reply.received data' }, { status: 400 });
        const intent = parsed.data.intent.toLowerCase();
        const result = await recordReply(parsed.data.person, {
          intent,
          text: parsed.data.text,
          positive: POSITIVE_INTENTS.has(intent),
          stop: STOP_INTENTS.has(intent),
        });
        return NextResponse.json({ received: true, ...result });
      }
      case 'meeting.booked': {
        const parsed = meetingBookedSchema.safeParse(event.data);
        if (!parsed.success) return NextResponse.json({ error: 'Invalid meeting.booked data' }, { status: 400 });
        const result = await recordMeeting(parsed.data.person, parsed.data.meeting);
        return NextResponse.json({ received: true, ...result });
      }
      default:
        return NextResponse.json({ received: true, ignored: event.type });
    }
  } catch (error) {
    console.error(`[sellbird webhook] ${event.type} ${event.id} failed:`, error);
    return NextResponse.json({ error: 'Processing failed' }, { status: 500 });
  }
}
