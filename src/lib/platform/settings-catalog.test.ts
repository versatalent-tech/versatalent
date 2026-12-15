import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  FEATURE_FLAGS,
  SETTINGS,
  SettingError,
  resolveFlags,
  resolveSettings,
  validateSettingValue,
} from './settings-catalog.ts';

const readMigration = (name: string) => readFileSync(fileURLToPath(new URL(`../../../migrations/${name}`, import.meta.url)), 'utf8');
const migration = readMigration('048_platform_settings_and_flags.sql');
// Later migrations that add settings
const settingMigrations = [migration, readMigration('051_creative_catalogue.sql')].join('\n');

test('every catalogue default is itself valid', () => {
  for (const def of SETTINGS) {
    assert.equal(validateSettingValue(def.key, def.default), def.default, def.key);
  }
});

test('the migration seeds exactly the catalogue defaults', () => {
  const seeded = new Map<string, { value: unknown; confirmed: boolean }>();
  for (const match of settingMigrations.matchAll(/\('([a-z_]+\.[a-z_]+)', '([^']*)', (true|false)\)/g)) {
    seeded.set(match[1], { value: JSON.parse(match[2]), confirmed: match[3] === 'true' });
  }
  assert.deepEqual([...seeded.keys()].sort(), SETTINGS.map((s) => s.key).sort());
  for (const def of SETTINGS) {
    assert.deepEqual(seeded.get(def.key), { value: def.default, confirmed: def.confirmed }, def.key);
  }
});

// Later migrations that add feature switches
const flagMigrations = [migration, readMigration('066_external_calendars.sql')].join('\n');

test('the migrations seed every flag, switched off', () => {
  const seeded = [...flagMigrations.matchAll(/\('([a-z_]+)', (true|false)\)/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(seeded.map(([k]) => k).sort(), FEATURE_FLAGS.map((f) => f.key).sort());
  assert.ok(seeded.every(([, enabled]) => enabled === 'false'));
});

test('values outside the limits are refused with a readable message', () => {
  assert.throws(() => validateSettingValue('availability.hold_minutes', 2), /Checkout hold must be at least 5/);
  assert.throws(() => validateSettingValue('creative.deposit_bp', 10001), SettingError);
  assert.throws(() => validateSettingValue('creative.deposit_bp', 50.5), SettingError);
  assert.throws(() => validateSettingValue('creative.vat_registered', 'yes'), SettingError);
  assert.throws(() => validateSettingValue('availability.holiday_approval', 'sometimes'), SettingError);
  assert.throws(() => validateSettingValue('creative.nope', 1), /Unknown setting/);
});

test('saved values override defaults; bad or missing rows fall back', () => {
  const resolved = resolveSettings([
    { key: 'availability.hold_minutes', value: 20, confirmed: true },
    { key: 'creative.deposit_bp', value: 'fifty', confirmed: true }, // broken by hand
    { key: 'creative.vat_registered', value: true, confirmed: true },
    { key: 'something.else', value: 1, confirmed: true }, // unknown: ignored
  ]);
  assert.deepEqual(resolved['availability.hold_minutes'], { key: 'availability.hold_minutes', value: 20, confirmed: true, usingDefault: false });
  assert.deepEqual(resolved['creative.deposit_bp'], { key: 'creative.deposit_bp', value: 5000, confirmed: true, usingDefault: true });
  assert.equal(resolved['creative.vat_registered'].value, true);
  assert.equal(resolved['creative.model_usage_payment_pence'].confirmed, false);
  assert.equal(Object.keys(resolved).length, SETTINGS.length);
});

test('flags are off unless saved as enabled', () => {
  const flags = resolveFlags([
    { key: 'availability_central', enabled: true },
    { key: 'creative_public', enabled: false },
    { key: 'not_a_flag', enabled: true },
  ]);
  assert.equal(flags.availability_central, true);
  assert.equal(flags.creative_public, false);
  assert.equal(flags.creative_booking, false);
  assert.equal(Object.keys(flags).length, FEATURE_FLAGS.length);
});
