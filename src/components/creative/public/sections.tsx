import type { Faq, PortfolioItem, Testimonial } from "@/lib/db/repositories/creative-public";
import type { SiteContent } from "@/lib/creative/public-schemas";

/** Content sections shared by the /creative pages (server components) */

export function StepsList({ steps }: { steps: { title: string; text: string }[] }) {
  return (
    <ol className="grid gap-x-8 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-4">
          <span className="font-creative-display text-5xl leading-none text-gold" aria-hidden>
            {i + 1}
          </span>
          <div>
            <h3 className="font-creative-display text-2xl tracking-wide text-white">
              <span className="sr-only">Step {i + 1}: </span>
              {s.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-gray-300">{s.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function FaqList({ items }: { items: Faq[] }) {
  return (
    <div className="divide-y divide-white/10 border-y border-white/10">
      {items.map((f) => (
        <details key={f.id} className="group py-5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-left font-semibold text-white focus:outline-none focus-visible:text-gold">
            {f.question}
            <span aria-hidden className="text-2xl text-gold transition-transform group-open:rotate-45">+</span>
          </summary>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-gray-300">{f.answer}</p>
        </details>
      ))}
    </div>
  );
}

export function TestimonialList({ items }: { items: Testimonial[] }) {
  return (
    <div className="grid gap-8 md:grid-cols-2">
      {items.map((t) => (
        <figure key={t.id} className="border-l-2 border-gold pl-6">
          <blockquote className="text-lg leading-relaxed text-gray-100">“{t.quote}”</blockquote>
          <figcaption className="mt-4 flex items-center gap-3 text-sm text-gray-400">
            {t.image_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={t.image_url} alt="" loading="lazy" className="h-10 w-10 rounded-full object-cover" />
            )}
            <span>
              <span className="font-semibold text-white">{t.name}</span>
              {[t.role, t.brand].filter(Boolean).length > 0 && `, ${[t.role, t.brand].filter(Boolean).join(", ")}`}
            </span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

export function PortfolioGrid({ items }: { items: PortfolioItem[] }) {
  return (
    <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((p) => (
        <li key={p.id}>
          <figure>
            <div className="aspect-[4/5] overflow-hidden bg-charcoal">
              {p.video_url ? (
                <video src={p.video_url} poster={p.image_url} controls preload="none" className="h-full w-full object-cover">
                  <track kind="captions" />
                </video>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.image_url} alt={p.image_alt ?? p.title} loading="lazy" className="h-full w-full object-cover transition-transform duration-500 hover:scale-105" />
              )}
            </div>
            <figcaption className="mt-3">
              <span className="font-creative-display text-xl tracking-wide text-white">{p.title}</span>
              {p.brand && <span className="block text-xs uppercase tracking-wider text-gold">{p.brand}</span>}
              {p.description && <span className="mt-1 block text-sm text-gray-400">{p.description}</span>}
              {p.talents.length > 0 && (
                <span className="mt-1 block text-sm text-gray-300">
                  With{" "}
                  {p.talents.map((t, i) => (
                    <span key={t.id}>
                      {i > 0 && (i === p.talents.length - 1 ? " and " : ", ")}
                      <a href={`/talents/${t.id}`} className="text-white underline decoration-gold underline-offset-4 hover:text-gold">
                        {t.name}
                      </a>
                    </span>
                  ))}
                </span>
              )}
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}

export function ContactBlock({ contact }: { contact: SiteContent["contact"] }) {
  return (
    <section id="contact" aria-labelledby="contact-heading" className="scroll-mt-28 border-t border-white/10 bg-charcoal py-16">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 md:flex-row md:items-end md:justify-between md:px-8">
        <div>
          <h2 id="contact-heading" className="font-creative-display text-4xl tracking-wide text-white">
            {contact.heading}
          </h2>
          {contact.text && <p className="mt-3 max-w-xl text-gray-300">{contact.text}</p>}
        </div>
        <address className="not-italic text-gray-200">
          {contact.email && (
            <a href={`mailto:${contact.email}`} className="block text-lg text-gold underline-offset-4 hover:underline">
              {contact.email}
            </a>
          )}
          {contact.phone && (
            <a href={`tel:${contact.phone.replace(/\s+/g, "")}`} className="mt-1 block hover:text-gold">
              {contact.phone}
            </a>
          )}
        </address>
      </div>
    </section>
  );
}
