"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useCreativeStatus } from "./useCreativeStatus";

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

/** "Creative" joins the menu only while the Creative pages are switched on */
function useNavigation() {
  const creative = useCreativeStatus().public;
  if (!creative) return navigation;
  const at = navigation.findIndex((n) => n.href === "/for-brands");
  return [...navigation.slice(0, at), { name: "Creative", href: "/creative" }, ...navigation.slice(at)];
}

/** Camera-viewfinder corners around a box (decorative) */
export function FrameCorners({ className = "border-white/60", size = "h-2.5 w-2.5" }: { className?: string; size?: string }) {
  const c = `pointer-events-none absolute ${size} ${className}`;
  return (
    <span aria-hidden="true">
      <span className={`${c} left-0 top-0 border-l border-t`} />
      <span className={`${c} right-0 top-0 border-r border-t`} />
      <span className={`${c} bottom-0 left-0 border-b border-l`} />
      <span className={`${c} bottom-0 right-0 border-b border-r`} />
    </span>
  );
}

export function Header() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const links = useNavigation();
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname?.startsWith(href));

  return (
    // h-20 matches the space MainLayout leaves above the page
    <header className="fixed inset-x-0 top-0 z-50 h-20 border-b border-white/10 bg-black/75 text-white backdrop-blur-md">
      <nav className="mx-auto flex h-full max-w-7xl items-center justify-between px-5 lg:px-8" aria-label="Global">
        <div className="flex lg:flex-1">
          <Link href="/" className="group relative -m-1.5 block p-2">
            <span className="sr-only">VersaTalent</span>
            <FrameCorners className="border-gold/70 transition-colors group-hover:border-gold" size="h-2 w-2" />
            <span className="relative block h-10 w-10">
              <Image
                src="/images/versatalent-new-logo.png"
                alt="VersaTalent Logo"
                fill
                sizes="40px"
                quality={90}
                className="object-contain invert"
                priority
              />
            </span>
          </Link>
        </div>

        {/* Phones and tablets: full-screen menu */}
        <div className="flex lg:hidden">
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild>
              <button type="button" className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white hover:text-gold">
                <Menu className="h-6 w-6" aria-hidden="true" />
                <span className="sr-only">Open main menu</span>
              </button>
            </SheetTrigger>
            <SheetContent side="right" className="w-full border-l border-white/10 bg-black text-white sm:max-w-full [&>button]:text-white">
              <SheetTitle className="text-xs font-semibold uppercase tracking-[0.3em] text-gold">Menu</SheetTitle>
              <ul className="mt-10 space-y-1">
                {links.map((item, i) => (
                  <li key={item.name} className="vt-fade-up" style={{ ["--vt-delay" as string]: `${80 + i * 45}ms` }}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      aria-current={isActive(item.href) ? "page" : undefined}
                      className={`block py-1.5 font-display text-4xl tracking-wide transition-colors hover:text-gold ${isActive(item.href) ? "text-gold" : "text-white"}`}
                    >
                      {item.name}
                    </Link>
                  </li>
                ))}
              </ul>
              <Link
                href="/contact"
                onClick={() => setMobileMenuOpen(false)}
                className="mt-10 inline-flex items-center gap-2 rounded-full border border-gold px-6 py-3 text-sm font-semibold uppercase tracking-wider text-gold hover:bg-gold hover:text-black"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />
                Get in touch
              </Link>
            </SheetContent>
          </Sheet>
        </div>

        {/* Desktop menu */}
        <div className="hidden lg:flex lg:gap-x-4 xl:gap-x-6">
          {links.map((item) => (
            <Link
              key={item.name}
              href={item.href}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={`whitespace-nowrap text-xs font-medium uppercase tracking-wide transition-colors duration-200 hover:text-gold ${isActive(item.href) ? "text-gold" : "text-white/80"}`}
            >
              {item.name}
            </Link>
          ))}
        </div>

        {/* Repeats the Contact link, so it gives way to the menu on mid-size screens */}
        <div className="hidden xl:flex xl:flex-1 xl:justify-end">
          <Link
            href="/contact"
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/20 px-4 py-2 text-xs font-medium uppercase tracking-wide text-white transition-colors hover:border-gold hover:text-gold"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />
            Get in touch
          </Link>
        </div>
      </nav>
    </header>
  );
}
