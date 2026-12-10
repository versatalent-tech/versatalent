"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/creative", label: "Overview" },
  { href: "/creative/packages", label: "Packages" },
  { href: "/creative/calendar", label: "Production dates" },
  { href: "/creative/models", label: "Models" },
  { href: "/creative/how-it-works", label: "How it works" },
  { href: "/creative/portfolio", label: "Portfolio" },
  { href: "/creative/private-production", label: "Private production" },
];

/** The Creative section's own menu, under the site header */
export function CreativeNav({ bookingOn = false }: { bookingOn?: boolean }) {
  const pathname = usePathname();
  const links = bookingOn ? [...LINKS, { href: "/creative/book", label: "Book" }, { href: "/creative/account", label: "Your account" }] : LINKS;
  return (
    <nav aria-label="VersaTalent Creative" className="border-b border-white/10 bg-black">
      <div className="mx-auto flex max-w-6xl items-center gap-6 overflow-x-auto px-5 md:px-8">
        <Link href="/creative" className="flex-shrink-0 py-4 font-creative-display text-xl tracking-wider text-white">
          VersaTalent <span className="text-gold">Creative</span>
        </Link>
        <ul className="flex flex-shrink-0 gap-5 text-xs font-semibold uppercase tracking-wider">
          {links.map((l) => {
            const active = l.href === "/creative" ? pathname === "/creative" : pathname.startsWith(l.href);
            return (
              <li key={l.href}>
                <Link
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  className={`block whitespace-nowrap border-b-2 py-4 transition-colors focus:outline-none focus-visible:text-gold ${active ? "border-gold text-gold" : "border-transparent text-gray-300 hover:text-white"}`}
                >
                  {l.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
