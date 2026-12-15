import Link from "next/link";
import { ArrowUpRight, CalendarHeart, Clapperboard, Headphones, Sparkle, Users, Video } from "lucide-react";
import { SectionHeading } from "./SectionHeading";

type Area = { icon: typeof Users; title: string; text: string; href: string };

// The brand kit's six business areas
function areas(creativeOn: boolean): Area[] {
  return [
    { icon: Users, title: "Talent Management", text: "Career guidance, bookings and representation for artists, creators and performers.", href: "/talents" },
    { icon: Sparkle, title: "Model Agency", text: "Models for fashion brands, commercial campaigns, runway and editorial.", href: "/talents?industry=modeling" },
    { icon: Headphones, title: "Music & DJs", text: "DJs, singers, producers and musicians for venues, events and brands.", href: "/talents?industry=music" },
    { icon: Clapperboard, title: "Acting & Media", text: "Actors and presenters for film, television, theatre and online content.", href: "/talents?industry=acting" },
    { icon: CalendarHeart, title: "Events & Experiences", text: "Nights, shows and experiences that put our roster in front of an audience.", href: "/events" },
    { icon: Video, title: "Creative Production", text: "Shoots and campaigns from collection to final content, with our talent in front of the camera.", href: creativeOn ? "/creative" : "/for-brands" },
  ];
}

/** The brand kit's business areas, as bordered cards (the reference's "services") */
export function Industries({ creativeOn = false }: { creativeOn?: boolean }) {
  return (
    <section aria-labelledby="industries-heading" className="vt-grain bg-black py-24 text-white md:py-32">
      <div className="container mx-auto px-4">
        <SectionHeading
          id="industries-heading"
          label="Business areas"
          title={
            <>
              Beyond <span className="text-gold">one stage</span>
            </>
          }
          aside="VersaTalent represents exceptional individuals across a diverse range of creative and performance industries."
        />
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" data-reveal-group>
          {areas(creativeOn).map(({ icon: Icon, title, text, href }) => (
            <li key={title}>
              <Link
                href={href}
                className="group flex h-full flex-col rounded-md border border-white/10 bg-charcoal p-7 transition-colors duration-300 hover:border-gold/60"
              >
                <span className="flex items-center justify-between">
                  <span className="flex h-12 w-12 items-center justify-center rounded-md border border-gold/30 text-gold transition-colors group-hover:border-gold/70">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <ArrowUpRight className="h-5 w-5 text-white/30 transition duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-gold" aria-hidden="true" />
                </span>
                <h3 className="mt-14 text-sm font-semibold uppercase tracking-[0.2em] text-white">{title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-white/60">{text}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
