import { pageMetadata } from "@/lib/seo";

// The page itself runs in the browser, so its title and link preview live here
export const metadata = pageMetadata({
  title: "Our Talent | VersaTalent",
  description: "Meet the VersaTalent roster: models, musicians, DJs, athletes and creators, ready to book for campaigns, events and productions.",
  path: "/talents",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
