"use client";

import Link from "next/link";
import { Camera } from "lucide-react";
import { useCreativeStatus } from "@/components/layout/useCreativeStatus";

/**
 * Points brands to VersaTalent Creative from the main site (home page and
 * For Brands). Shows nothing while the Creative pages are switched off.
 * "section" is a full-width band of its own (home page); "card" sits inside
 * a page's existing container (For Brands).
 */
export function CreativePromo({ variant = "section" }: { variant?: "section" | "card" }) {
  const { public: on } = useCreativeStatus();
  if (!on) return null;
  const card = (
    <section aria-labelledby="creative-promo-heading" className="rounded-lg border border-gold/30 bg-charcoal p-8 text-white md:p-12">
      <div>
        <div className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
          <div className="max-w-2xl">
            <p className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-gold">
              <Camera className="h-4 w-4" aria-hidden="true" />
              New: VersaTalent Creative
            </p>
            <h2 id="creative-promo-heading" className="mb-4 text-3xl font-bold text-white">
              From collection to <span className="text-gold">campaign</span>
            </h2>
            <p className="text-gray-300">
              Models, photography, videography and studio production for fashion and lifestyle brands. Book a session on a shared production
              day, send your collection for remote production, or ask us for a private campaign.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row md:flex-col">
            <Link
              href="/creative"
              className="inline-flex items-center justify-center rounded-lg bg-gold px-6 py-3 font-semibold text-black transition-colors hover:bg-gold/90"
            >
              Explore VersaTalent Creative
            </Link>
            <Link
              href="/creative/calendar"
              className="inline-flex items-center justify-center rounded-lg border border-gold px-6 py-3 font-semibold text-gold transition-colors hover:bg-gold hover:text-black"
            >
              See production dates
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
  if (variant === "card") return <div className="mb-24">{card}</div>;
  return (
    <div className="bg-black pb-16">
      <div className="container mx-auto px-4">{card}</div>
    </div>
  );
}
