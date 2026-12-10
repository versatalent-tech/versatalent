import { test } from 'node:test';
import assert from 'node:assert/strict';
import { declaredTotal, garmentStatus, issueProblem, sniffGarmentPhoto, uncoveredPence } from './garments.ts';

const item = (o: Partial<{ quantity: number; receivedQuantity: number | null; condition: string | null; hasIssue: boolean }> = {}) => ({
  quantity: 1,
  receivedQuantity: null,
  condition: null,
  hasIssue: false,
  ...o,
});
const ship = (o: Partial<Record<'sentAt' | 'receivedAt' | 'returnedAt' | 'returnConfirmedAt', string>> = {}) => ({
  sentAt: null,
  receivedAt: null,
  returnedAt: null,
  returnConfirmedAt: null,
  ...o,
});
const T = '2031-01-01T00:00:00Z';

test('garments move from registered to returned', () => {
  assert.equal(garmentStatus({ items: [], shipment: null, openIssues: 0 }), 'not_registered');
  assert.equal(garmentStatus({ items: [item()], shipment: null, openIssues: 0 }), 'awaiting_shipment');
  assert.equal(garmentStatus({ items: [item()], shipment: ship({ sentAt: T }), openIssues: 0 }), 'in_transit');
  const ok = item({ receivedQuantity: 1, condition: 'good' });
  assert.equal(garmentStatus({ items: [ok], shipment: ship({ sentAt: T, receivedAt: T }), openIssues: 0 }), 'received');
  assert.equal(garmentStatus({ items: [ok], shipment: ship({ receivedAt: T, returnedAt: T }), openIssues: 0 }), 'returning');
  assert.equal(garmentStatus({ items: [ok], shipment: ship({ receivedAt: T, returnedAt: T, returnConfirmedAt: T }), openIssues: 1 }), 'returned');
});

test('a shortfall or damage is an issue until one is recorded and closed', () => {
  const received = ship({ receivedAt: T });
  assert.equal(garmentStatus({ items: [item({ quantity: 2, receivedQuantity: 1, condition: 'good' })], shipment: received, openIssues: 0 }), 'issue');
  assert.equal(garmentStatus({ items: [item({ receivedQuantity: 1, condition: 'damaged' })], shipment: received, openIssues: 0 }), 'issue');
  assert.equal(garmentStatus({ items: [item({ receivedQuantity: 1, condition: 'damaged', hasIssue: true })], shipment: received, openIssues: 1 }), 'issue');
  assert.equal(garmentStatus({ items: [item({ receivedQuantity: 1, condition: 'damaged', hasIssue: true })], shipment: received, openIssues: 0 }), 'received');
  assert.equal(garmentStatus({ items: [item({ receivedQuantity: 1, condition: 'marks' })], shipment: received, openIssues: 0 }), 'received');
});

test('declared value is per item times quantity; the uncovered part is above the cap', () => {
  const total = declaredTotal([{ quantity: 2, declaredValuePence: 12_000 }, { quantity: 1, declaredValuePence: 30_000 }]);
  assert.equal(total, 54_000);
  assert.equal(uncoveredPence(total, 50_000), 4_000);
  assert.equal(uncoveredPence(40_000, 50_000), 0);
});

test('issues need an outcome to close, and a reason to agree more than declared', () => {
  const base = { status: 'open', outcome: 'pending', agreedPence: null, declaredValuePence: 10_000, overValueReason: null };
  assert.equal(issueProblem(base), null);
  assert.match(issueProblem({ ...base, status: 'closed' })!, /outcome/);
  assert.match(issueProblem({ ...base, status: 'agreed', outcome: 'compensate' })!, /amount/);
  assert.match(issueProblem({ ...base, status: 'agreed', outcome: 'compensate', agreedPence: 12_000 })!, /reason/);
  assert.equal(issueProblem({ ...base, status: 'agreed', outcome: 'compensate', agreedPence: 12_000, overValueReason: 'Limited edition' }), null);
  assert.equal(issueProblem({ ...base, status: 'closed', outcome: 'no_action' }), null);
});

test('garment photos are images only', () => {
  assert.equal(sniffGarmentPhoto(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniffGarmentPhoto(new TextEncoder().encode('%PDF-1.7')), null);
});

test('a partial issue update leaves omitted fields alone', async () => {
  const { issueUpdateSchema } = await import('./garments.ts');
  assert.deepEqual(issueUpdateSchema.parse({ status: 'closed' }), { status: 'closed' });
  assert.equal(issueUpdateSchema.parse({ notes: '' }).notes, null);
});
