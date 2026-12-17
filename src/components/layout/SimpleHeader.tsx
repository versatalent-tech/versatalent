"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { FrameCorners } from "./FrameCorners";

const navigation = [
  { name: "Home", href: "/" },
  { name: "About Us", href: "/about" },
  { name: "Talent Directory", href: "/talents" },
  { name: "Events", href: "/events" },
  { name: "Membership", href: "/membership" },
  { name: "Join Us", href: "/join" },
  { name: "For Brands", href: "/for-brands" },
  { name: "Blog", href: "/blog" },
  { name: "Contact", href: "/contact" },
];

/**
 * The website's header for the team area and account set-up: same black bar,
 * framed logo and gold accents as Header, but without Radix dialogs (kept
 * simple for the admin) and with a Dashboard button for the team.
 */
export function SimpleHeader() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const inAdmin = usePathname()?.startsWith("/admin") ?? false;
  const action = inAdmin ? { name: "Dashboard", href: "/admin" } : { name: "Get in touch", href: "/contact" };

  return (
    // h-20 matches the space SimpleMainLayout leaves above the page
    <header className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-black/80 text-white backdrop-blur-md">
      <nav className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5 lg:px-8" aria-label="Global">
        <div className="flex lg:flex-1">
          <Link href={inAdmin ? "/admin" : "/"} className="group relative -m-1.5 block p-2">
            <span className="sr-only">{inAdmin ? "VersaTalent team dashboard" : "VersaTalent"}</span>
            <FrameCorners className="border-gold/70 transition-colors group-hover:border-gold" size="h-2 w-2" />
            <span className="relative block h-10 w-10">
              <Image src="/images/versatalent-new-logo.png" alt="" fill sizes="40px" quality={90} className="object-contain invert" priority />
            </span>
          </Link>
          {inAdmin && (
            <span className="ml-4 hidden items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.3em] text-gold sm:flex lg:hidden xl:flex">
              <span className="h-px w-6 bg-gold" aria-hidden="true" />
              Team
            </span>
          )}
        </div>

        <div className="flex lg:hidden">
          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white hover:text-gold"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
            <span className="sr-only">{mobileMenuOpen ? "Close menu" : "Open menu"}</span>
          </button>
        </div>

        <div className="hidden lg:flex lg:gap-x-4 xl:gap-x-6">
          {navigation.map((item) => (
            <Link
              key={item.name}
              href={item.href}
              className="whitespace-nowrap text-xs font-medium uppercase tracking-wide text-white/80 transition-colors duration-200 hover:text-gold"
            >
              {item.name}
            </Link>
          ))}
        </div>

        <div className="hidden lg:flex lg:flex-1 lg:justify-end">
          <Link
            href={action.href}
            className="inline-flex items-center gap-2 rounded-full border border-gold px-5 py-2 text-xs font-semibold uppercase tracking-wider text-gold transition-colors hover:bg-gold hover:text-black"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />
            {action.name}
          </Link>
        </div>
      </nav>

      {/* Simple menu for phones and tablets, no animation */}
      {mobileMenuOpen && (
        <div className="max-h-[calc(100svh-5rem)] overflow-y-auto border-t border-white/10 bg-black lg:hidden">
          <ul className="space-y-1 px-6 py-6">
            {[action, ...navigation].map((item) => (
              <li key={item.name}>
                <Link
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`block py-1.5 font-display text-3xl tracking-wide transition-colors hover:text-gold ${item === action ? "text-gold" : "text-white"}`}
                >
                  {item.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </header>
  );
}
