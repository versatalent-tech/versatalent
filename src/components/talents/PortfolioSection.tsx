"use client";

import { useState, useEffect, useMemo } from "react";
import type { PortfolioItem } from "@/lib/data/talents";
import { FilterTabs } from "./FilterTabs";
import { SectionHeading } from "@/components/home/cinematic/SectionHeading";
import { MasonryGrid } from "./MasonryGrid";
import { EnhancedLightbox } from "./EnhancedLightbox";
import { GridSkeleton, MasonrySkeleton } from "@/components/ui/image-skeleton";

interface PortfolioSectionProps {
  portfolioItems: PortfolioItem[];
}

export function PortfolioSection({ portfolioItems }: PortfolioSectionProps) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [activeFilter, setActiveFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'grid' | 'masonry'>('grid');
  const [isLoading, setIsLoading] = useState(true);

  // Simulate initial loading
  useEffect(() => {
    const timer = setTimeout(() => setIsLoading(false), 500);
    return () => clearTimeout(timer);
  }, []);

  // Filter items based on active filter
  const filteredItems = useMemo(() => {
    if (activeFilter === 'all') {
      return portfolioItems;
    }

    if (activeFilter === 'featured') {
      return portfolioItems.filter(item => item.featured);
    }

    if (activeFilter === 'professional') {
      return portfolioItems.filter(item => item.professional);
    }

    // Filter by category
    return portfolioItems.filter(item =>
      item.category?.toLowerCase() === activeFilter.toLowerCase()
    );
  }, [portfolioItems, activeFilter]);

  const handleItemClick = (index: number) => {
    setSelectedIndex(index);
  };

  const handleLightboxClose = () => {
    setSelectedIndex(null);
  };

  const handleLightboxNext = () => {
    if (selectedIndex !== null) {
      setSelectedIndex((selectedIndex + 1) % filteredItems.length);
    }
  };

  const handleLightboxPrevious = () => {
    if (selectedIndex !== null) {
      setSelectedIndex((selectedIndex - 1 + filteredItems.length) % filteredItems.length);
    }
  };

  return (
    <section
      className="border-t border-white/10 py-20 md:py-28"
    >
      <div className="container mx-auto px-4">
        {/* Section Header */}
        <SectionHeading
          label="Portfolio"
          title={<>The <span className="text-gold">work</span></>}
          aside="A curated collection of professional work"
        />

        {/* Filter Tabs */}
        <div>
          <FilterTabs
            portfolioItems={portfolioItems}
            activeFilter={activeFilter}
            onFilterChange={setActiveFilter}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
          />
        </div>

        {/* Portfolio Grid/Masonry */}
        <div
          className="mt-8"
        >
          {isLoading ? (
            viewMode === 'grid' ? (
              <GridSkeleton count={8} />
            ) : (
              <MasonrySkeleton count={8} />
            )
          ) : (
            <MasonryGrid
              items={filteredItems}
              onItemClick={handleItemClick}
              viewMode={viewMode}
            />
          )}
        </div>

        {/* Stats Section */}
        {!isLoading && (
          <div
            className="mt-12 grid grid-cols-2 md:grid-cols-4 gap-4"
          >
            <div className="rounded-sm border border-white/10 bg-charcoal p-5 text-center">
              <div className="font-display text-4xl tracking-wide text-white">
                {portfolioItems.length}
              </div>
              <div className="text-xs uppercase tracking-[0.2em] text-white/50">Total Works</div>
            </div>
            <div className="rounded-sm border border-white/10 bg-charcoal p-5 text-center">
              <div className="font-display text-4xl tracking-wide text-gold">
                {portfolioItems.filter(i => i.featured).length}
              </div>
              <div className="text-xs uppercase tracking-[0.2em] text-white/50">Featured</div>
            </div>
            <div className="rounded-sm border border-white/10 bg-charcoal p-5 text-center">
              <div className="font-display text-4xl tracking-wide text-white">
                {portfolioItems.filter(i => i.professional).length}
              </div>
              <div className="text-xs uppercase tracking-[0.2em] text-white/50">Professional</div>
            </div>
            <div className="rounded-sm border border-white/10 bg-charcoal p-5 text-center">
              <div className="font-display text-4xl tracking-wide text-white">
                {[...new Set(portfolioItems.map(i => i.category))].filter(Boolean).length}
              </div>
              <div className="text-xs uppercase tracking-[0.2em] text-white/50">Categories</div>
            </div>
          </div>
        )}
      </div>

      {/* Enhanced Lightbox */}
      {selectedIndex !== null && (
        <EnhancedLightbox
          items={filteredItems}
          currentIndex={selectedIndex}
          isOpen={selectedIndex !== null}
          onClose={handleLightboxClose}
          onNext={handleLightboxNext}
          onPrevious={handleLightboxPrevious}
        />
      )}
    </section>
  );
}

