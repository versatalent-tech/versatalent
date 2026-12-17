import { pageMetadata } from "@/lib/seo";

// The page itself runs in the browser, so its title and link preview live here
export const metadata = pageMetadata({
  title: "Contact VersaTalent | Bookings and Enquiries",
  description: "Get in touch with VersaTalent about bookings, brand collaborations or joining the roster. We reply within 48 hours.",
  path: "/contact",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
