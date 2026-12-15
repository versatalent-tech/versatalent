import Link from "next/link";
import { ArrowUpRight, Camera, ChefHat, Clapperboard, Music, Sparkles, Trophy } from "lucide-react";
import { SectionHeading } from "./SectionHeading";

const INDUSTRIES = [
  { icon: Clapperboard, title: "Acting", text: "From commercial actors to dramatic performers, we represent talent for film, television, and theatre.", href: "/talents?industry=acting" },
  { icon: Camera, title: "Modeling", text: "Our models work with fashion brands, commercial campaigns, and editorial publications worldwide.", href: "/talents?industry=modeling" },
  { icon: Music, title: "Music", text: "Singer-songwriters, producers, and musicians who create captivating sonic experiences.", href: "/talents?industry=music" },
  { icon: ChefHat, title: "Culinary Arts", text: "Innovative chefs and culinary creators defining the future of food experiences.", href: "/talents?industry=culinary" },
  { icon: Trophy, title: "Sports", text: "Athletes who excel in their disciplines and represent brands with professionalism.", href: "/talents?industry=sports" },
  { icon: Sparkles, title: "More", text: "We're always open to representing exceptional talent from emerging creative fields.", href: "/join" },
];

/** Industries covered, as bordered cards (the reference's "services") */
export function Industries() {
  return (
    <section aria-labelledby="industries-heading" className="vt-grain bg-[#0a0a0b] py-24 text-white md:py-32">
      <div className="container mx-auto px-4">
        <SectionHeading
          id="industries-heading"
          label="Industries covered"
          title={
            <>
              Beyond <span className="text-gold">one stage</span>
            </>
          }
          aside="VersaTalent represents exceptional individuals across a diverse range of creative and performance industries."
        />
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" data-reveal-group>
          {INDUSTRIES.map(({ icon: Icon, title, text, href }) => (
            <li key={title}>
              <Link
                href={href}
                className="group flex h-full flex-col rounded-md border border-white/10 bg-white/[0.02] p-7 transition-colors duration-300 hover:border-gold/60 hover:bg-white/[0.04]"
              >
                <span className="flex items-center justify-between">
                  <span className="flex h-12 w-12 items-center justify-center rounded-md border border-white/10 bg-white/[0.04] text-gold transition-colors group-hover:border-gold/50">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <ArrowUpRight className="h-5 w-5 text-white/30 transition duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-gold" aria-hidden="true" />
                </span>
                <h3 className="mt-14 text-xl font-semibold text-white">{title}</h3>
                <p className="mt-3 text-sm uppercase leading-relaxed tracking-wide text-white/55">{text}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
