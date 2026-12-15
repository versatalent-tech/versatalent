"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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

/**
 * The Creative section's own menu, under the site header. It fits on one line
 * on laptop screens; on narrower ones it scrolls sideways, with a fade on the
 * edge that has more links, and the current page scrolled into view.
 */
export function CreativeNav({ bookingOn = false }: { bookingOn?: boolean }) {
  const pathname = usePathname();
  const links = bookingOn ? [...LINKS, { href: "/creative/book", label: "Book" }, { href: "/creative/account", label: "Your account" }] : LINKS;
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setMore({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pathname, measure]);

  return (
    <nav aria-label="VersaTalent Creative" className="relative border-b border-white/10 bg-black">
      <div ref={scroller} onScroll={measure} className="mx-auto flex max-w-7xl items-center gap-5 overflow-x-auto px-5 md:px-8">
        <Link href="/creative" className="flex-shrink-0 py-4 font-creative-display text-xl tracking-wider text-white">
          VersaTalent <span className="text-gold">Creative</span>
        </Link>
        <ul className="flex flex-shrink-0 gap-4 text-xs font-semibold uppercase tracking-wide xl:gap-5">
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
      {/* More links off-screen: a fade on that side */}
      <div aria-hidden="true" className={`pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-black to-transparent transition-opacity ${more.left ? "opacity-100" : "opacity-0"}`} />
      <div aria-hidden="true" className={`pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-black to-transparent transition-opacity ${more.right ? "opacity-100" : "opacity-0"}`} />
    </nav>
  );
}
