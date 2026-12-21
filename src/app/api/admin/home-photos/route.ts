import { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireTeamPermission } from '@/lib/middleware/auth';
import { parseBody } from '@/lib/crm/route-helpers';
import { getHomePhotoOptions, saveHomePhotoPicks } from '@/lib/db/repositories/talents';
import { HOME_PHOTO_LIMIT } from '@/lib/talents/home-photos';
import { ApiErrors, successResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

// GET /api/admin/home-photos - every portfolio photo that can be picked, and the current choice
export async function GET() {
  const auth = await requireTeamPermission('venue.manage');
  if ('response' in auth) return auth.response;
  try {
    return successResponse(await getHomePhotoOptions());
  } catch (error) {
    console.error('Error loading home photo options:', error);
    return ApiErrors.ServerError('Failed to load the photos');
  }
}

const saveSchema = z.object({
  picks: z
    .array(z.object({ talentId: z.string().min(1).max(100), url: z.string().min(1).max(2000) }))
    .max(HOME_PHOTO_LIMIT, `Choose up to ${HOME_PHOTO_LIMIT} photos`),
});

// PUT /api/admin/home-photos { picks } - save the choice and order (empty: the site chooses); audited
export async function PUT(request: NextRequest) {
  const auth = await requireTeamPermission('venue.manage');
  if ('response' in auth) return auth.response;
  const body = await parseBody(request, saveSchema);
  if ('response' in body) return body.response;
  try {
    const chosen = await saveHomePhotoPicks(body.data.picks, { userId: auth.session.userId, name: auth.session.name });
    // Show the change on the home page now rather than within the hour
    revalidatePath('/');
    revalidatePath('/for-brands');
    return successResponse({ chosen }, chosen.length ? 'Saved' : 'Saved: the site will choose the photos');
  } catch (error) {
    console.error('Error saving home photos:', error);
    return ApiErrors.ServerError('Failed to save');
  }
}
