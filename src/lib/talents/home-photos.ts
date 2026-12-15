/**
 * Picks the photos for the home page's cinematic sections from the talents'
 * own portfolios. Pure, so it can be tested without a database.
 *
 * An admin can choose the photos and their order (Admin → Home page photos);
 * without a choice, or when none of the chosen photos is still available,
 * the site picks them itself (pickHomePhotos).
 */

/** The most photos the home page uses */
export const HOME_PHOTO_LIMIT = 12;

/** A chosen photo: which talent's portfolio, and which image in it */
export type HomePhotoPick = { talentId: string; url: string };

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

/** A talent's portfolio images the home page can use, in portfolio order, without repeats */
export function usablePhotos(t: PortfolioSource): HomePhoto[] {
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
}

/**
 * The admin's chosen photos, in the chosen order. A pick whose talent is no
 * longer active, or whose image was removed from the portfolio, is skipped;
 * repeats are dropped. At most `limit`.
 */
export function resolvePicks(talents: PortfolioSource[], picks: HomePhotoPick[], limit = HOME_PHOTO_LIMIT): HomePhoto[] {
  const byTalent = new Map(talents.map((t) => [t.talentId, usablePhotos(t)]));
  const seen = new Set<string>();
  const photos: HomePhoto[] = [];
  for (const pick of picks) {
    const key = `${pick.talentId} ${pick.url}`;
    if (seen.has(key) || photos.length >= limit) continue;
    const photo = byTalent.get(pick.talentId)?.find((p) => p.src === pick.url);
    if (!photo) continue;
    seen.add(key);
    photos.push(photo);
  }
  return photos;
}

/** What the home page shows: the admin's choice when any of it is still available, otherwise the automatic pick */
export function homePhotos(talents: PortfolioSource[], picks: HomePhotoPick[], limit = HOME_PHOTO_LIMIT): HomePhoto[] {
  const chosen = resolvePicks(talents, picks, limit);
  return chosen.length > 0 ? chosen : pickHomePhotos(talents, limit);
}

/** Reads a stored choice defensively: anything malformed is ignored */
export function parsePicks(value: unknown): HomePhotoPick[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is Record<string, unknown> => !!v && typeof v === "object")
    .filter((v) => typeof v.talentId === "string" && typeof v.url === "string")
    .map((v) => ({ talentId: v.talentId as string, url: v.url as string }));
}

/**
 * Image items from each talent's portfolio, featured talents first, taken in
 * turns (one from each talent, then the next round) so no single talent fills
 * the strip. At most `limit` photos.
 */
export function pickHomePhotos(talents: PortfolioSource[], limit = HOME_PHOTO_LIMIT): HomePhoto[] {
  const ordered = [...talents].sort((a, b) => Number(b.featured) - Number(a.featured));
  const queues = ordered.map(usablePhotos);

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
