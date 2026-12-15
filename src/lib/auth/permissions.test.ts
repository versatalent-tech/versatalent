import { test } from 'node:test';
import assert from 'node:assert/strict';
import { can, type Permission } from './permissions.ts';

const NEW_ADMIN_ONLY: Permission[] = ['availability.manage', 'settings.manage', 'creative.setup', 'creative.finance'];

test('admins can do everything new', () => {
  for (const p of [...NEW_ADMIN_ONLY, 'availability.view' as const]) assert.equal(can('admin', p), true, p);
});

test('Creative setup, Creative money, settings and availability management are admin-only', () => {
  for (const role of ['manager', 'road_manager', 'staff', 'artist', 'vip', undefined, null, '']) {
    for (const p of NEW_ADMIN_ONLY) assert.equal(can(role, p), false, `${role} ${p}`);
  }
});

test('Creative 4e: managers run productions; road managers only their crew days', () => {
  for (const p of ['creative.view', 'creative.manage', 'creative.production'] as const) assert.equal(can('manager', p), true, p);
  assert.equal(can('road_manager', 'creative.production'), true);
  for (const p of ['creative.view', 'creative.manage'] as const) assert.equal(can('road_manager', p), false, p);
  for (const role of ['staff', 'artist', 'vip', undefined]) {
    for (const p of ['creative.view', 'creative.manage', 'creative.production'] as const) assert.equal(can(role, p), false, `${role} ${p}`);
  }
});

test('managers and road managers can view availability, as they already edit it', () => {
  for (const role of ['manager', 'road_manager']) {
    assert.equal(can(role, 'availability.view'), true, role);
    assert.equal(can(role, 'availability.edit'), true, role);
  }
});

test('people outside the team get nothing', () => {
  for (const role of ['staff', 'artist', 'vip', 'customer', undefined]) {
    assert.equal(can(role, 'availability.view'), false, String(role));
    assert.equal(can(role, 'dashboard.view'), false, String(role));
  }
});

test("existing grants are unchanged", () => {
  assert.equal(can('manager', 'bookings.fees'), true);
  assert.equal(can('manager', 'fees.approve'), false);
  assert.equal(can('manager', 'team.manage'), false);
  assert.equal(can('road_manager', 'bookings.fees'), false);
  assert.equal(can('road_manager', 'bookings.logistics'), true);
  assert.equal(can('road_manager', 'payouts.manage'), false);
});
