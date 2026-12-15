import type { ReactNode } from "react";

/**
 * The cinematic section opening: a small gold label, a big headline, and
 * optionally a short note and/or an action on the right.
 */
export function SectionHeading({
  label,
  title,
  aside,
  action,
  id,
  align = "split",
}: {
  label: string;
  title: ReactNode;
  aside?: ReactNode;
  action?: ReactNode;
  id?: string;
  align?: "split" | "center";
}) {
  if (align === "center") {
    return (
      <div className="mx-auto mb-14 max-w-4xl text-center">
        <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
          {label}
        </p>
        <h2 id={id} className="vt-glow font-display text-5xl leading-[0.92] tracking-wide text-white sm:text-6xl lg:text-7xl">
          {title}
        </h2>
        {aside && (
          <div className="mx-auto mt-6 max-w-2xl text-base text-white/60" data-reveal>
            {aside}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="mb-14 grid items-end gap-8 lg:grid-cols-[1fr_auto]">
      <div>
        <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
          {label}
        </p>
        <h2 id={id} className="vt-glow max-w-4xl font-display text-5xl leading-[0.92] tracking-wide text-white sm:text-6xl lg:text-7xl">
          {title}
        </h2>
      </div>
      {(aside || action) && (
        <div className="flex max-w-sm flex-col items-start gap-5 lg:items-end lg:text-right" data-reveal>
          {aside && <div className="text-sm uppercase leading-relaxed tracking-wide text-white/60">{aside}</div>}
          {action}
        </div>
      )}
    </div>
  );
}

/** Rounded pill link, the reference's button shape, in brand colours */
export function pillClass(kind: "solid" | "outline" = "solid") {
  return kind === "solid"
    ? "inline-flex items-center justify-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-semibold uppercase tracking-wider text-black transition-colors duration-200 hover:bg-gold"
    : "inline-flex items-center justify-center gap-2 rounded-full border border-white/25 px-7 py-3.5 text-sm font-semibold uppercase tracking-wider text-white transition-colors duration-200 hover:border-gold hover:text-gold";
}
