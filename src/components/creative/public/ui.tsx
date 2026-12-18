import Link from "next/link";
import type { ReactNode } from "react";
import type { PublicDay, PublicModel, PublicPackage } from "@/lib/db/repositories/creative-public";

/** Shared building blocks for the public /creative pages (server components) */

const TZ = "Europe/London";

export const gbp = (pence: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: pence % 100 === 0 ? 0 : 2 }).format(pence / 100);

export const longDate = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));
export const shortTime = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
export const monthLabel = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, month: "long", year: "numeric" }).format(new Date(iso));
export const londonDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));

export const METHOD_NAMES: Record<string, string> = {
  in_person: "Attend in person",
  remote: "Remote production",
  private: "Private production",
};

export function Section({ id, eyebrow, title, intro, children, tone = "black" }: { id?: string; eyebrow?: string; title: string; intro?: ReactNode; children: ReactNode; tone?: "black" | "charcoal" }) {
  const headingId = id ? `${id}-heading` : undefined;
  return (
    <section id={id} aria-labelledby={headingId} className={`${tone === "charcoal" ? "bg-charcoal" : "bg-black"} scroll-mt-28 py-16 md:py-24`}>
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        {eyebrow && <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-gold">{eyebrow}</p>}
        <h2 id={headingId} className="font-creative-display text-4xl tracking-wide text-white md:text-5xl">
          {title}
        </h2>
        {intro && <div className="mt-4 max-w-2xl text-base leading-relaxed text-gray-300">{intro}</div>}
        <div className="mt-10">{children}</div>
      </div>
    </section>
  );
}

export function PageIntro({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="bg-black pb-6 pt-12 md:pt-16">
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-gold">VersaTalent Creative</p>
        <h1 className="font-creative-display text-5xl tracking-wide text-white md:text-6xl">{title}</h1>
        {children && <div className="mt-4 max-w-2xl text-base leading-relaxed text-gray-300">{children}</div>}
      </div>
    </header>
  );
}

export function CtaLink({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: "primary" | "outline" | "text" }) {
  const styles = {
    primary: "bg-gold text-black hover:bg-gold-50",
    outline: "border border-white/40 text-white hover:border-gold hover:text-gold",
    text: "text-gold underline-offset-4 hover:underline px-0",
  }[variant];
  return (
    <Link
      href={href}
      className={`inline-flex min-h-11 items-center justify-center px-6 py-3 text-sm font-semibold uppercase tracking-wider transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-black ${styles}`}
    >
      {children}
    </Link>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <div className="border border-white/15 p-6 text-gray-300">{children}</div>;
}

function priceLine(p: PublicPackage) {
  const price = p.promoPricePence ?? p.pricePence;
  return (
    <p className="mt-3 text-white">
      {p.pricing === "from" && <span className="mr-1 text-sm text-gray-400">from</span>}
      <span className="font-creative-display text-4xl tracking-wide">{gbp(price)}</span>
      {p.promoPricePence !== null && <span className="ml-2 text-sm text-gray-400 line-through">{gbp(p.pricePence)}</span>}
    </p>
  );
}

/** What a package includes, from its own fields (the spec's facts, nothing invented) */
export function packageFacts(p: PublicPackage): string[] {
  if (p.inclusions.length) return p.inclusions;
  return [
    `${p.modelCount} ${p.modelCount === 1 ? "model" : "models"}`,
    p.sessionMinutes ? `${p.sessionMinutes}-minute session` : null,
    p.photos ? `${p.photos} edited photographs` : null,
    p.videos ? `${p.videos} edited ${p.videos === 1 ? "video" : "videos"}` : null,
    p.outfits ? `Up to ${p.outfits} outfits` : null,
    p.creativeDirection ? "Creative direction" : null,
    p.consultation ? "Pre-production consultation" : null,
    p.licence,
  ].filter((x): x is string => !!x);
}

export function PackageCard({ pkg, detailed = false, action }: { pkg: PublicPackage; detailed?: boolean; action?: ReactNode }) {
  return (
    <article className="flex h-full flex-col border border-white/15 border-t-gold p-6" aria-labelledby={`pkg-${pkg.slug}`} data-testid={`public-package-${pkg.slug}`}>
      {pkg.imageUrl && (
        <div className="-mx-6 -mt-6 mb-6 aspect-[3/2] overflow-hidden bg-charcoal">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pkg.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        </div>
      )}
      <h3 id={`pkg-${pkg.slug}`} className="font-creative-display text-3xl tracking-wide text-white">
        {pkg.name}
      </h3>
      {priceLine(pkg)}
      {pkg.summary && <p className="mt-3 text-sm text-gray-300">{pkg.summary}</p>}
      <ul className="mt-5 flex-1 space-y-2 text-sm text-gray-200">
        {packageFacts(pkg).map((f) => (
          <li key={f} className="flex gap-2">
            <span aria-hidden className="mt-2 h-1 w-3 flex-shrink-0 bg-gold" />
            <span>{f}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-gray-400">{pkg.methods.map((m) => METHOD_NAMES[m] ?? m).join(" · ")}</p>
      {detailed && pkg.description && <p className="mt-4 whitespace-pre-line text-sm text-gray-300">{pkg.description}</p>}
      {detailed && pkg.deliveryDays && <p className="mt-2 text-xs text-gray-400">Edited content delivered within {pkg.deliveryDays} days of the shoot.</p>}
      {detailed && pkg.addons.length > 0 && (
        <details className="mt-4 text-sm text-gray-300">
          <summary className="cursor-pointer text-gold">Optional extras</summary>
          <ul className="mt-2 space-y-1">
            {pkg.addons.map((a) => (
              <li key={a.slug} className="flex justify-between gap-4">
                <span>{a.name}</span>
                <span className="whitespace-nowrap text-gray-400">
                  {a.pricing === "quote" || a.pricePence === null ? "On request" : `${a.pricing === "from" ? "from " : ""}${gbp(a.pricePence)}${a.pricing === "per_unit" ? " each" : ""}`}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {action && <div className="mt-6">{action}</div>}
    </article>
  );
}

const STATUS_STYLES: Record<string, string> = {
  accepting: "border-gold text-gold",
  awaiting_confirmation: "border-white/40 text-white",
  confirmed: "border-green-400 text-green-300",
  limited: "border-gold text-gold",
  fully_booked: "border-white/30 text-gray-400",
  closed: "border-white/30 text-gray-400",
  postponed: "border-amber-400 text-amber-300",
  cancelled: "border-red-400 text-red-300",
};

export function DayCard({ day, action }: { day: PublicDay; action?: ReactNode }) {
  const past = day.state.status === "cancelled" || day.state.status === "postponed";
  return (
    <article className="border border-white/15 p-5 md:p-6" aria-labelledby={`day-${day.id}`} data-testid={`public-day-${day.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-gray-300">
            <time dateTime={day.startsAt}>{longDate(day.startsAt)}</time> · {shortTime(day.startsAt)}–{shortTime(day.endsAt)}
            {day.city && ` · ${day.city}`}
          </p>
          <h3 id={`day-${day.id}`} className={`mt-1 font-creative-display text-3xl tracking-wide ${past ? "text-gray-400" : "text-white"}`}>
            {day.theme ?? day.title}
          </h3>
          {day.theme && day.title !== day.theme && <p className="text-sm text-gray-400">{day.title}</p>}
        </div>
        <span className={`border px-3 py-1 text-xs font-semibold uppercase tracking-wider ${STATUS_STYLES[day.state.status]}`}>{day.state.label}</span>
      </div>
      {day.description && <p className="mt-3 text-sm text-gray-300">{day.description}</p>}
      <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {day.packages.length > 0 && (
          <div>
            <dt className="text-xs uppercase tracking-wider text-gray-500">Packages</dt>
            <dd className="text-gray-200">{day.packages.map((p) => p.name).join(", ")}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs uppercase tracking-wider text-gray-500">How you take part</dt>
          <dd className="text-gray-200">{day.methods.map((m) => METHOD_NAMES[m] ?? m).join(" or ")}</dd>
        </div>
        {day.models.length > 0 && (
          <div>
            <dt className="text-xs uppercase tracking-wider text-gray-500">{day.castingPolicy === "admin_led" ? "Models on the day (we cast with your preferences)" : "Models"}</dt>
            <dd className="text-gray-200">{day.models.map((m) => m.name).join(", ")}</dd>
          </div>
        )}
        {day.totalSessions > 0 && !past && (
          <div>
            <dt className="text-xs uppercase tracking-wider text-gray-500">Sessions</dt>
            <dd className="text-gray-200">
              {day.openSessions} of {day.totalSessions} available
              {day.sessionMinutes.length > 0 && ` · ${day.sessionMinutes.join(" or ")} minutes`}
            </dd>
          </div>
        )}
        {day.methods.includes("remote") && day.garmentDeadline && !past && (
          <div>
            <dt className="text-xs uppercase tracking-wider text-gray-500">Remote: garments due</dt>
            <dd className="text-gray-200">{longDate(day.garmentDeadline)}</dd>
          </div>
        )}
      </dl>
      {day.state.conditional && !past && day.state.status !== "closed" && (
        <p className="mt-4 text-xs text-gray-400">
          This production goes ahead once enough brands have booked. Until then reservations are conditional, and we’ll tell you as soon as it’s confirmed.
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </article>
  );
}

export function ModelCard({ model, detailed = false }: { model: PublicModel; detailed?: boolean }) {
  const measurements = Object.entries(model.measurements);
  return (
    <article id={`creative-model-${model.id}`} className="flex h-full scroll-mt-28 flex-col" aria-labelledby={`model-${model.id}`} data-testid={`public-model-${model.id}`}>
      <div className="aspect-[3/4] overflow-hidden bg-charcoal">
        {model.imageSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={model.imageSrc} alt={model.name} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center font-creative-display text-5xl text-white/20" aria-hidden>
            {model.name.slice(0, 1)}
          </div>
        )}
      </div>
      <h3 id={`model-${model.id}`} className="mt-3 font-creative-display text-2xl tracking-wide text-white">
        {model.name}
      </h3>
      {model.categories.length > 0 && <p className="text-xs uppercase tracking-wider text-gold">{model.categories.join(" · ")}</p>}
      {detailed && (
        <>
          {measurements.length > 0 && (
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              {measurements.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2 border-b border-white/10 py-1">
                  <dt className="text-gray-400">{k}</dt>
                  <dd className="text-gray-100">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {model.bio && <p className="mt-3 text-sm text-gray-300">{model.bio}</p>}
          {model.experience && <p className="mt-2 text-sm text-gray-400">{model.experience}</p>}
          {model.portfolio.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label={`${model.name}: portfolio`}>
              {model.portfolio.slice(0, 6).map((url, i) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noopener noreferrer" className="block h-16 w-16 overflow-hidden border border-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt={`${model.name}, portfolio image ${i + 1}`} loading="lazy" className="h-full w-full object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </article>
  );
}
