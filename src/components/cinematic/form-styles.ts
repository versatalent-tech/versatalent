/**
 * Form fields on the dark cinematic pages (contact, join): hairline borders,
 * white text, a gold edge when focused.
 */
export const FIELD =
  "block w-full rounded-sm border border-white/15 bg-white/[0.03] px-4 py-3 text-base text-white placeholder:text-white/35 transition-colors focus:border-gold focus:outline-none focus-visible:ring-1 focus-visible:ring-gold";

/** The same, for a select (keeps the options readable on every system) */
export const SELECT = `${FIELD} [&>option]:bg-charcoal [&>option]:text-white`;

export const LABEL = "mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-white/60";

/** Full-width submit button in the home page's pill shape */
export const SUBMIT =
  "inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-semibold uppercase tracking-wider text-black transition-colors duration-200 hover:bg-gold";
