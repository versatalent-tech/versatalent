"use client";

import { useState, useMemo, useRef } from "react";
import Image from "next/image";
import { Calendar, MapPin, Star, Award } from "lucide-react";
import type { Talent } from "@/lib/data/talents";
import type { ProfileStatKey } from "@/lib/talents/profile-stats";
import { useScrollVar } from "@/components/motion/useScrollVar";

// Figures come from the talent's finished bookings and events (see lib/talents/profile-stats)
const STAT_ICONS: Record<ProfileStatKey, typeof Star> = {
  jobs: Award,
  events: Calendar,
  clients: Star,
};

interface HeroSectionProps {
  talent: Talent;
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A talent's opening frame: their best photo full screen, the name in huge
 * capitals, and where they are and what they've done. As the page scrolls the
 * photo drifts and the words fade, like the home page (none of it with reduced
 * motion).
 */
export function HeroSection({ talent }: HeroSectionProps) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const section = useRef<HTMLElement>(null);
  // --hp: 0 with the hero at the top of the screen, 1 once it has scrolled away
  useScrollVar(section, { start: 0, end: -1, name: "--hp" });

  // Get the best hero image (prioritize cover_image, then featured portfolio, then profile image)
  const heroImage = useMemo(() => {
    if (talent.cover_image) return talent.cover_image;
    if (!talent.portfolio?.length) return talent.imageSrc;

    const imageItems = talent.portfolio.filter((item) => item.type === "image");
    const featuredProfessional = imageItems.find((item) => item.featured && item.professional);
    if (featuredProfessional) return featuredProfessional.url;
    const featured = imageItems.find((item) => item.featured);
    if (featured) return featured.url;
    const professional = imageItems.find((item) => item.professional);
    if (professional) return professional.url;

    const sortedByYear = [...imageItems].sort((a, b) => (b.year || 0) - (a.year || 0));
    return sortedByYear[0]?.url || talent.imageSrc;
  }, [talent.cover_image, talent.portfolio, talent.imageSrc]);

  return (
    <section
      ref={section}
      aria-labelledby="talent-hero-name"
      className="vt-grain relative -mt-20 flex min-h-[92svh] w-full flex-col justify-end overflow-hidden bg-black text-white"
    >
      <div className="vt-hero-media absolute inset-0">
        {!imageError && (
          <Image
            // Portfolio photos on Google Drive refuse requests that say which page they're on
            referrerPolicy="no-referrer"
            src={heroImage}
            alt={`${talent.name} - ${talent.profession}`}
            fill
            priority
            sizes="100vw"
            quality={90}
            className={`object-cover transition-opacity duration-1000 ${isLoaded ? "opacity-100" : "opacity-0"}`}
            onLoad={() => setIsLoaded(true)}
            onError={() => setImageError(true)}
          />
        )}
      </div>

      {/* Darken towards the words, with gold light at the edge like a lens */}
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-black/20" />
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-black/60 via-transparent to-transparent" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_left_bottom,rgba(212,175,55,0.16),transparent_50%)]"
      />

      <div className="vt-hero-fade relative container mx-auto px-4 pb-12 pt-40 md:pb-16">
        <p
          className="vt-fade-up mb-5 flex items-center gap-4 text-xs font-semibold uppercase tracking-[0.35em] text-gold"
          style={{ ["--vt-delay" as string]: "0ms" }}
        >
          <span aria-hidden="true" className="h-px w-10 bg-gold/70" />
          {capitalise(talent.industry)}
          {talent.profession && (
            <>
              <span aria-hidden="true" className="text-gold/50">·</span>
              {talent.profession}
            </>
          )}
        </p>

        <h1 id="talent-hero-name" className="font-display leading-[0.85]">
          <span className="block overflow-hidden pb-[0.04em]">
            <span
              className="vt-rise vt-glow text-[18vw] tracking-wide sm:text-[13vw] lg:text-[10rem]"
              style={{ ["--vt-delay" as string]: "100ms" }}
            >
              {talent.name}
            </span>
          </span>
        </h1>

        {talent.tagline && (
          <p
            className="vt-fade-up mt-5 max-w-2xl text-lg font-light text-white/80 md:text-2xl"
            style={{ ["--vt-delay" as string]: "300ms" }}
          >
            {talent.tagline}
          </p>
        )}

        <ul
          className="vt-fade-up mt-10 flex flex-wrap gap-x-8 gap-y-3 border-t border-white/15 pt-6 text-xs uppercase tracking-[0.2em] text-white/70 sm:text-sm"
          style={{ ["--vt-delay" as string]: "450ms" }}
        >
          {talent.location && (
            <li className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-gold" aria-hidden="true" />
              <span>{talent.location}</span>
            </li>
          )}
          {(talent.stats ?? []).map((stat) => {
            const Icon = STAT_ICONS[stat.key];
            return (
              <li key={stat.key} className="flex items-center gap-2">
                <Icon className="h-4 w-4 text-gold" aria-hidden="true" />
                <span>
                  {stat.value.toLocaleString("en-GB")} {stat.label}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
