import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextWaitlistStatus, queuePlace, sessionFreeMailto, waitlistJoinSchema, waitlistUpdateSchema } from './waitlist.ts';

test('the team can offer, close and requeue entries, never skip around', () => {
  assert.equal(nextWaitlistStatus('waiting', 'offer'), 'offered');
  assert.equal(nextWaitlistStatus('offered', 'offer'), null);
  assert.equal(nextWaitlistStatus('offered', 'booked'), 'booked');
  assert.equal(nextWaitlistStatus('waiting', 'declined'), 'declined');
  assert.equal(nextWaitlistStatus('offered', 'remove'), 'removed');
  assert.equal(nextWaitlistStatus('booked', 'remove'), null);
  assert.equal(nextWaitlistStatus('declined', 'requeue'), 'waiting');
  assert.equal(nextWaitlistStatus('waiting', 'requeue'), null);
});

test('places count only the people still in the queue ahead', () => {
  const entries = [
    { id: 'a', status: 'booked' as const, createdAt: '2026-12-01T10:00:00.000Z' },
    { id: 'b', status: 'offered' as const, createdAt: '2026-12-01T11:00:00.000Z' },
    { id: 'c', status: 'removed' as const, createdAt: '2026-12-01T12:00:00.000Z' },
    { id: 'd', status: 'waiting' as const, createdAt: '2026-12-01T13:00:00.000Z' },
  ];
  assert.equal(queuePlace(entries, 'b'), 1);
  assert.equal(queuePlace(entries, 'd'), 2);
  assert.equal(queuePlace(entries, 'a'), null);
  assert.equal(queuePlace(entries, 'zz'), null);
});

test('the join form trims, lower-cases the email and needs a day and a name', () => {
  const ok = waitlistJoinSchema.parse({ day_id: '6f1c1f5e-2b9a-4c43-9a51-7d1c2a0b9f10', name: '  Ana Silva ', email: ' Ana@Example.COM ', phone: '' });
  assert.equal(ok.name, 'Ana Silva');
  assert.equal(ok.email, 'ana@example.com');
  assert.equal(ok.phone, null);
  assert.equal(ok.marketing_consent, false);
  assert.equal(waitlistJoinSchema.safeParse({ day_id: 'x', name: 'Ana', email: 'ana@example.com' }).success, false);
  assert.equal(waitlistJoinSchema.safeParse({ day_id: '6f1c1f5e-2b9a-4c43-9a51-7d1c2a0b9f10', name: 'A', email: 'ana@example.com' }).success, false);
  assert.equal(waitlistUpdateSchema.safeParse({}).success, false);
  assert.equal(waitlistUpdateSchema.safeParse({ action: 'offer' }).success, true);
});

test('the session-free email names the day and links to booking', () => {
  const url = sessionFreeMailto({ email: 'ana@example.com', name: 'Ana Silva', dayTitle: 'Summer Edit', dayStartsAt: '2027-06-12T09:00:00Z', bookingUrl: 'https://example.com/creative/book?day=1' });
  assert.ok(url.startsWith('mailto:ana@example.com?subject='));
  const body = decodeURIComponent(url.split('&body=')[1]);
  assert.match(body, /^Hi Ana,/);
  assert.match(body, /Summer Edit, on Sat, 12 Jun 2027/);
  assert.match(body, /https:\/\/example\.com\/creative\/book\?day=1/);
});
