"use client";
import { MainLayout } from "@/components/layout/MainLayout";
import { NetlifyForm } from "@/components/forms/NetlifyForm";
import { PageIntro } from "@/components/cinematic/PageIntro";
import { FIELD, LABEL, SELECT, SUBMIT } from "@/components/cinematic/form-styles";

const LOOK_FOR = [
  "Dedication to your craft and a professional attitude",
  "Unique talents and perspectives that stand out",
  "Authenticity and a strong personal brand",
  "Willingness to collaborate and take direction",
  "A portfolio or examples of your work",
];

const INDUSTRIES = ["Acting", "Modeling", "Music", "Culinary Arts", "Sports"];

export default function JoinPage() {
  return (
    <MainLayout>
      <div className="bg-black text-white">
        <PageIntro
          label="Join us"
          title={<>Join the <span className="text-gold">roster</span></>}
          intro="We're always looking for exceptional talent to join our roster."
        />

        <section className="border-t border-white/10 py-20 md:py-28">
          <div className="container mx-auto grid gap-14 px-4 lg:grid-cols-2 lg:gap-20">
            <div>
              <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                Who we sign
              </p>
              <h2 className="vt-glow mb-10 font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl">
                What we <span className="text-gold">look for</span>
              </h2>
              <ol className="border-b border-white/10" data-reveal-group>
                {LOOK_FOR.map((item, i) => (
                  <li key={item} className="flex items-baseline gap-6 border-t border-white/10 py-5">
                    <span className="font-mono text-sm text-gold">{String(i + 1).padStart(2, "0")}</span>
                    <span className="text-lg text-white/80">{item}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div>
              <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                Where we work
              </p>
              <h2 className="vt-glow mb-10 font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl">
                Industries we <span className="text-gold">represent</span>
              </h2>
              <ul className="flex flex-wrap gap-2" data-reveal-group>
                {INDUSTRIES.map((industry) => (
                  <li
                    key={industry}
                    className="rounded-full border border-gold/40 px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-gold"
                  >
                    {industry}
                  </li>
                ))}
              </ul>
              <p className="mt-8 text-lg leading-relaxed text-white/65" data-reveal>
                Don&apos;t see your specific talent listed? We&apos;re always open to expanding our roster with exceptional
                individuals from various fields. Tell us about your unique abilities!
              </p>
            </div>
          </div>
        </section>

        <section id="apply" className="border-t border-white/10 py-20 md:py-28">
          <div className="container mx-auto max-w-3xl px-4">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
              Two minutes · answer within 48 hours
            </p>
            <h2 className="vt-glow mb-10 font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl">
              Application <span className="text-gold">form</span>
            </h2>

            <div className="rounded-sm border border-white/10 bg-charcoal p-6 sm:p-10" data-reveal>
              <NetlifyForm name="versatalent-talent" className="space-y-6">
                <input type="hidden" name="form-name" value="versatalent-talent" />

                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <label className="block">
                    <span className={LABEL}>Full Name *</span>
                    <input type="text" name="name" placeholder="Your full name" className={FIELD} required />
                  </label>
                  <label className="block">
                    <span className={LABEL}>Email *</span>
                    <input type="email" name="email" placeholder="your.email@example.com" className={FIELD} required />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <label className="block">
                    <span className={LABEL}>Phone Number *</span>
                    <input type="tel" name="phone" placeholder="Your phone number" className={FIELD} required />
                  </label>
                  <label className="block">
                    <span className={LABEL}>Industry *</span>
                    <select name="industry" className={SELECT} required>
                      <option value="">Select your industry</option>
                      <option value="acting">Acting</option>
                      <option value="modeling">Modeling</option>
                      <option value="music">Music</option>
                      <option value="culinary">Culinary Arts</option>
                      <option value="sports">Sports</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                </div>

                <label className="block">
                  <span className={LABEL}>Experience *</span>
                  <textarea
                    name="experience"
                    placeholder="Briefly describe your experience in your industry"
                    className={`${FIELD} min-h-24`}
                    required
                  />
                </label>

                <label className="block">
                  <span className={LABEL}>Portfolio Link (Optional)</span>
                  <input
                    type="url"
                    name="portfolioLink"
                    placeholder="Link to your website, Instagram, YouTube, etc."
                    className={FIELD}
                  />
                </label>

                <label className="block">
                  <span className={LABEL}>Why do you want to join VersaTalent? *</span>
                  <textarea
                    name="message"
                    placeholder="Tell us why you want to join and what makes you unique"
                    className={`${FIELD} min-h-24`}
                    required
                  />
                </label>

                <button type="submit" className={SUBMIT}>
                  Submit Application
                </button>
              </NetlifyForm>
            </div>
          </div>
        </section>
      </div>
    </MainLayout>
  );
}
