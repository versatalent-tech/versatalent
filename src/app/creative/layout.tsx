import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Bebas_Neue, Montserrat } from "next/font/google";
import { MainLayout } from "@/components/layout/MainLayout";
import { CreativeNav } from "@/components/creative/public/CreativeNav";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";

// Brand fonts for VersaTalent Creative only: the rest of the site keeps Inter
const bebas = Bebas_Neue({ weight: "400", subsets: ["latin"], variable: "--font-bebas", display: "swap" });
const montserrat = Montserrat({ subsets: ["latin"], variable: "--font-montserrat", display: "swap" });

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "VersaTalent Creative | From collection to campaign", template: "%s | VersaTalent Creative" },
  description:
    "Professional models, photography, videography and studio production for fashion and lifestyle brands: shared content days, remote production and private campaigns.",
};

export default async function CreativeLayout({ children }: { children: React.ReactNode }) {
  // Hidden until switched on in Platform settings (creative_public)
  if (!(await isFeatureEnabled("creative_public"))) notFound();
  const bookingOn = await isFeatureEnabled("creative_booking");
  return (
    <MainLayout>
      {/* The site header is ~113px tall but MainLayout leaves 80px: pt-9 keeps the Creative menu clear of it */}
      <div className={`${bebas.variable} ${montserrat.variable} bg-black pt-9 font-creative text-white`}>
        <CreativeNav bookingOn={bookingOn} />
        {children}
      </div>
    </MainLayout>
  );
}
