import Image from "next/image";
import Link from "next/link";
import type { HomePhoto } from "@/lib/talents/home-photos";
import { pillClass } from "./SectionHeading";

function PhotoStrip({ photos }: { photos: HomePhoto[] }) {
  // Two copies side by side: the strip moves left by one copy, then repeats
  const card = "relative h-[30vh] min-h-[190px] max-h-[330px] aspect-[3/4] flex-shrink-0 overflow-hidden rounded-sm";
  return (
    <div
      className="vt-marquee-wrap relative w-full overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]"
      data-no-reveal
    >
      <ul className="vt-marquee flex w-max gap-4" style={{ ["--vt-marquee-duration" as string]: "70s" }}>
        {[0, 1].map((copy) =>
          photos.map((photo, i) => (
            <li key={`${copy}-${photo.src}`} className={card} aria-hidden={copy === 1 ? true : undefined}>
              <Image
                // Portfolio photos on Google Drive refuse requests that say which page they're on
                referrerPolicy="no-referrer"
                src={photo.src}
                alt={copy === 1 ? "" : photo.alt}
                fill
                sizes="(max-width: 768px) 45vw, 250px"
                quality={70}
                priority={copy === 0 && i < 4}
                className="object-cover grayscale-[35%] transition duration-500 hover:grayscale-0"
              />
              <span className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
            </li>
          )),
        )}
      </ul>
    </div>
  );
}

/** Home hero: a huge headline over a moving strip of the talents' portfolio photos, then the two ways in */
export function Hero({ photos }: { photos: HomePhoto[] }) {
  return (
    <section
      aria-labelledby="home-hero-heading"
      className="vt-grain relative -mt-20 flex min-h-[100svh] flex-col overflow-hidden bg-[#0a0a0b] pt-28 text-white"
    >
      {/* Gold light bleeding in at the edges, like a lens */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_left,rgba(212,175,55,0.16),transparent_45%),radial-gradient(ellipse_at_right,rgba(212,175,55,0.12),transparent_45%)]"
      />

      <div className="relative flex flex-1 flex-col justify-center gap-10 pb-10">
        <h1 id="home-hero-heading" className="px-4 text-center font-display leading-[0.85] tracking-wide">
          <span className="block overflow-hidden pb-[0.04em]">
            <span className="vt-rise vt-glow text-[19vw] sm:text-[16vw] lg:text-[11.5rem]" style={{ ["--vt-delay" as string]: "0ms" }}>
              Versa<span className="text-gold">Talent</span>
            </span>
          </span>
          <span className="sr-only">: where talent meets opportunity</span>
        </h1>

        {photos.length > 0 && (
          <div className="vt-fade-up" style={{ ["--vt-delay" as string]: "250ms" }}>
            <PhotoStrip photos={photos} />
          </div>
        )}

        <div className="container mx-auto flex flex-col items-center gap-7 px-4 text-center">
          <p className="vt-fade-up max-w-xl text-sm uppercase leading-relaxed tracking-[0.18em] text-white/75" style={{ ["--vt-delay" as string]: "450ms" }}>
            Where talent meets opportunity. Empowering artists, creators and innovators to unleash their full potential.
          </p>
          <div className="vt-fade-up flex flex-col gap-3 sm:flex-row" style={{ ["--vt-delay" as string]: "550ms" }}>
            <Link href="/join" className={pillClass("solid")}>
              Join as Talent
            </Link>
            <Link href="/for-brands" className={pillClass("outline")}>
              Book Our Talent
            </Link>
          </div>
          <p className="vt-fade-up text-[11px] uppercase tracking-[0.25em] text-white/45" style={{ ["--vt-delay" as string]: "650ms" }}>
            Application takes 2 minutes · 48-hour response
          </p>
        </div>
      </div>

      {/* Scroll cue: a still timecode, not a looping animation */}
      <div aria-hidden="true" className="relative pb-6 text-center font-mono text-[11px] tracking-[0.4em] text-white/40">
        3 · · 2 · · 1 · · <span className="text-gold">0</span> · · scroll
      </div>
    </section>
  );
}
