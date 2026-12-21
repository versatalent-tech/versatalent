import type { Metadata } from 'next';
import '@/styles/team-theme.css';

export const metadata: Metadata = {
  title: 'Staff | VersaTalent',
  robots: { index: false, follow: false },
};

/** The staff screens have the team area's look: src/styles/team-theme.css keys on .vt-team-theme */
export default function StaffRootLayout({ children }: { children: React.ReactNode }) {
  return <div className="vt-team-theme">{children}</div>;
}
