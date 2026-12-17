import { MainLayout } from "@/components/layout/MainLayout";
import { pageMetadata } from "@/lib/seo";
import { PageIntro } from "@/components/cinematic/PageIntro";
import { SectionHeading } from "@/components/home/cinematic/SectionHeading";
import { Closing } from "@/components/home/cinematic/Closing";

export const metadata = pageMetadata({
  title: "About VersaTalent | Talent Agency in Leeds",
  description: "VersaTalent discovers, develops and promotes exceptional talent across music, sport, fashion, acting and food, from Leeds to the UK and beyond.",
  path: "/about",
});

const VALUES = [
  { title: "Authenticity", text: "We encourage our talent to embrace what makes them unique, and we represent them with honesty and transparency." },
  { title: "Excellence", text: "We maintain the highest standards in both our talent selection and our business practices." },
  { title: "Innovation", text: "We constantly seek new opportunities and creative approaches to talent representation." },
  { title: "Diversity", text: "We celebrate diversity in all forms and are committed to inclusive representation." },
  { title: "Relationships", text: "We value long-term partnerships with both our talent and our industry connections." },
];

export default function AboutPage() {
  return (
    <MainLayout>
      <div className="bg-black text-white">
        <PageIntro
          label="About us"
          title={<>Versa<span className="text-gold">Talent</span></>}
          intro="We discover, develop and promote exceptional talent across music, sport, fashion, acting and food."
        />

        {/* Mission and vision */}
        <section aria-labelledby="mission-heading" className="border-t border-white/10 py-20 md:py-28">
          <div className="container mx-auto grid gap-12 px-4 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
            <div>
              <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                Mission &amp; vision
              </p>
              <h2 id="mission-heading" className="vt-glow font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl lg:text-7xl">
                Authentic <span className="text-gold">representation</span>
              </h2>
            </div>
            <div className="space-y-6 text-lg leading-relaxed text-white/70" data-reveal>
              <p>
                At VersaTalent, our mission is to discover, develop, and promote exceptional talent across various creative
                industries. We believe in the power of authentic representation and are committed to helping our clients find
                opportunities that align with their unique abilities and career aspirations.
              </p>
              <p>
                Our vision is to be the most trusted and innovative talent agency in the industry, known for our personalized
                approach, integrity, and the consistent quality of our talent roster.
              </p>
            </div>
          </div>
        </section>

        {/* Story */}
        <section aria-labelledby="story-heading" className="vt-grain border-t border-white/10 bg-charcoal py-20 md:py-28">
          <div className="container mx-auto grid gap-12 px-4 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
            <div>
              <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                Since 2023
              </p>
              <h2 id="story-heading" className="vt-glow font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl lg:text-7xl">
                Our <span className="text-gold">story</span>
              </h2>
            </div>
            <div className="space-y-6 text-lg leading-relaxed text-white/70" data-reveal>
              <p>
                Founded in 2023, VersaTalent emerged from a recognition of the need for a more holistic and adaptable approach to
                talent management. In an era where creative professionals often cross traditional industry boundaries, our agency
                was built to support diverse talents and connect them with opportunities that showcase their full potential.
              </p>
              <p>
                Our founders bring decades of combined experience across entertainment, hospitality, and sports industries,
                allowing us to offer insights and connections that span multiple sectors.
              </p>
            </div>
          </div>
        </section>

        {/* Values */}
        <section aria-labelledby="values-heading" className="border-t border-white/10 py-20 md:py-28">
          <div className="container mx-auto px-4">
            <SectionHeading id="values-heading" label="What we stand for" title={<>Our <span className="text-gold">values</span></>} />
            <ol className="border-b border-white/10" data-reveal-group>
              {VALUES.map((value, i) => (
                <li key={value.title} className="grid gap-3 border-t border-white/10 py-8 md:grid-cols-[6rem_1fr_1.4fr] md:items-baseline md:gap-8">
                  <span className="font-mono text-sm text-gold">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="font-display text-4xl tracking-wide text-white">{value.title}</h3>
                  <p className="text-white/65">{value.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Team */}
        <section aria-labelledby="team-heading" className="border-t border-white/10 py-20 md:py-28">
          <div className="container mx-auto max-w-4xl px-4 text-center">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
              Our team
            </p>
            <h2 id="team-heading" className="vt-glow mb-8 font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl">
              Passionate about <span className="text-gold">talent</span>
            </h2>
            <p className="text-lg leading-relaxed text-white/70" data-reveal>
              VersaTalent is powered by a dedicated team of industry professionals who are passionate about discovering and
              nurturing talent. Our agents bring specialized knowledge from their respective fields, allowing us to provide
              expert guidance across multiple industries.
            </p>
          </div>
        </section>
      </div>
      <Closing />
    </MainLayout>
  );
}
