import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireTeamPermission } from '@/lib/middleware/auth';
import { FEATURE_FLAGS, SETTINGS, SettingError, getSettingDefinition } from '@/lib/platform/settings-catalog';
import { getFeatureFlags, getPlatformSettings, setFeatureFlag, updatePlatformSetting } from '@/lib/db/repositories/platform-settings';
import type { SettingKey } from '@/lib/platform/settings-catalog';
import { parseBody } from '@/lib/crm/route-helpers';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

// GET /api/admin/platform-settings - settings (with definitions) and feature switches
export async function GET() {
  const auth = await requireTeamPermission('settings.manage');
  if ('response' in auth) return auth.response;
  const [values, flags] = await Promise.all([getPlatformSettings(), getFeatureFlags()]);
  return successResponse({
    settings: SETTINGS.map((def) => ({ ...def, ...values[def.key], default: def.default })),
    flags: FEATURE_FLAGS.map((f) => ({ ...f, enabled: flags[f.key] })),
  });
}

const changeSchema = z.union([
  z.object({ type: z.literal('setting'), key: z.string(), value: z.union([z.number(), z.boolean(), z.string()]), confirmed: z.boolean() }),
  z.object({ type: z.literal('flag'), key: z.string(), enabled: z.boolean() }),
]);

// PUT /api/admin/platform-settings - change one setting or switch; recorded in the audit log
export async function PUT(request: NextRequest) {
  const auth = await requireTeamPermission('settings.manage');
  if ('response' in auth) return auth.response;
  const body = await parseBody(request, changeSchema);
  if ('response' in body) return body.response;
  const actor = { userId: auth.session.userId, name: auth.session.name };

  try {
    if (body.data.type === 'flag') {
      await setFeatureFlag(body.data.key, body.data.enabled, actor);
    } else {
      if (!getSettingDefinition(body.data.key)) return ApiErrors.BadRequest('Unknown setting');
      await updatePlatformSetting(body.data.key as SettingKey, body.data.value, body.data.confirmed, actor);
    }
    return successResponse(null, 'Saved');
  } catch (error) {
    if (error instanceof SettingError) return ApiErrors.BadRequest(error.message);
    console.error('Error saving platform setting:', error);
    return ApiErrors.ServerError('Failed to save');
  }
}
