import type { Metadata } from 'next';
import './admin-theme.css';

// The team area is never indexed, and its tabs say they're the team area
export const metadata: Metadata = {
  title: { absolute: 'Team · VersaTalent' },
  robots: { index: false, follow: false },
};

/**
 * Every page under /admin (sign-in included) gets the website's look:
 * admin-theme.css keys on .vt-admin (see the notes there).
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="vt-admin">{children}</div>;
}
