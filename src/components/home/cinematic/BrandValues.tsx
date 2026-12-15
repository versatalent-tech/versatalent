const VALUES = ["Excellence", "Opportunity", "People", "Development", "Community Impact"];

/** The brand kit's values: a gold label, then the five values between thin gold rules */
export function BrandValues() {
  return (
    <section aria-labelledby="values-heading" className="border-y border-gold/30 bg-charcoal text-white">
      <div className="container mx-auto flex flex-col gap-6 px-4 py-10 lg:flex-row lg:items-center lg:gap-12">
        <h2
          id="values-heading"
          data-no-reveal
          className="shrink-0 text-xs font-semibold uppercase tracking-[0.35em] text-gold"
        >
          Brand values
        </h2>
        <ul className="flex flex-wrap items-center gap-x-6 gap-y-3 lg:flex-1 lg:justify-between" data-reveal-group>
          {VALUES.map((value, i) => (
            <li key={value} className="flex items-center gap-6">
              {i > 0 && <span aria-hidden="true" className="hidden h-6 w-px bg-gold/50 sm:block" />}
              <span className="font-display text-2xl tracking-[0.12em] md:text-3xl">{value}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
