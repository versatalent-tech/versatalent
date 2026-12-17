import Image from "next/image";
import Link from "next/link";
import { Clock, MapPin, ShieldCheck } from "lucide-react";
import { MainLayout } from "@/components/layout/MainLayout";
import { CreativePromo } from "@/components/creative/CreativePromo";
import { SectionHeading, pillClass } from "@/components/home/cinematic/SectionHeading";
import { getHomePortfolioPhotos } from "@/lib/db/repositories/talents";
import type { HomePhoto } from "@/lib/talents/home-photos";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Book Talent for Your Brand | VersaTalent",
  description: "Models, musicians, DJs, athletes and creators for campaigns, events and productions. Tell us the brief and VersaTalent matches the right talent.",
  path: "/for-brands",
});

// Portfolio photos are read at most once an hour
export const revalidate = 3600;

const PROMISES = [
  "Access to a diverse roster of professional talent",
  "Personalized talent matching for your specific needs",
  "Streamlined booking and contract management",
];

const REASONS = [
  {
    icon: ShieldCheck,
    title: "Vetted Talent",
    text: "Every talent on our roster has been professionally vetted to ensure the highest standards of quality and professionalism.",
  },
  {
    icon: MapPin,
    title: "Industry Expertise",
    text: "Our team brings decades of experience across multiple industries, allowing us to provide targeted talent solutions.",
  },
  {
    icon: Clock,
    title: "Responsive Service",
    text: "From initial inquiry to project completion, our team provides attentive service to ensure your collaboration runs smoothly.",
  },
];

const STEPS = [
  { title: "Consultation", text: "We begin with a detailed consultation to understand your project needs, goals, and vision." },
  { title: "Talent Matching", text: "Our team curates a selection of talent that matches your specific requirements and project goals." },
  { title: "Proposal & Agreement", text: "We provide a clear proposal and handle all contract details to ensure a smooth collaboration." },
  { title: "Project Execution", text: "Our talent delivers exceptional work while our team provides ongoing support throughout the project." },
];

export default async function ForBrandsPage() {
  // Three photos from the talents' portfolios; the page still works without them
  let photos: HomePhoto[] = [];
  try {
    photos = (await getHomePortfolioPhotos(6)).slice(0, 3);
  } catch (error) {
    console.error("For brands: couldn't load portfolio photos", error);
  }

  return (
    <MainLayout>
      <div className="bg-black text-white">
        {/* Hero */}
        <section className="vt-grain relative -mt-20 overflow-hidden pb-20 pt-40 md:pb-28 md:pt-48">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_left_top,rgba(212,175,55,0.13),transparent_50%)]"
          />
          <div className="container mx-auto grid items-center gap-16 px-4 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <p
                className="vt-fade-up mb-6 flex items-center gap-4 text-xs font-semibold uppercase tracking-[0.35em] text-gold"
                style={{ ["--vt-delay" as string]: "0ms" }}
              >
                <span aria-hidden="true" className="h-px w-10 bg-gold/70" />
                For brands &amp; collaborators
              </p>
              <h1 className="font-display leading-[0.85]">
                <span className="block overflow-hidden pb-[0.04em]">
                  <span
                    className="vt-rise vt-glow text-[17vw] tracking-wide sm:text-[11vw] lg:text-[8.5rem]"
                    style={{ ["--vt-delay" as string]: "100ms" }}
                  >
                    Book our <span className="text-gold">talent</span>
                  </span>
                </span>
              </h1>
              <p
                className="vt-fade-up mt-8 max-w-xl text-lg text-white/70"
                style={{ ["--vt-delay" as string]: "300ms" }}
              >
                Find the perfect talent for your next campaign, project, or event. VersaTalent connects you with exceptional
                individuals across various industries.
              </p>
              <ul className="vt-fade-up mt-8 space-y-3" style={{ ["--vt-delay" as string]: "400ms" }}>
                {PROMISES.map((promise) => (
                  <li key={promise} className="flex items-start gap-3 text-white/80">
                    <span aria-hidden="true" className="mt-3 h-px w-5 flex-shrink-0 bg-gold" />
                    {promise}
                  </li>
                ))}
              </ul>
              <div className="vt-fade-up mt-10" style={{ ["--vt-delay" as string]: "500ms" }}>
                <Link href="/contact" className={pillClass("solid")}>
                  Let&apos;s Collaborate
                </Link>
              </div>
            </div>

            {photos.length > 0 && (
              <div className="vt-fade-up grid grid-cols-3 gap-3" style={{ ["--vt-delay" as string]: "350ms" }} aria-hidden="true">
                {photos.map((photo, i) => (
                  <div
                    key={photo.src}
                    className={`relative aspect-[3/4] overflow-hidden rounded-sm bg-charcoal ${i === 1 ? "translate-y-10" : ""}`}
                  >
                    <Image
                      // Portfolio photos on Google Drive refuse requests that say which page they're on
                      referrerPolicy="no-referrer"
                      src={photo.src}
                      alt={photo.alt}
                      fill
                      sizes="(max-width: 1024px) 33vw, 15vw"
                      priority
                      className="object-cover grayscale-[30%]"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Why Choose VersaTalent */}
        <section className="border-t border-white/10 py-20 md:py-28">
          <div className="container mx-auto px-4">
            <SectionHeading
              label="Why us"
              title={<>Why choose <span className="text-gold">VersaTalent</span></>}
              aside="We pride ourselves on connecting brands with the perfect talent to bring your vision to life."
            />
            <ul className="grid gap-px overflow-hidden rounded-sm border border-white/10 bg-white/10 md:grid-cols-3" data-reveal-group>
              {REASONS.map(({ icon: Icon, title, text }) => (
                <li key={title} className="bg-black p-8 md:p-10">
                  <Icon className="mb-8 h-7 w-7 text-gold" aria-hidden="true" />
                  <h3 className="mb-3 font-display text-4xl tracking-wide text-white">{title}</h3>
                  <p className="text-white/60">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Our Process */}
        <section className="vt-grain border-t border-white/10 bg-charcoal py-20 md:py-28">
          <div className="container mx-auto px-4">
            <SectionHeading
              label="How it works"
              title={<>Our <span className="text-gold">process</span></>}
              aside="We make working with top talent simple and effective."
            />
            <ol className="grid gap-10 md:grid-cols-2 lg:grid-cols-4" data-reveal-group>
              {STEPS.map((step, i) => (
                <li key={step.title} className="border-t border-gold/40 pt-6">
                  <span className="font-mono text-sm text-gold">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="mt-4 font-display text-4xl leading-none tracking-wide text-white">{step.title}</h3>
                  <p className="mt-4 text-white/60">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* VersaTalent Creative, while switched on */}
        <div className="container mx-auto px-4 pt-20 empty:hidden">
          <CreativePromo variant="card" />
        </div>

        {/* CTA */}
        <section className="py-20 md:py-28">
          <div className="container mx-auto max-w-4xl px-4 text-center">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
              Let&apos;s talk
            </p>
            <h2 className="vt-glow font-display text-6xl leading-[0.9] tracking-wide sm:text-7xl lg:text-8xl">
              Ready to find your <span className="text-gold">perfect talent?</span>
            </h2>
            <p className="mx-auto mt-8 max-w-2xl text-lg text-white/65" data-reveal>
              Whether you need actors for a commercial, models for a campaign, chefs for an event, or athletes for brand
              representation, we have the talent for you.
            </p>
            <div className="mt-10" data-reveal>
              <Link href="/contact" className={pillClass("solid")}>
                Contact Us Today
              </Link>
            </div>
          </div>
        </section>
      </div>
    </MainLayout>
  );
}
