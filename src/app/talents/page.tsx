"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { MainLayout } from "@/components/layout/MainLayout";
import { type Talent, type Industry } from "@/lib/data/talents";
import { PageIntro } from "@/components/cinematic/PageIntro";

const INDUSTRIES: { id: Industry | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "acting", label: "Acting" },
  { id: "modeling", label: "Modeling" },
  { id: "music", label: "Music" },
  { id: "culinary", label: "Culinary Arts" },
  { id: "sports", label: "Sports" },
];

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function TalentsPage() {
  const [talents, setTalents] = useState<Talent[]>([]);
  const [filteredTalents, setFilteredTalents] = useState<Talent[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIndustry, setSelectedIndustry] = useState<Industry | "all">("all");
  const [searchTerm, setSearchTerm] = useState("");

  // Fetch talents from API
  useEffect(() => {
    const fetchTalents = async () => {
      try {
        setLoading(true);
        const response = await fetch('/api/talents');
        const data = await response.json();
        setTalents(data);
      } catch (error) {
        console.error('Error fetching talents:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchTalents();
  }, []);

  // Process URL params for industry filter
  useEffect(() => {
    const url = new URL(window.location.href);
    const industryParam = url.searchParams.get("industry");

    if (industryParam && ["acting", "modeling", "music", "culinary", "sports"].includes(industryParam)) {
      setSelectedIndustry(industryParam as Industry);
    }
  }, []);

  // Filter talents based on selected industry and search term
  useEffect(() => {
    let result = talents;

    // Filter by industry
    if (selectedIndustry !== "all") {
      result = result.filter((talent) => talent.industry === selectedIndustry);
    }

    // Filter by search term
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(
        (talent) =>
          talent.name.toLowerCase().includes(term) ||
          talent.tagline.toLowerCase().includes(term) ||
          talent.skills.some(skill => skill.toLowerCase().includes(term))
      );
    }

    setFilteredTalents(result);
  }, [selectedIndustry, searchTerm, talents]);

  // Handle industry filter click
  const handleIndustryChange = (industry: Industry | "all") => {
    setSelectedIndustry(industry);

    // Update URL without page reload
    const url = new URL(window.location.href);
    if (industry === "all") {
      url.searchParams.delete("industry");
    } else {
      url.searchParams.set("industry", industry);
    }
    window.history.pushState({}, "", url);
  };


  return (
    <MainLayout>
      <div className="bg-black text-white">
        <PageIntro
          label="The roster"
          title={<>Our <span className="text-gold">talent</span></>}
          intro="Discover our roster across music, sport, fashion, acting and food. Filter by industry or search by name and skill."
        />

        <section aria-label="Find talent" className="container mx-auto px-4">
          <div className="flex flex-col gap-6 border-y border-white/10 py-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Industry">
              {INDUSTRIES.map((industry) => {
                const active = selectedIndustry === industry.id;
                return (
                  <button
                    key={industry.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleIndustryChange(industry.id)}
                    className={`rounded-full px-4 py-2 text-xs font-semibold uppercase tracking-wider transition-colors duration-200 ${
                      active ? "bg-white text-black" : "border border-white/20 text-white/70 hover:border-gold hover:text-gold"
                    }`}
                  >
                    {industry.label}
                  </button>
                );
              })}
            </div>
            <input
              type="search"
              aria-label="Search talent"
              placeholder="Search by name, skill, or keyword..."
              className="w-full rounded-full border border-white/20 bg-transparent px-5 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-gold focus:outline-none lg:max-w-sm"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </section>

        {/* Talent grid */}
        <section aria-label="Talent" className="container mx-auto px-4 py-14 md:py-20">
          {loading ? (
            <p className="py-12 text-center text-xs uppercase tracking-[0.3em] text-white/50">Loading talents…</p>
          ) : filteredTalents.length > 0 ? (
            <ul className="grid grid-cols-1 gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3" data-reveal-group>
              {filteredTalents.map((talent, index) => (
                <li key={talent.id}>
                  <Link href={`/talents/${talent.id}`} className="group block">
                    <div className="relative aspect-[3/4] overflow-hidden rounded-sm bg-charcoal">
                      <Image
                        // Portfolio photos on Google Drive refuse requests that say which page they're on
                        referrerPolicy="no-referrer"
                        src={talent.cover_image || talent.imageSrc}
                        alt={talent.name}
                        fill
                        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                        quality={80}
                        className="object-cover grayscale-[35%] transition duration-700 ease-out group-hover:scale-[1.04] group-hover:grayscale-0"
                        loading={index < 6 ? "eager" : "lazy"}
                      />
                      <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
                      <span className="absolute left-4 top-4 rounded-full border border-white/25 bg-black/40 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/90 backdrop-blur-sm">
                        {capitalise(talent.industry)}
                      </span>
                      <div className="absolute inset-x-0 bottom-0 p-5">
                        <h2 className="font-display text-4xl leading-none tracking-wide text-white transition-colors duration-300 group-hover:text-gold">
                          {talent.name}
                        </h2>
                        {talent.location && (
                          <p className="mt-2 text-xs uppercase tracking-[0.2em] text-white/60">{talent.location}</p>
                        )}
                      </div>
                    </div>
                    {talent.tagline && <p className="mt-4 line-clamp-2 text-sm text-white/60">{talent.tagline}</p>}
                    {talent.skills.length > 0 && (
                      <p className="mt-2 text-xs uppercase tracking-wider text-white/40">
                        {talent.skills.slice(0, 3).join(" · ")}
                        {talent.skills.length > 3 && ` · +${talent.skills.length - 3}`}
                      </p>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-16 text-center">
              <h2 className="mb-3 font-display text-4xl tracking-wide">No talents found</h2>
              <p className="text-white/50">Try adjusting your filters or search term</p>
            </div>
          )}
        </section>
      </div>
    </MainLayout>
  );
}
