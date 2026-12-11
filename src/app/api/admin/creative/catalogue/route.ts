import { creativeAdminContext } from '@/lib/creative/route-helpers';
import { addonMarginWarning, listAddons, listCreativeModels, listLocations, listPackages, listSuppliers } from '@/lib/db/repositories/creative-catalogue';
import { getFeatureFlags, getPlatformSettings } from '@/lib/db/repositories/platform-settings';
import { catalogueForRole } from '@/lib/creative/access';
import { successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

// GET /api/admin/creative/catalogue - everything the Creative admin edits, with add-on margin warnings
export async function GET() {
  const ctx = await creativeAdminContext();
  if ('response' in ctx) return ctx.response;
  const [packages, addons, locations, suppliers, models, settings, flags] = await Promise.all([
    listPackages(),
    listAddons(),
    listLocations(),
    listSuppliers(),
    listCreativeModels(),
    getPlatformSettings(),
    getFeatureFlags(),
  ]);
  const targetBp = Number(settings['creative.target_margin_bp'].value);
  return successResponse(catalogueForRole({
    packages,
    addons: addons.map((a) => ({ ...a, warning: addonMarginWarning(a, targetBp) })),
    locations,
    suppliers,
    models,
    defaults: {
      hourlyPence: settings['creative.model_hourly_rate_pence'].value,
      commissionBp: settings['creative.agency_commission_bp'].value,
      usagePence: settings['creative.model_usage_payment_pence'].value,
      depositBp: settings['creative.deposit_bp'].value,
      targetMarginBp: targetBp,
      warningMarginBp: settings['creative.warning_margin_bp'].value,
      vatRegistered: settings['creative.vat_registered'].value,
    },
    flags: { public: flags.creative_public, booking: flags.creative_booking },
  }, ctx.session.role));
}
