"use client";

import { Button } from "@/components/ui/button";
import { Grid, List } from "lucide-react";
import type { PortfolioItem } from "@/lib/data/talents";

interface FilterTabsProps {
  portfolioItems: PortfolioItem[];
  activeFilter: string;
  onFilterChange: (filter: string) => void;
  viewMode: 'grid' | 'masonry';
  onViewModeChange: (mode: 'grid' | 'masonry') => void;
}

export function FilterTabs({
  portfolioItems,
  activeFilter,
  onFilterChange,
  viewMode,
  onViewModeChange
}: FilterTabsProps) {
  // Get unique categories with counts
  const categories = portfolioItems.reduce((acc, item) => {
    const category = item.category || 'Uncategorized';
    acc[category] = (acc[category] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  // Get featured count
  const featuredCount = portfolioItems.filter(item => item.featured).length;
  const professionalCount = portfolioItems.filter(item => item.professional).length;

  const filters = [
    { id: 'all', label: 'All', count: portfolioItems.length },
    { id: 'featured', label: 'Featured', count: featuredCount },
    { id: 'professional', label: 'Professional', count: professionalCount },
    ...Object.entries(categories).map(([category, count]) => ({
      id: category.toLowerCase(),
      label: category,
      count
    }))
  ];

  return (
    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {filters.map((filter) => {
          const isActive = activeFilter === filter.id;

          return (
            <button
              key={filter.id}
              onClick={() => onFilterChange(filter.id)}
              className={`
                px-4 py-2 rounded-full font-semibold uppercase tracking-wider text-xs transition-colors duration-200
                ${isActive
                  ? 'bg-white text-black'
                  : 'border border-white/20 text-white/70 hover:border-gold hover:text-gold'
                }
              `}
            >
              <div className="flex items-center gap-2">
                <span>{filter.label}</span>
                <span className={`
                  text-xs px-1.5 py-0.5 rounded-full
                  ${isActive ? 'bg-black/10' : 'bg-white/10'}
                `}>
                  {filter.count}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* View Mode Toggle */}
      <div className="flex items-center gap-2">
        <span className="text-xs uppercase tracking-[0.2em] text-white/50 mr-2">View:</span>
        <div className="flex rounded-full border border-white/15 p-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onViewModeChange('grid')}
            className={`h-8 px-3 rounded-full ${
              viewMode === 'grid' ? 'bg-white text-black hover:bg-white' : 'text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Grid className="w-4 h-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onViewModeChange('masonry')}
            className={`h-8 px-3 rounded-full ${
              viewMode === 'masonry' ? 'bg-white text-black hover:bg-white' : 'text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            <List className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
