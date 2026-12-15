import type { Metadata } from "next";
import { Bebas_Neue, JetBrains_Mono, Montserrat } from "next/font/google";
import { SmoothScroll } from "@/components/layout/SmoothScroll";
import "lenis/dist/lenis.css";
import "./globals.css";

// Brand body font (brand kit: Montserrat for body text and subheadings)
const brandSans = Montserrat({
  variable: "--font-brand-sans",
  subsets: ["latin"],
  display: "swap",
});

// Brand headline font (big cinematic headings on the public site)
const display = Bebas_Neue({
  weight: "400",
  variable: "--font-display",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = JetBrains_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "VersaTalent | Talent Agency",
  description:
    "VersaTalent is a premier talent agency representing exceptional talent across various industries including acting, modeling, music, culinary arts, and sports.",
  keywords:
    "talent agency, acting, modeling, music, culinary arts, sports, VersaTalent",
  icons: {
    icon: [
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180' },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: the home page's preloader script marks <html> (vt-intro-seen) before React loads
    <html lang="en" className={`${brandSans.variable} ${geistMono.variable} ${display.variable}`} suppressHydrationWarning>
      {/* suppressHydrationWarning: browser extensions often add attributes to <body> */}
      <body className="antialiased" suppressHydrationWarning>
        <SmoothScroll>{children}</SmoothScroll>
      </body>
    </html>
  );
}
