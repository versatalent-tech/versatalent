import type { ReactNode } from "react";

/**
 * The opening of a listing page (talent, events) in the home page's style:
 * a gold label, a huge headline rising out of a mask, and a short intro.
 * Sits under the see-through header, on black, with film grain.
 */
export function PageIntro({ label, title, intro }: { label: string; title: ReactNode; intro?: ReactNode }) {
  return (
    <section className="vt-grain relative -mt-20 overflow-hidden bg-black pb-14 pt-40 text-white md:pb-20 md:pt-48">
      {/* Gold light bleeding in at the edges, like a lens */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_left_top,rgba(212,175,55,0.13),transparent_50%),radial-gradient(ellipse_at_right,rgba(212,175,55,0.07),transparent_45%)]"
      />
      <div className="container mx-auto px-4">
        <p
          className="vt-fade-up mb-6 flex items-center gap-4 text-xs font-semibold uppercase tracking-[0.35em] text-gold"
          style={{ ["--vt-delay" as string]: "0ms" }}
        >
          <span aria-hidden="true" className="h-px w-10 bg-gold/70" />
          {label}
        </p>
        <h1 className="font-display leading-[0.85]">
          <span className="block overflow-hidden pb-[0.04em]">
            <span
              className="vt-rise vt-glow text-[19vw] tracking-wide sm:text-[14vw] lg:text-[11rem]"
              style={{ ["--vt-delay" as string]: "100ms" }}
            >
              {title}
            </span>
          </span>
        </h1>
        {intro && (
          <p
            className="vt-fade-up mt-8 max-w-xl text-base text-white/65 md:text-lg"
            style={{ ["--vt-delay" as string]: "300ms" }}
          >
            {intro}
          </p>
        )}
      </div>
    </section>
  );
}
