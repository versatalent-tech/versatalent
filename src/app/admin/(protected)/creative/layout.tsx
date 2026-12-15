import { redirect } from 'next/navigation';
import { getTeamSession } from '@/lib/middleware/auth';
import { can } from '@/lib/auth/permissions';

/**
 * Creative pages for people who run productions: admins and managers
 * (step 4e). Setup pages (packages, add-ons, models, studios, website) stay
 * in the (admin-only) group. Road managers use /admin/productions instead.
 * The API routes check permissions themselves; this guards the page shells.
 */
export default async function CreativeLayout({ children }: { children: React.ReactNode }) {
  const session = await getTeamSession();
  if (!session) redirect('/admin/login');
  if (!can(session.role, 'creative.view')) redirect(can(session.role, 'creative.production') ? '/admin/productions' : '/admin');
  return children;
}
