import type { Metadata } from 'next';
import '@/styles/team-theme.css';

export const metadata: Metadata = {
  title: 'Talent Portal | VersaTalent',
  robots: { index: false, follow: false },
  // Lets talents add the portal to their Home Screen (needed for iPhone notifications)
  manifest: '/portal.webmanifest',
  appleWebApp: { capable: true, title: 'VersaTalent', statusBarStyle: 'black' },
};

/** The portal has the team area's look: src/styles/team-theme.css keys on .vt-team-theme */
export default function PortalRootLayout({ children }: { children: React.ReactNode }) {
  return <div className="vt-team-theme">{children}</div>;
}
