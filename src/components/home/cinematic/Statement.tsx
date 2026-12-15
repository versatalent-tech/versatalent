"use client";

import { useRef } from "react";
import Link from "next/link";
import { useScrollVar } from "@/components/motion/useScrollVar";
import { pillClass } from "./SectionHeading";

// Words light up one by one as the statement scrolls through the screen
const WORDS: { text: string; gold?: boolean }[] = [
  { text: "Our", gold: true },
  { text: "roster", gold: true },
  { text: "shapes" },
  { text: "culture" },
  { text: "across" },
  { text: "music," },
  { text: "fashion," },
  { text: "film," },
  { text: "sport" },
  { text: "and" },
  { text: "food" },
  { text: "with" },
  { text: "originality", gold: true },
  { text: "&", gold: true },
  { text: "excellence" },
];

export function Statement() {
  const box = useRef<HTMLDivElement>(null);
  useScrollVar(box, { start: 0.85, end: 0.25 });
  const n = WORDS.length;

  return (
    <section aria-labelledby="statement-heading" className="vt-grain bg-[#0a0a0b] py-28 text-white md:py-40">
      <div ref={box} className="container mx-auto px-4 text-center" style={{ ["--p" as string]: "1" }}>
        <p className="mb-8 text-xs font-semibold uppercase tracking-[0.3em] text-white/60" data-reveal>
          The people behind VersaTalent
        </p>
        <h2 id="statement-heading" className="vt-glow mx-auto max-w-6xl font-display text-5xl leading-[0.95] tracking-wide sm:text-7xl lg:text-8xl" data-no-reveal>
          {WORDS.map((w, i) => (
            <span
              key={i}
              className={w.gold ? "text-gold" : "text-white"}
              // 0.18 until the scroll reaches this word, then fully lit
              style={{ opacity: `calc(0.18 + 0.82 * clamp(0, var(--p) * ${n + 2} - ${i}, 1))` }}
            >
              {w.text}{" "}
            </span>
          ))}
        </h2>
        <div className="mt-12" data-reveal>
          <Link href="/talents" className={pillClass("solid")}>
            Meet the talent
          </Link>
        </div>
      </div>
    </section>
  );
}
