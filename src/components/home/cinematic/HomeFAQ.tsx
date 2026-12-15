import { Plus } from "lucide-react";
import { SectionHeading } from "./SectionHeading";

const FAQS = {
  "For Talent": [
    ["How do I apply to join VersaTalent?", "Getting started is simple! Click on “Join as Talent” and complete our 2-minute application form. We’ll review your submission and respond within 48 hours."],
    ["What industries does VersaTalent represent?", "We represent talent across multiple industries including acting, modeling, music, sports, culinary arts, and emerging creative fields."],
    ["Do I need professional experience?", "While professional experience is valued, we also welcome emerging talent with potential. We look for individuals who are passionate, dedicated, and ready to grow."],
    ["How much does it cost to join?", "There are no upfront fees to join VersaTalent. We operate on a commission basis, only earning when you do."],
  ],
  "For Clients": [
    ["How can I book VersaTalent artists?", "Contact us through our “Book Our Talent” page or call us directly. We’ll discuss your project requirements and match you with the perfect artist."],
    ["What types of projects do your artists work on?", "Our artists work on commercial campaigns, fashion shoots, music productions, live performances, corporate events, film and TV projects, and more."],
    ["How far in advance should I book?", "We recommend booking 2-4 weeks in advance for most projects, though we can often accommodate shorter notice requests."],
    ["Do you work internationally?", "Yes! Our artists are available for international projects. We handle travel coordination, work permits, and logistics."],
  ],
} as const;

/** Frequently asked questions as an accordion (native details, works without JavaScript) */
export function HomeFAQ() {
  return (
    <section aria-labelledby="faq-heading" className="vt-grain bg-[#0a0a0b] py-24 text-white md:py-32">
      <div className="container mx-auto px-4">
        <SectionHeading
          id="faq-heading"
          label="Questions"
          title={
            <>
              Frequently asked <span className="text-gold">questions</span>
            </>
          }
          aside="Everything you need to know about joining VersaTalent or booking our exceptional artists."
        />
        <div className="grid gap-12 lg:grid-cols-2">
          {Object.entries(FAQS).map(([group, items]) => (
            <div key={group}>
              <h3 className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-gold">{group}</h3>
              <div className="border-b border-white/10" data-reveal-group>
                {items.map(([q, a]) => (
                  <details key={q} className="group border-t border-white/10">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-base font-medium text-white transition-colors hover:text-gold [&::-webkit-details-marker]:hidden">
                      {q}
                      <Plus className="h-4 w-4 flex-shrink-0 text-gold transition-transform duration-300 group-open:rotate-45" aria-hidden="true" />
                    </summary>
                    <p className="pb-6 pr-10 text-sm leading-relaxed text-white/60">{a}</p>
                  </details>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
