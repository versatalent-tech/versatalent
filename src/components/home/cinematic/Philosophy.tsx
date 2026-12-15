"use client";

import { useRef } from "react";
import Image from "next/image";
import { useScrollVar } from "@/components/motion/useScrollVar";
import type { HomePhoto } from "@/lib/talents/home-photos";
import { SectionHeading } from "./SectionHeading";

const POINTS = [
  {
    n: "01",
    title: "Discover",
    text: "We find artists, creators and performers with something to say, from first gigs to established careers.",
  },
  {
    n: "02",
    title: "Develop",
    text: "Career guidance, training and introductions that turn talent into a profession.",
  },
  {
    n: "03",
    title: "Represent",
    text: "We put our roster in front of the brands, venues and productions that fit them.",
  },
];

/**
 * What VersaTalent stands for: up to three portfolio photos fanned like prints
 * on a table (they spread as the section scrolls in) and three numbered points.
 * Without photos, the points stand on their own.
 */
export function Philosophy({ photos }: { photos: HomePhoto[] }) {
  const stackPhotos = photos.slice(0, 3);
  const stack = useRef<HTMLDivElement>(null);
  useScrollVar(stack, { start: 1, end: 0.35 });

  return (
    <section
      aria-labelledby="philosophy-heading"
      className="vt-grain bg-[#0a0a0b] py-24 text-white md:py-32"
    >
      <div className="container mx-auto px-4">
        <SectionHeading
          id="philosophy-heading"
          label="We are — talent, craft, opportunity"
          title={
            <>
              Where talent meets <span className="text-gold">opportunity</span>
            </>
          }
        />

        <div
          className={`grid items-center gap-16 ${stackPhotos.length ? "lg:grid-cols-[1.1fr_0.9fr]" : ""}`}
        >
          {stackPhotos.length > 0 && (
            <div
              ref={stack}
              className="relative mx-auto aspect-[4/3] w-full max-w-xl"
              style={{ ["--p" as string]: "1" }}
              data-no-reveal
            >
              {stackPhotos.map((photo, i) => {
                // Spread -1, 0, 1 (or -0.5, 0.5 for two, 0 for one); the middle one on top
                const spread = i - (stackPhotos.length - 1) / 2;
                return (
                  <div
                    key={photo.src}
                    className="absolute inset-y-0 left-1/2 w-[62%] overflow-hidden rounded-sm border border-white/10 shadow-2xl shadow-black/60"
                    style={{
                      zIndex: 3 - Math.round(Math.abs(spread) * 2),
                      transform: `translateX(calc(-50% + ${spread} * var(--p) * 26%)) rotate(calc(${spread} * var(--p) * 5deg))`,
                    }}
                  >
                    <Image
                // Portfolio photos on Google Drive refuse requests that say which page they're on
                referrerPolicy="no-referrer"
                      key={photo.src}
                      src={photo.src}
                      alt={photo.alt}
                      fill
                      sizes="(max-width: 1024px) 60vw, 360px"
                      quality={70}
                      className="object-cover"
                    />
                  </div>
                );
              })}
            </div>
          )}

          <ol className="space-y-10" data-reveal-group>
            {POINTS.map((p) => (
              <li
                key={p.n}
                className="grid grid-cols-[auto_1fr] gap-x-6 border-t border-white/10 pt-6"
              >
                <span className="font-mono text-sm text-gold">{p.n}</span>
                <div>
                  <h3 className="font-display text-3xl tracking-wide text-white">
                    {p.title}
                  </h3>
                  <p className="mt-2 max-w-md text-sm uppercase leading-relaxed tracking-wide text-white/60">
                    {p.text}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
