import type { Metadata } from 'next';
import '@/styles/team-theme.css';

// The team area is never indexed, and its tabs say they're the team area
export const metadata: Metadata = {
  title: { absolute: 'Team · VersaTalent' },
  robots: { index: false, follow: false },
};

/**
 * Every page under /admin (sign-in included) gets the website's look:
 * src/styles/team-theme.css keys on .vt-team-theme (see the notes there),
 * shared with the talent portal.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="vt-team-theme">{children}</div>;
}
