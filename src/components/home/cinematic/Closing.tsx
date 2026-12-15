import Link from "next/link";
import { ArrowUpRight, Mail, Phone } from "lucide-react";

const ROUTES = [
  { label: "Brands & bookings", title: "Book our talent", text: "Tell us about your project and we’ll match you with the right artist.", href: "/for-brands" },
  { label: "Talent", title: "Apply to join", text: "Two minutes to apply, and an answer within 48 hours.", href: "/join" },
  { label: "Anything else", title: "Contact us", text: "Questions, partnerships or press: we’ll get back to you within 48 hours.", href: "/contact" },
];

/** Closing section: a big line on the left, the ways to reach us on the right */
export function Closing() {
  return (
    <section aria-labelledby="closing-heading" className="vt-grain border-t border-white/10 bg-[#0a0a0b] py-24 text-white md:py-32">
      <div className="container mx-auto grid gap-14 px-4 lg:grid-cols-2">
        <div>
          <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
            Get in touch
          </p>
          <h2 id="closing-heading" className="vt-glow font-display text-6xl leading-[0.9] tracking-wide sm:text-7xl lg:text-8xl">
            Ready to get <span className="text-gold">started?</span>
          </h2>
          <ul className="mt-10 space-y-3 text-sm text-white/70" data-reveal>
            <li className="flex items-center gap-3">
              <Mail className="h-4 w-4 text-gold" aria-hidden="true" />
              <a href="mailto:versatalent.management@gmail.com" className="hover:text-gold">
                versatalent.management@gmail.com
              </a>
            </li>
            <li className="flex items-center gap-3">
              <Phone className="h-4 w-4 text-gold" aria-hidden="true" />
              <a href="tel:+447714688007" className="hover:text-gold">
                +44 7714688007
              </a>
            </li>
          </ul>
        </div>
        <ul className="border-b border-white/10" data-reveal-group>
          {ROUTES.map((r) => (
            <li key={r.href} className="border-t border-white/10">
              <Link href={r.href} className="group grid grid-cols-[1fr_auto] items-center gap-6 py-7">
                <span>
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.3em] text-white/45">{r.label}</span>
                  <span className="mt-2 block font-display text-4xl tracking-wide text-white transition-colors group-hover:text-gold">{r.title}</span>
                  <span className="mt-1 block text-sm text-white/55">{r.text}</span>
                </span>
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 transition-colors duration-300 group-hover:border-gold group-hover:bg-gold group-hover:text-black">
                  <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
