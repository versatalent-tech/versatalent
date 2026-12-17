import { pageMetadata } from "@/lib/seo";

// The page itself runs in the browser, so its title and link preview live here
export const metadata = pageMetadata({
  title: "Join the Roster | VersaTalent",
  description: "Apply to be represented by VersaTalent: models, musicians, DJs, athletes, actors and creators. Tell us about your work.",
  path: "/join",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
