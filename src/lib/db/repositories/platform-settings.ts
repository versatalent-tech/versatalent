/**
 * Platform settings and feature flags (migration 048). What the keys mean,
 * their defaults and limits: src/lib/platform/settings-catalog.ts.
 *
 * Reads never throw: before the migration has run, or if the database is
 * unreachable, settings fall back to their defaults and every flag is off
 * (new features fail closed). Writes are validated and audited.
 */
import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import {
  SettingError,
  isFlagKey,
  resolveFlags,
  resolveSettings,
  validateSettingValue,
  type FlagKey,
  type ResolvedSetting,
  type SettingKey,
  type SettingValue,
} from '../../platform/settings-catalog';

export async function getPlatformSettings(): Promise<Record<SettingKey, ResolvedSetting>> {
  try {
    const rows = await sql`SELECT key, value, confirmed FROM platform_settings`;
    return resolveSettings(rows as { key: string; value: unknown; confirmed: boolean }[]);
  } catch (error) {
    console.error('[platform-settings] Using defaults, could not read settings:', error);
    return resolveSettings([]);
  }
}

export async function getSettingValue(key: SettingKey): Promise<SettingValue> {
  return (await getPlatformSettings())[key].value;
}

export async function updatePlatformSetting(
  key: SettingKey,
  value: unknown,
  confirmed: boolean,
  actor: AuditActor
): Promise<ResolvedSetting> {
  const checked = validateSettingValue(key, value);
  const before = (await getPlatformSettings())[key];
  await sql`
    INSERT INTO platform_settings (key, value, confirmed, updated_by, updated_at)
    VALUES (${key}, ${JSON.stringify(checked)}, ${confirmed}, ${actor.userId ?? null}, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, confirmed = EXCLUDED.confirmed,
      updated_by = EXCLUDED.updated_by, updated_at = NOW()
  `;
  const after: ResolvedSetting = { key, value: checked, confirmed, usingDefault: false };
  await logAudit(actor, 'update', 'platform_setting', key, {
    before: { value: before.value, confirmed: before.confirmed },
    after: { value: after.value, confirmed: after.confirmed },
  });
  return after;
}

export async function getFeatureFlags(): Promise<Record<FlagKey, boolean>> {
  try {
    const rows = await sql`SELECT key, enabled FROM feature_flags`;
    return resolveFlags(rows as { key: string; enabled: boolean }[]);
  } catch (error) {
    console.error('[platform-settings] Treating every feature as off, could not read flags:', error);
    return resolveFlags([]);
  }
}

export async function isFeatureEnabled(key: FlagKey): Promise<boolean> {
  return (await getFeatureFlags())[key];
}

export async function setFeatureFlag(key: string, enabled: boolean, actor: AuditActor): Promise<void> {
  if (!isFlagKey(key)) throw new SettingError(`Unknown feature: ${key}`);
  const before = (await getFeatureFlags())[key];
  await sql`
    INSERT INTO feature_flags (key, enabled, updated_by, updated_at)
    VALUES (${key}, ${enabled}, ${actor.userId ?? null}, NOW())
    ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled, updated_by = EXCLUDED.updated_by, updated_at = NOW()
  `;
  await logAudit(actor, enabled ? 'enable' : 'disable', 'feature_flag', key, { before: { enabled: before }, after: { enabled } });
}
