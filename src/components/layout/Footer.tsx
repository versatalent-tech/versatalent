"use client";

import Link from "next/link";
import Image from "next/image";
import { Instagram, Mail, Phone } from "lucide-react";
import { useCreativeStatus } from "./useCreativeStatus";

const navigation = {
  main: [
    { name: "Home", href: "/" },
    { name: "About Us", href: "/about" },
    { name: "Talent Directory", href: "/talents" },
    { name: "Join Us", href: "/join" },
    { name: "For Brands", href: "/for-brands" },
    { name: "Blog", href: "/blog" },
    { name: "Contact", href: "/contact" },
    { name: "VIP Membership", href: "/membership" },
    { name: "Talent Portal", href: "/portal" },
    { name: "Privacy", href: "/privacy" },
    { name: "Admin", href: "/admin" },
  ],
  industries: [
    { name: "Acting", href: "/talents?industry=acting" },
    { name: "Modeling", href: "/talents?industry=modeling" },
    { name: "Music", href: "/talents?industry=music" },
    { name: "Culinary Arts", href: "/talents?industry=culinary" },
    { name: "Sports", href: "/talents?industry=sports" },
  ],
  social: [
    {
      name: "Instagram",
      href: "https://instagram.com/versatalent",
      icon: Instagram,
    },
    /*{
      name: "Twitter",
      href: "https://twitter.com/versatalent",
      icon: Twitter,
    },
    {
      name: "Facebook",
      href: "https://facebook.com/versatalent",
      icon: Facebook,
    },
    {
      name: "LinkedIn",
      href: "https://linkedin.com/company/versatalent",
      icon: Linkedin,
    },*/
  ],
};

export function Footer() {
  // "Creative" sits next to For Brands while the Creative pages are switched on
  const creative = useCreativeStatus().public;
  const at = navigation.main.findIndex((n) => n.href === "/for-brands");
  const mainLinks = creative
    ? [...navigation.main.slice(0, at), { name: "VersaTalent Creative", href: "/creative" }, ...navigation.main.slice(at)]
    : navigation.main;
  return (
    <footer className="vt-grain border-t border-white/10 bg-black text-white" data-no-reveal>
      <div className="mx-auto max-w-7xl overflow-hidden px-6 pb-10 pt-16 sm:pt-20 lg:px-8">
        <div className="mb-12 flex flex-col justify-between gap-10 md:flex-row">
          <div className="max-w-md">
            <Link href="/" className="inline-flex items-center gap-3">
              <span className="relative block h-12 w-12">
                <Image src="/images/versatalent-new-logo.png" alt="VersaTalent Logo" fill sizes="48px" quality={90} className="object-contain invert" />
              </span>
            </Link>
            <p className="mt-5 text-sm leading-6 text-white/60">
              Representing exceptional talent across various industries. We connect talented individuals with opportunities that showcase their unique abilities.
            </p>
            <ul className="mt-6 space-y-2 text-sm text-white/70">
              <li className="flex items-center">
                <Mail className="mr-2 h-4 w-4 text-gold" aria-hidden="true" />
                <a href="mailto:versatalent.management@gmail.com" className="hover:text-gold">
                  versatalent.management@gmail.com
                </a>
              </li>
              <li className="flex items-center">
                <Phone className="mr-2 h-4 w-4 text-gold" aria-hidden="true" />
                <a href="tel:+447714688007" className="hover:text-gold">
                  +44 7714688007
                </a>
              </li>
            </ul>
          </div>

          <div className="grid grid-cols-2 gap-10 sm:gap-16">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-[0.25em] text-gold">Navigation</h3>
              <ul className="mt-4 space-y-2">
                {mainLinks.map((item) => (
                  <li key={item.name}>
                    <Link href={item.href} className="text-sm leading-6 text-white/60 transition-colors hover:text-white">
                      {item.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-[0.25em] text-gold">Industries</h3>
              <ul className="mt-4 space-y-2">
                {navigation.industries.map((item) => (
                  <li key={item.name}>
                    <Link href={item.href} className="text-sm leading-6 text-white/60 transition-colors hover:text-white">
                      {item.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* Big wordmark, cut by the bottom edge */}
        <p aria-hidden="true" className="select-none whitespace-nowrap font-display text-[15vw] leading-[0.78] tracking-[0.1em] text-white/[0.06] lg:text-[12rem]">
          VersaTalent
        </p>

        <div className="mt-6 flex flex-col-reverse items-start justify-between gap-4 border-t border-white/10 pt-6 sm:flex-row sm:items-center">
          <p className="text-xs uppercase tracking-wider text-white/50">&copy; {new Date().getFullYear()} VersaTalent. All rights reserved.</p>
          <div className="flex gap-5">
            {navigation.social.map((item) => (
              <Link
                key={item.name}
                href={item.href}
                className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gold transition-colors hover:text-white"
              >
                <item.icon className="h-4 w-4" aria-hidden="true" />
                {item.name}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
