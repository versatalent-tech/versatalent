"use client";

import { Suspense, useState, useEffect } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { MainLayout } from "@/components/layout/MainLayout";
import type { Talent } from "@/lib/data/talents";
import { TalentProfile } from "@/components/talents/TalentProfile";
import { HeroSection } from "@/components/talents/HeroSection";
import { BookTalent } from "@/components/talents/BookTalent";
import { pillClass } from "@/components/home/cinematic/SectionHeading";

function TalentPageContent() {
  const params = useParams();
  // Arrived from a talent tapping their VersaTalent card on this phone
  const fromCard = useSearchParams().get("from") === "card";
  const [talent, setTalent] = useState<Talent | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    const fetchTalent = async () => {
      try {
        setLoading(true);
        const response = await fetch(`/api/talents/${params.id}`);

        if (!response.ok) {
          setNotFound(true);
          return;
        }

        const data = await response.json();
        setTalent(data);
      } catch (error) {
        console.error('Error fetching talent:', error);
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    };

    if (params.id) {
      fetchTalent();
    }
  }, [params.id]);

  if (loading) {
    return (
      <MainLayout>
        <div className="-mt-20 flex min-h-screen items-center justify-center bg-black">
          <p className="text-xs uppercase tracking-[0.3em] text-white/50">Loading…</p>
        </div>
      </MainLayout>
    );
  }

  if (notFound || !talent) {
    return (
      <MainLayout>
        <div className="-mt-20 flex min-h-screen items-center justify-center bg-black px-4 text-white">
          <div className="text-center">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-gold">Not found</p>
            <h1 className="vt-glow mb-6 font-display text-6xl tracking-wide">Talent not found</h1>
            <p className="mb-8 text-white/60">The talent you&apos;re looking for doesn&apos;t exist.</p>
            <Link href="/talents" className={pillClass("outline")}>
              Back to Talents
            </Link>
          </div>
        </div>
      </MainLayout>
    );
  }

  return (
    <MainLayout>
      <HeroSection talent={talent} />
      <TalentProfile talent={talent} source={fromCard ? "card_tap" : "website"} />
      {fromCard && (
        <>
          {/* Room so the sticky bar doesn't cover the end of the page */}
          <div className="h-32 bg-black" aria-hidden="true" />
          <BookTalent talent={talent} source="card_tap" layout="bar" />
        </>
      )}
    </MainLayout>
  );
}

export default function TalentPage() {
  return (
    <Suspense>
      <TalentPageContent />
    </Suspense>
  );
}
