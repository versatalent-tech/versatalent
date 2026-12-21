"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Gift, LogOut, Nfc, ShoppingCart } from "lucide-react";
import { FrameCorners } from "@/components/layout/FrameCorners";

const NAV = [
  { href: "/staff/event-day", label: "Event day", icon: Nfc },
  { href: "/staff/rewards", label: "Rewards", icon: Gift },
  { href: "/staff/pos", label: "Till", icon: ShoppingCart },
];

/**
 * The website's header for the staff screens: black bar, framed logo, a gold
 * "Staff" label and tabs for the door, rewards and the till. The door scanner
 * (/staff/event-day/[id]) stays full screen without it.
 */
export function StaffHeader() {
  const path = usePathname() ?? "";
  const router = useRouter();

  const signOut = async () => {
    try {
      await fetch("/api/staff/logout", { method: "POST", credentials: "include" });
    } finally {
      router.push("/staff/login");
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-black/85 text-white backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 md:h-20 lg:px-8">
        <Link href="/staff/event-day" className="flex items-center gap-4">
          <span className="group relative -m-1.5 block p-2">
            <span className="sr-only">VersaTalent staff</span>
            <FrameCorners className="border-gold/70 transition-colors group-hover:border-gold" size="h-2 w-2" />
            <span className="relative block h-9 w-9 md:h-10 md:w-10">
              <Image src="/images/versatalent-new-logo.png" alt="" fill sizes="40px" quality={90} className="object-contain invert" priority />
            </span>
          </span>
          <span className="hidden items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.3em] text-gold sm:flex">
            <span className="h-px w-6 bg-gold" aria-hidden="true" />
            Staff
          </span>
        </Link>
        <nav className="flex items-center gap-1 sm:gap-4" aria-label="Staff">
          {NAV.map((item) => {
            const Icon = item.icon;
            const on = path.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={on ? "page" : undefined}
                className={`flex items-center gap-1.5 border-b-2 px-1 py-2 text-xs font-medium uppercase tracking-wide transition-colors ${
                  on ? "border-gold text-gold" : "border-transparent text-white/70 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="hidden sm:inline">{item.label}</span>
                <span className="sr-only sm:hidden">{item.label}</span>
              </Link>
            );
          })}
          <button
            onClick={signOut}
            className="ml-2 inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-white/80 transition-colors hover:border-gold hover:text-gold"
            aria-label="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Sign out</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
