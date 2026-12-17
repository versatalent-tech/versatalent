"use client";
import { useState } from "react";
import { MainLayout } from "@/components/layout/MainLayout";
import { NetlifyForm } from "@/components/forms/NetlifyForm";
import { PageIntro } from "@/components/cinematic/PageIntro";
import { SectionHeading } from "@/components/home/cinematic/SectionHeading";
import { FIELD, SUBMIT } from "@/components/cinematic/form-styles";
import { Mail, Phone, MapPin, Clock, Send } from "lucide-react";

type FormType = "contact" | "talent" | "brand";

const FORM_TYPES: { id: FormType; label: string }[] = [
  { id: "contact", label: "General Inquiry" },
  { id: "talent", label: "Join as Talent" },
  { id: "brand", label: "Book Our Talent" },
];

const DETAILS = [
  { icon: Mail, label: "Email", value: "versatalent.management@gmail.com", href: "mailto:versatalent.management@gmail.com" },
  { icon: Phone, label: "Phone", value: "+44 7714688007", href: "tel:+447714688007" },
  { icon: MapPin, label: "Location", value: "Leeds, United Kingdom" },
  { icon: Clock, label: "Response Time", value: "Within 48 hours" },
];

const REASONS = [
  "Professional representation across multiple industries",
  "Personalized career guidance and development",
  "Extensive industry connections and opportunities",
  "No upfront fees - we succeed when you succeed",
];

const ANSWERS = [
  { title: "Response Time", text: "We respond to all inquiries within 48 hours during business days." },
  { title: "Application Process", text: "Talent applications are reviewed within 1 week, with next steps communicated promptly." },
  { title: "Booking Timeline", text: "We recommend booking talent 2-4 weeks in advance for optimal availability." },
  { title: "Confidentiality", text: "All inquiries and information shared are kept strictly confidential." },
];

/** A text field whose placeholder doubles as its accessible name */
function Input({ name, placeholder, type = "text", required }: { name: string; placeholder: string; type?: string; required?: boolean }) {
  return <input type={type} name={name} placeholder={placeholder} aria-label={placeholder} required={required} className={FIELD} />;
}

function TextArea({ name, placeholder, rows, required }: { name: string; placeholder: string; rows: number; required?: boolean }) {
  return <textarea name={name} placeholder={placeholder} aria-label={placeholder} rows={rows} required={required} className={`${FIELD} min-h-[100px]`} />;
}

function Submit() {
  return (
    <button type="submit" className={SUBMIT}>
      <Send className="h-4 w-4" aria-hidden="true" />
      Send Message
    </button>
  );
}

export default function ContactPage() {
  const [formType, setFormType] = useState<FormType>("contact");

  return (
    <MainLayout>
      <div className="bg-black text-white">
        <PageIntro
          label="Contact"
          title={<>Get in <span className="text-gold">touch</span></>}
          intro="Ready to work with exceptional talent or join our roster? Let's start the conversation."
        />

        <section className="border-t border-white/10 py-20 md:py-28">
          <div className="container mx-auto grid gap-14 px-4 lg:grid-cols-[1fr_1.2fr] lg:gap-20 [&>*]:min-w-0">
            {/* Contact Information */}
            <div>
              <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                Reach us
              </p>
              <h2 className="vt-glow mb-10 font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl">
                Contact <span className="text-gold">information</span>
              </h2>

              <dl className="border-b border-white/10" data-reveal-group>
                {DETAILS.map(({ icon: Icon, label, value, href }) => (
                  <div key={label} className="flex items-center gap-5 border-t border-white/10 py-5">
                    <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full border border-gold/40 text-gold">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <dt className="text-xs uppercase tracking-[0.25em] text-white/45">{label}</dt>
                      <dd className="mt-1 break-all text-lg text-white/90 sm:break-words">
                        {href ? (
                          <a href={href} className="transition-colors hover:text-gold">
                            {value}
                          </a>
                        ) : (
                          value
                        )}
                      </dd>
                    </div>
                  </div>
                ))}
              </dl>

              <div className="mt-12" data-reveal>
                <h3 className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-white/45">Why choose VersaTalent?</h3>
                <ul className="space-y-3">
                  {REASONS.map((reason) => (
                    <li key={reason} className="flex items-start gap-3 text-white/75">
                      <span aria-hidden="true" className="mt-2.5 h-px w-5 flex-shrink-0 bg-gold" />
                      {reason}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Contact Form */}
            <div className="rounded-sm border border-white/10 bg-charcoal p-6 sm:p-10" data-reveal>
              <h3 className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold">What can we help you with?</h3>
              <div className="mb-8 flex flex-wrap gap-2" role="group" aria-label="What can we help you with?">
                {FORM_TYPES.map((type) => {
                  const active = formType === type.id;
                  return (
                    <button
                      key={type.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFormType(type.id)}
                      className={`rounded-full px-4 py-2 text-xs font-semibold uppercase tracking-wider transition-colors duration-200 ${
                        active ? "bg-white text-black" : "border border-white/20 text-white/70 hover:border-gold hover:text-gold"
                      }`}
                    >
                      {type.label}
                    </button>
                  );
                })}
              </div>

              {/* General Contact Form */}
              <NetlifyForm name="versatalent-contact" style={{ display: formType === "contact" ? "block" : "none" }}>
                <input type="hidden" name="form-name" value="versatalent-contact" />
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <Input name="firstName" placeholder="First Name" required />
                    <Input name="lastName" placeholder="Last Name" required />
                  </div>
                  <Input type="email" name="email" placeholder="Email" required />
                  <Input type="tel" name="phone" placeholder="Phone" />
                  <Input name="subject" placeholder="Subject" required />
                  <TextArea name="message" placeholder="Message" rows={5} required />
                  <Submit />
                </div>
              </NetlifyForm>

              {/* Talent Application Form */}
              <NetlifyForm name="versatalent-talent" style={{ display: formType === "talent" ? "block" : "none" }}>
                <input type="hidden" name="form-name" value="versatalent-talent" />
                <div className="space-y-4">
                  <Input name="name" placeholder="Full Name" required />
                  <Input type="email" name="email" placeholder="Email" required />
                  <Input type="tel" name="phone" placeholder="Phone" />
                  <Input name="industry" placeholder="Industry (e.g., Music, Modeling)" required />
                  <TextArea name="experience" placeholder="Briefly describe your experience..." rows={3} required />
                  <Input type="url" name="portfolioLink" placeholder="Portfolio Link (Optional)" />
                  <TextArea name="message" placeholder="Why do you want to join VersaTalent?" rows={4} required />
                  <Submit />
                </div>
              </NetlifyForm>

              {/* Brand Partnership Form */}
              <NetlifyForm name="versatalent-brand" style={{ display: formType === "brand" ? "block" : "none" }}>
                <input type="hidden" name="form-name" value="versatalent-brand" />
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <Input name="firstName" placeholder="First Name" required />
                    <Input name="lastName" placeholder="Last Name" required />
                  </div>
                  <Input type="email" name="email" placeholder="Email" required />
                  <Input type="tel" name="phone" placeholder="Phone" />
                  <Input name="company" placeholder="Company Name" required />
                  <Input name="subject" placeholder="Subject" required />
                  <TextArea name="message" placeholder="Describe your project and talent needs..." rows={5} required />
                  <Submit />
                </div>
              </NetlifyForm>

              <p className="mt-5 text-center text-xs text-white/45">
                We&apos;ll respond within 48 hours. Your information is kept confidential.
              </p>
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section className="border-t border-white/10 py-20 md:py-28">
          <div className="container mx-auto px-4">
            <SectionHeading label="Good to know" title={<>Quick <span className="text-gold">answers</span></>} />
            <ul className="grid gap-px overflow-hidden rounded-sm border border-white/10 bg-white/10 md:grid-cols-2" data-reveal-group>
              {ANSWERS.map((answer) => (
                <li key={answer.title} className="bg-black p-8">
                  <h3 className="mb-3 font-display text-3xl tracking-wide text-white">{answer.title}</h3>
                  <p className="text-white/60">{answer.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </MainLayout>
  );
}
