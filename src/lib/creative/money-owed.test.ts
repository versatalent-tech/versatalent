import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balanceDueAt, owedState, reminderMailto } from './money-owed.ts';

const now = new Date('2026-12-10T12:00:00Z');

test('a balance is due by the payment deadline, or 7 days before the session', () => {
  assert.equal(balanceDueAt('2027-01-01T09:00:00.000Z', '2027-01-20T09:00:00Z'), '2027-01-01T09:00:00.000Z');
  assert.equal(balanceDueAt(null, '2027-01-20T09:00:00Z'), '2027-01-13T09:00:00.000Z');
});

test('overdue, due soon, later', () => {
  assert.equal(owedState('2026-12-10T11:59:00Z', now), 'overdue');
  assert.equal(owedState('2026-12-17T12:00:00Z', now), 'due_soon');
  assert.equal(owedState('2026-12-17T12:01:00Z', now), 'later');
  assert.equal(owedState(null, now), 'later');
});

test('the reminder names the amount, the due date and the booking page', () => {
  const link = reminderMailto({ kind: 'balance', email: 'a@example.com', name: 'Ana', reference: 'VTC-ABC123', amountPence: 80_000, dueAt: '2026-12-01T09:00:00Z', origin: 'https://x.test' }, now);
  assert.ok(link.startsWith('mailto:a@example.com?subject='));
  const text = decodeURIComponent(link);
  assert.match(text, /payment overdue/);
  assert.match(text, /the balance of £800 is still to pay, which was due on 1 December 2026/);
  assert.match(text, /https:\/\/x\.test\/creative\/bookings\/VTC-ABC123/);
  const req = decodeURIComponent(reminderMailto({ kind: 'request', email: 'a@example.com', name: 'Ana', reference: 'VTC-ABC123', amountPence: 4_550, dueAt: null, reason: 'Additional edit', origin: 'https://x.test' }, now));
  assert.match(req, /payment reminder/);
  assert.match(req, /£45\.50 for Additional edit is still to pay\./);
});
