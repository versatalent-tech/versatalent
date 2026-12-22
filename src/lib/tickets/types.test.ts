import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canBuyTicket, ticketAccessLabel } from './types.ts';

const everyone = { member_tiers: [], founding_only: false };
const gold = { tier: 'gold', founding: false };
const goldFounder = { tier: 'gold', founding: true };

test('a ticket with no tiers is for everyone', () => {
  assert.equal(canBuyTicket(everyone, null), true);
  assert.equal(ticketAccessLabel(everyone), null);
});

test("members' tickets need one of the tiers", () => {
  const access = { member_tiers: ['silver' as const, 'gold' as const], founding_only: false };
  assert.equal(canBuyTicket(access, null), false);
  assert.equal(canBuyTicket(access, gold), true);
  assert.equal(canBuyTicket(access, { tier: 'black', founding: true }), false);
  assert.equal(canBuyTicket(access, { tier: null, founding: false }), false);
  assert.equal(ticketAccessLabel(access), 'Silver and Gold members');
});

test('founding-only needs an active Founding membership, as well as any tier', () => {
  assert.equal(canBuyTicket({ member_tiers: [], founding_only: true }, gold), false);
  assert.equal(canBuyTicket({ member_tiers: [], founding_only: true }, goldFounder), true);
  assert.equal(canBuyTicket({ member_tiers: ['gold'], founding_only: true }, gold), false);
  assert.equal(canBuyTicket({ member_tiers: ['silver'], founding_only: true }, goldFounder), false);
  assert.equal(ticketAccessLabel({ member_tiers: [], founding_only: true }), 'Founding members');
  assert.equal(ticketAccessLabel({ member_tiers: ['gold'], founding_only: true }), 'Gold Founding members');
  assert.equal(ticketAccessLabel({ member_tiers: ['black', 'silver', 'gold'], founding_only: false }), 'Silver, Gold and Black members');
});
