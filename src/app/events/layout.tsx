import { pageMetadata } from "@/lib/seo";

// The page itself runs in the browser, so its title and link preview live here
export const metadata = pageMetadata({
  title: "Events & Performances | VersaTalent",
  description: "Upcoming VersaTalent events, performances and nights out in Leeds and beyond. Buy tickets and see past events.",
  path: "/events",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
