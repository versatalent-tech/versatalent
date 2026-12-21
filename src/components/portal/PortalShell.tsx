"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, CalendarX, Gift, Home, LogOut, PoundSterling, UserRound } from "lucide-react";
import { NotificationBell } from "@/components/portal/NotificationBell";
import { FrameCorners } from "@/components/layout/FrameCorners";

const NAV = [
  { href: "/portal", label: "Home", icon: Home },
  { href: "/portal/bookings", label: "Bookings", icon: CalendarDays },
  { href: "/portal/availability", label: "Days off", icon: CalendarX },
  { href: "/portal/earnings", label: "Earnings", icon: PoundSterling },
  { href: "/portal/rewards", label: "Rewards", icon: Gift },
  { href: "/portal/profile", label: "Profile", icon: UserRound },
];

export function PortalShell({ talentName, children }: { talentName: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const active = (href: string) => (href === "/portal" ? pathname === href : pathname.startsWith(href));

  const signOut = async () => {
    await fetch("/api/portal/auth/logout", { method: "POST" });
    router.push("/portal/login");
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-black pb-20 md:pb-0">
      {/* The website's header: black bar, framed logo, gold accents */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-black/85 text-white backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 md:h-20">
          <Link href="/portal" className="flex items-center gap-4">
            <span className="group relative -m-1.5 block p-2">
              <span className="sr-only">VersaTalent talent portal</span>
              <FrameCorners className="border-gold/70 transition-colors group-hover:border-gold" size="h-2 w-2" />
              <span className="relative block h-9 w-9 md:h-10 md:w-10">
                <Image src="/images/versatalent-new-logo.png" alt="" fill sizes="40px" quality={90} className="object-contain invert" priority />
              </span>
            </span>
            <span className="hidden items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.3em] text-gold sm:flex">
              <span className="h-px w-6 bg-gold" aria-hidden="true" />
              Talent Portal
            </span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <NotificationBell />
            <span className="max-w-[10rem] truncate text-white/70">{talentName}</span>
            <button
              onClick={signOut}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-white/80 transition-colors hover:border-gold hover:text-gold"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
        <nav className="mx-auto hidden max-w-5xl gap-6 px-4 md:flex" aria-label="Portal">
          {NAV.map((item) => {
            const Icon = item.icon;
            const on = active(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={on ? "page" : undefined}
                className={`flex items-center gap-2 border-b-2 pb-3 pt-1 text-xs font-medium uppercase tracking-wide transition-colors ${
                  on ? "border-gold text-gold" : "border-transparent text-white/70 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 md:py-10">{children}</main>

      {/* Phone navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-white/10 bg-black/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden" aria-label="Portal">
        {NAV.map((item) => {
          const Icon = item.icon;
          const on = active(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={on ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${on ? "text-gold" : "text-white/55"}`}
            >
              <Icon className="h-5 w-5" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
