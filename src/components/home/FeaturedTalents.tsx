"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { SectionHeading, pillClass } from "@/components/home/cinematic/SectionHeading";
import Image from "next/image";
import type { Talent } from "@/lib/db/types";

export function FeaturedTalents() {
  const [talents, setTalents] = useState<Talent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchFeaturedTalents = async () => {
      try {
        setLoading(true);
        const response = await fetch('/api/talents?featured=true');
        const data = await response.json();

        // Limit to 4 talents for grid layout
        setTalents(data.slice(0, 4));
      } catch (error) {
        console.error('Error fetching featured talents:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchFeaturedTalents();
  }, []);

  if (loading) {
    return (
      <section className="vt-grain bg-[#0a0a0b] py-16">
        <div className="container px-4 mx-auto text-center">
          <p className="text-sm uppercase tracking-widest text-white/50">Loading featured talents...</p>
        </div>
      </section>
    );
  }

  if (talents.length === 0) {
    return null; // Don't show section if no featured talents
  }


  return (
    <section aria-labelledby="talents-heading" className="vt-grain bg-[#0a0a0b] py-24 md:py-32">
      <div className="container px-4 mx-auto">
        <div
        >
          <SectionHeading
            id="talents-heading"
            label="The roster"
            title={
              <>
                VersaTalent <span className="text-gold">Artists</span>
              </>
            }
            aside="Meet some of our exceptional talent making waves across multiple industries"
            action={
              <Link href="/talents" className={pillClass("solid")}>
                View All Talents
              </Link>
            }
          />
        </div>

        <div
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6"
          data-reveal-group
        >
          {talents.map((talent, index) => (
            <div
              key={talent.id}
              className="group relative overflow-hidden rounded-md border border-white/10"
            >
              <Link href={`/talents/${talent.id}`}>
                <div className="relative h-96 w-full">
                  {/* Cover image as background if available */}
                  {talent.cover_image && (
                    <Image
                      src={talent.cover_image}
                      alt={`${talent.name} cover`}
                      fill
                      sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 25vw"
                      quality={75}
                      className="object-cover transition-transform duration-700 [transition-timing-function:var(--ease-cine)] group-hover:scale-105"
                      loading={index === 0 ? "eager" : "lazy"}
                      priority={index === 0}
                    />
                  )}
                  {/* Profile image - always show if no cover, or overlay on cover */}
                  {!talent.cover_image && (
                    <Image
                      src={talent.image_src}
                      alt={`${talent.name} - ${talent.profession}`}
                      fill
                      sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 25vw"
                      quality={75}
                      className="object-cover transition-transform duration-700 [transition-timing-function:var(--ease-cine)] group-hover:scale-105"
                      loading={index === 0 ? "eager" : "lazy"}
                      priority={index === 0}
                    />
                  )}
                  {/* Gradient overlay for text readability */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />
                  {/* Content overlay */}
                  <div className="absolute bottom-0 left-0 right-0 p-6">
                    <h3 className="font-display text-3xl tracking-wide text-white">{talent.name}</h3>
                    <p className="text-xs uppercase tracking-[0.2em] text-gold">{talent.profession}</p>
                  </div>
                </div>
              </Link>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
}
