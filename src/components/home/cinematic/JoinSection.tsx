"use client";

import { useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { useScrollVar } from "@/components/motion/useScrollVar";
import { pillClass } from "./SectionHeading";
import type { HomePhoto } from "@/lib/talents/home-photos";

/** "Join the roster": headline and button, then a large portfolio photo that opens up as it scrolls in */
export function JoinSection({ photo }: { photo?: HomePhoto }) {
  const frame = useRef<HTMLDivElement>(null);
  useScrollVar(frame, { start: 1, end: 0.25 });

  return (
    <section
      aria-labelledby="join-heading"
      className="vt-grain bg-[#0a0a0b] py-24 text-white md:py-32"
    >
      <div className="container mx-auto px-4">
        <div className="mb-12 grid items-end gap-8 lg:grid-cols-[1fr_auto]">
          <div>
            <p
              className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold"
              data-reveal
            >
              Join us
            </p>
            <h2
              id="join-heading"
              className="vt-glow font-display text-6xl leading-[0.9] tracking-wide sm:text-7xl lg:text-8xl"
            >
              Join the roster
            </h2>
            <p
              className="mt-6 max-w-xl text-sm uppercase leading-relaxed tracking-wide text-white/60"
              data-reveal
            >
              We&apos;re always looking for talent. No upfront fees: we work on
              commission, so we only earn when you do. Apply in two minutes and
              hear back within 48 hours.
            </p>
          </div>
          <div data-reveal>
            <Link href="/join" className={pillClass("solid")}>
              Apply now
            </Link>
          </div>
        </div>

        {photo && (
          <div
            ref={frame}
            className="relative aspect-[16/9] w-full overflow-hidden rounded-md md:aspect-[21/9]"
            style={{
              ["--p" as string]: "1",
              clipPath:
                "inset(calc((1 - var(--p)) * 10%) calc((1 - var(--p)) * 16%) round 8px)",
            }}
            data-no-reveal
          >
            <Image
                // Portfolio photos on Google Drive refuse requests that say which page they're on
                referrerPolicy="no-referrer"
              src={photo.src}
              alt={photo.alt}
              fill
              sizes="(max-width: 1280px) 100vw, 1200px"
              quality={75}
              className="object-cover object-[50%_30%]"
              style={{ transform: "scale(calc(1.12 - var(--p) * 0.12))" }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
          </div>
        )}
      </div>
    </section>
  );
}
