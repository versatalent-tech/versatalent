/**
 * Picks the photos for the home page's cinematic sections from the talents'
 * own portfolios. Pure, so it can be tested without a database.
 */

export type PortfolioSource = {
  talentId: string;
  name: string;
  featured: boolean;
  portfolio: unknown;
};

export type HomePhoto = {
  src: string;
  alt: string;
  talentId: string;
};

// Only images the site actually hosts or links to: uploads through the admin
// (/api/uploads/...) and full https URLs. Old files in /public are left out.
function usableUrl(url: unknown): url is string {
  return typeof url === "string" && (url.startsWith("/api/uploads/") || url.startsWith("https://"));
}

/**
 * Image items from each talent's portfolio, featured talents first, taken in
 * turns (one from each talent, then the next round) so no single talent fills
 * the strip. At most `limit` photos.
 */
export function pickHomePhotos(talents: PortfolioSource[], limit = 12): HomePhoto[] {
  const ordered = [...talents].sort((a, b) => Number(b.featured) - Number(a.featured));
  const queues = ordered.map((t) => {
    const items = Array.isArray(t.portfolio) ? t.portfolio : [];
    const seen = new Set<string>();
    return items
      .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
      .filter((item) => item.type === "image" && usableUrl(item.url))
      .filter((item) => {
        const url = item.url as string;
        if (seen.has(url)) return false;
        seen.add(url);
        return true;
      })
      .map((item) => {
        const title = typeof item.title === "string" ? item.title.trim() : "";
        return { src: item.url as string, alt: title ? `${t.name}, ${title}` : t.name, talentId: t.talentId };
      });
  });

  const photos: HomePhoto[] = [];
  for (let round = 0; photos.length < limit; round++) {
    let added = false;
    for (const queue of queues) {
      if (round < queue.length && photos.length < limit) {
        photos.push(queue[round]);
        added = true;
      }
    }
    if (!added) break;
  }
  return photos;
}
