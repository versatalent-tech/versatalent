import type { Metadata } from "next";
import { UpcomingEvents } from "@/components/home/UpcomingEvents";
import { FeaturedTalents } from "@/components/home/FeaturedTalents";
import { InstagramSection } from "@/components/instagram/InstagramSection";
import { MainLayout } from "@/components/layout/MainLayout";
import { CreativePromo } from "@/components/creative/CreativePromo";
import { Preloader } from "@/components/home/cinematic/Preloader";
import { Viewfinder } from "@/components/home/cinematic/Viewfinder";
import { Hero } from "@/components/home/cinematic/Hero";
import { Philosophy } from "@/components/home/cinematic/Philosophy";
import { Statement } from "@/components/home/cinematic/Statement";
import { JoinSection } from "@/components/home/cinematic/JoinSection";
import { Industries } from "@/components/home/cinematic/Industries";
import { HomeFAQ } from "@/components/home/cinematic/HomeFAQ";
import { Closing } from "@/components/home/cinematic/Closing";
import { BrandValues } from "@/components/home/cinematic/BrandValues";
import { getFeatureFlags } from "@/lib/db/repositories/platform-settings";
import { getHomePortfolioPhotos } from "@/lib/db/repositories/talents";
import type { HomePhoto } from "@/lib/talents/home-photos";
import { jsonLdString, organizationJsonLd, pageMetadata } from "@/lib/seo";

// Portfolio photos are read at most once an hour
export const revalidate = 3600;

export const metadata: Metadata = {
  ...pageMetadata({
    title: "VersaTalent | Talent Agency in Leeds, UK · Artist Management & Creative Representation",
    description: "VersaTalent is a talent agency in Leeds, UK, representing models, musicians, DJs, athletes and creators, and producing fashion and product shoots with VersaTalent Creative.",
    path: "/",
  }),
  keywords: "talent agency Leeds, artist management UK, creative representation, talent agency UK, model agency Leeds, music talent management, acting representation Leeds",
};

/**
 * Home page, built like a film: an opening wipe, a viewfinder frame, and one
 * dark, continuous scroll (structure and motion modelled on dg-cinema.com, in
 * VersaTalent's own brand and words). See
 * docs/superpowers/plans/2026-12-15-cinematic-motion.md
 */
export default async function Home() {
  // Photos from the active talents' portfolios; the page still works without them
  let photos: HomePhoto[] = [];
  try {
    photos = await getHomePortfolioPhotos(12);
  } catch (error) {
    console.error("Home page: couldn't load portfolio photos", error);
  }
  // Creative Production links to /creative only while the Creative pages are switched on
  let creativeOn = false;
  try {
    creativeOn = (await getFeatureFlags()).creative_public;
  } catch {
    creativeOn = false;
  }
  // The strip shows them all; the stack and the Join photo use different ones where there are enough
  const stack = photos.length > 6 ? photos.slice(3, 6) : photos.slice(0, 3);
  const joinPhoto = photos.length > 6 ? photos[6] : photos[photos.length - 1];

  return (
    <MainLayout>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(organizationJsonLd()) }} />
      <div className="vt-has-intro bg-black">
        <Preloader />
        <Viewfinder />
        <Hero photos={photos} />
        <Philosophy photos={stack} />
        <UpcomingEvents />
        <FeaturedTalents />
        <Statement />
        {/* VersaTalent Creative, while switched on */}
        <CreativePromo />
        <Industries creativeOn={creativeOn} />
        <JoinSection photo={joinPhoto} />
        {/* Instagram posts chosen in the admin */}
        <InstagramSection homepage />
        <BrandValues />
        <HomeFAQ />
        <Closing />
      </div>
    </MainLayout>
  );
}
