import { sql, query } from '@/lib/db/client';
import { cache, CACHE_TTL } from '@/lib/utils/cache';
import { logAudit, type AuditActor } from './audit-log';
import { saveTalentPortfolio } from './portfolio';
import {
  HOME_PHOTO_LIMIT,
  homePhotos,
  parsePicks,
  resolvePicks,
  usablePhotos,
  type HomePhoto,
  type HomePhotoPick,
  type PortfolioSource,
} from '@/lib/talents/home-photos';
import type {
  Talent,
  CreateTalentRequest,
  UpdateTalentRequest,
  Industry,
} from '@/lib/db/types';

// Cache keys
const CACHE_KEYS = {
  ALL_TALENTS: 'talents:all',
  FEATURED_TALENTS: 'talents:featured',
  byIndustry: (industry: Industry) => `talents:industry:${industry}`,
  byId: (id: string) => `talents:id:${id}`,
};

// Invalidate all talent caches (call after create/update/delete)
export function invalidateTalentCache(): void {
  cache.invalidatePrefix('talents:');
}

// Helper function to map database row to Talent
// Maps snake_case database fields to match frontend expectations
function mapRowToTalent(row: any): Talent {
  return {
    id: row.id,
    name: row.name,
    industry: row.industry,
    gender: row.gender,
    age_group: row.age_group,
    ageGroup: row.age_group, // Backward compatibility
    profession: row.profession,
    location: row.location,
    bio: row.bio,
    tagline: row.tagline,
    skills: row.skills || [],
    image_src: row.image_src,
    imageSrc: row.image_src, // Backward compatibility
    cover_image: row.cover_image,
    featured: row.featured || false,
    is_active: row.is_active !== false,
    social_links: row.social_links || {},
    socialLinks: row.social_links || {}, // Backward compatibility
    portfolio: row.portfolio || [],
    industry_details: row.industry_details || {},
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  } as any;
}

/**
 * Get all talents with optional filters
 */
export async function getAllTalents(options: {
  industry?: Industry;
  featured?: boolean;
  activeOnly?: boolean;
} = {}): Promise<Talent[]> {
  const { industry, featured, activeOnly = true } = options;

  // Build dynamic query using template literals
  let baseQuery = `SELECT * FROM talents WHERE 1=1`;
  const conditions: string[] = [];
  const params: any[] = [];

  if (activeOnly) {
    conditions.push(`is_active = true`);
  }

  if (industry) {
    conditions.push(`industry = ${params.length + 1}`);
    params.push(industry);
  }

  if (featured !== undefined) {
    conditions.push(`featured = ${params.length + 1}`);
    params.push(featured);
  }

  if (conditions.length > 0) {
    baseQuery += ` AND ` + conditions.join(' AND ');
  }

  baseQuery += ' ORDER BY created_at DESC';

  // Use the query helper for parameterized queries
  const rows = await query(baseQuery, params);
  return rows.map(mapRowToTalent);
}

/**
 * Get featured talents (for homepage) - with caching
 */
export async function getFeaturedTalents(): Promise<Talent[]> {
  // Check cache first
  const cached = cache.get<Talent[]>(CACHE_KEYS.FEATURED_TALENTS);
  if (cached) {
    return cached;
  }

  const rows = await sql`
    SELECT * FROM talents
    WHERE is_active = true AND featured = true
    ORDER BY created_at DESC
  `;
  const talents = rows.map(mapRowToTalent);

  // Cache for 2 minutes (featured talents don't change often)
  cache.set(CACHE_KEYS.FEATURED_TALENTS, talents, CACHE_TTL.MEDIUM * 2);

  return talents;
}

/**
 * Get talents by industry - with caching
 */
export async function getTalentsByIndustry(industry: Industry): Promise<Talent[]> {
  const cacheKey = CACHE_KEYS.byIndustry(industry);

  // Check cache first
  const cached = cache.get<Talent[]>(cacheKey);
  if (cached) {
    return cached;
  }

  const rows = await sql`
    SELECT * FROM talents
    WHERE is_active = true AND industry = ${industry}
    ORDER BY created_at DESC
  `;
  const talents = rows.map(mapRowToTalent);

  // Cache for 1 minute
  cache.set(cacheKey, talents, CACHE_TTL.MEDIUM);

  return talents;
}

/**
 * Get a single talent by ID
 */
export async function getTalentById(id: string): Promise<Talent | null> {
  try {
    const rows = await sql`
      SELECT * FROM talents
      WHERE id = ${id}
      LIMIT 1
    `;

    if (rows.length === 0) {
      return null;
    }

    return mapRowToTalent(rows[0]);
  } catch (error: any) {
    // Handle invalid UUID format
    if (error.code === '22P02') {
      return null;
    }
    throw error;
  }
}

/**
 * Search talents by name, tagline, or skills
 */
export async function searchTalents(searchTerm: string): Promise<Talent[]> {
  const rows = await sql`
    SELECT * FROM talents
    WHERE is_active = true
    AND (
      name ILIKE ${'%' + searchTerm + '%'}
      OR tagline ILIKE ${'%' + searchTerm + '%'}
      OR EXISTS (
        SELECT 1 FROM unnest(skills) AS skill
        WHERE skill ILIKE ${'%' + searchTerm + '%'}
      )
    )
    ORDER BY created_at DESC
  `;

  return rows.map(mapRowToTalent);
}

/**
 * Create a new talent
 */
export async function createTalent(data: CreateTalentRequest): Promise<Talent> {
  const {
    name,
    industry,
    gender,
    age_group,
    profession,
    location,
    bio,
    tagline,
    skills,
    image_src,
    cover_image,
    featured = false,
    is_active = true,
    social_links = {},
    portfolio = [],
    industry_details = {},
  } = data;

  const rows = await sql`
    INSERT INTO talents (
      name, industry, gender, age_group, profession, location,
      bio, tagline, skills, image_src, cover_image, featured, is_active,
      social_links, industry_details
    ) VALUES (
      ${name}, ${industry}, ${gender}, ${age_group}, ${profession}, ${location},
      ${bio}, ${tagline}, ${skills}, ${image_src}, ${cover_image || null}, ${featured}, ${is_active},
      ${JSON.stringify(social_links)}, ${JSON.stringify(industry_details)}
    )
    RETURNING *
  `;
  let row = rows[0];
  if (Array.isArray(portfolio) && portfolio.length > 0) {
    await saveTalentPortfolio(row.id, portfolio);
    row = (await sql`SELECT * FROM talents WHERE id = ${row.id}`)[0];
  }

  // Invalidate all talent caches after creating a new talent
  invalidateTalentCache();

  return mapRowToTalent(row);
}

/**
 * Update an existing talent
 */
export async function updateTalent(
  id: string,
  data: UpdateTalentRequest
): Promise<Talent | null> {
  // The portfolio lives in the shared portfolio table: saved first, so the
  // talent row read back below carries its refreshed copy
  if (Array.isArray(data.portfolio)) {
    const exists = await sql`SELECT 1 FROM talents WHERE id = ${id}`;
    if (exists.length === 0) return null;
    await saveTalentPortfolio(id, data.portfolio);
    invalidateTalentCache();
  }

  // Define allowed fields (database columns only; not the portfolio, above)
  const allowedFields = [
    'name', 'industry', 'gender', 'age_group', 'profession', 'location',
    'bio', 'tagline', 'skills', 'image_src', 'cover_image', 'featured', 'is_active',
    'social_links', 'industry_details'
  ];

  const updates: string[] = [];
  const params: any[] = [];
  let paramIndex = 1;

  // Build dynamic SET clause - only for allowed fields
  Object.entries(data).forEach(([key, value]) => {
    // Skip fields that aren't in the allowed list (id, created_at, updated_at, camelCase fields, etc.)
    if (!allowedFields.includes(key)) {
      return;
    }

    if (value !== undefined) {
      if (key === 'social_links' || key === 'industry_details') {
        updates.push(`${key} = $${paramIndex}`);
        params.push(JSON.stringify(value));
      } else if (key === 'skills') {
        updates.push(`${key} = $${paramIndex}`);
        params.push(value);
      } else {
        updates.push(`${key} = $${paramIndex}`);
        params.push(value);
      }
      paramIndex++;
    }
  });

  if (updates.length === 0) {
    console.log(`[DB] No fields to update for talent ${id}, returning existing talent`);
    return getTalentById(id);
  }

  const queryText = `
    UPDATE talents
    SET ${updates.join(', ')}, updated_at = NOW()
    WHERE id = $${paramIndex}
    RETURNING *
  `;

  params.push(id);

  console.log('[DB] Executing UPDATE query:', {
    talentId: id,
    fieldsToUpdate: updates.length,
    fields: updates,
    query: queryText,
    paramCount: params.length
  });

  try {
    const result = await query(queryText, params);

    if (result.length === 0) {
      console.error(`[DB] No talent found with id ${id} after update`);
      return null;
    }

    console.log(`[DB] Successfully updated talent ${id}`);

    // Invalidate all talent caches after updating
    invalidateTalentCache();

    return mapRowToTalent(result[0]);
  } catch (error) {
    console.error('[DB] Update query failed:', {
      error: error instanceof Error ? error.message : 'Unknown error',
      query: queryText,
      paramCount: params.length,
      fields: updates
    });
    throw error;
  }
}

/**
 * Soft delete a talent (set is_active to false)
 */
export async function deactivateTalent(id: string): Promise<boolean> {
  const rows = await sql`
    UPDATE talents
    SET is_active = false, updated_at = NOW()
    WHERE id = ${id}
    RETURNING id
  `;

  // Invalidate cache after deactivation
  if (rows.length > 0) {
    invalidateTalentCache();
  }

  return rows.length > 0;
}

/**
 * Hard delete a talent (permanent removal)
 */
export async function deleteTalent(id: string): Promise<boolean> {
  const rows = await sql`
    DELETE FROM talents
    WHERE id = ${id}
    RETURNING id
  `;

  // Invalidate cache after deletion
  if (rows.length > 0) {
    invalidateTalentCache();
  }

  return rows.length > 0;
}

/**
 * Toggle featured status for a talent
 */
export async function toggleFeatured(id: string): Promise<Talent | null> {
  const rows = await sql`
    UPDATE talents
    SET featured = NOT featured, updated_at = NOW()
    WHERE id = ${id}
    RETURNING *
  `;

  if (rows.length === 0) {
    return null;
  }

  // Invalidate cache after toggle
  invalidateTalentCache();

  return mapRowToTalent(rows[0]);
}

// The admin's choice of home page photos lives in platform_settings under
// this key (not in the settings catalogue, which holds single values only)
const HOME_PHOTOS_KEY = 'home.photos';

async function activePortfolios(): Promise<PortfolioSource[]> {
  const rows = await sql`SELECT id, name, featured, portfolio FROM talents WHERE is_active = true ORDER BY name`;
  return rows.map((r) => ({ talentId: r.id as string, name: r.name as string, featured: !!r.featured, portfolio: r.portfolio }));
}

/** The admin's chosen home page photos, as saved (may include photos no longer available) */
export async function getHomePhotoPicks(): Promise<HomePhotoPick[]> {
  try {
    const rows = await sql`SELECT value FROM platform_settings WHERE key = ${HOME_PHOTOS_KEY}`;
    return parsePicks(rows[0]?.value);
  } catch (error) {
    console.error('[talents] Could not read the chosen home photos:', error);
    return [];
  }
}

/**
 * Photos for the home page's cinematic sections, from the active talents'
 * own portfolios: the admin's choice if any of it is still available,
 * otherwise featured talents first, taking turns. See
 * src/lib/talents/home-photos.ts for the rules.
 */
export async function getHomePortfolioPhotos(limit = HOME_PHOTO_LIMIT): Promise<HomePhoto[]> {
  const [talents, picks] = await Promise.all([activePortfolios(), getHomePhotoPicks()]);
  return homePhotos(talents, picks, limit);
}

/** For the admin picker: every usable photo, grouped by active talent, plus the current choice */
export async function getHomePhotoOptions(): Promise<{
  talents: { id: string; name: string; featured: boolean; photos: HomePhoto[] }[];
  chosen: HomePhoto[];
  missing: number;
}> {
  const [talents, picks] = await Promise.all([activePortfolios(), getHomePhotoPicks()]);
  const chosen = resolvePicks(talents, picks);
  return {
    talents: talents
      .map((t) => ({ id: t.talentId, name: t.name, featured: t.featured, photos: usablePhotos(t) }))
      .filter((t) => t.photos.length > 0),
    chosen,
    missing: Math.max(0, Math.min(picks.length, HOME_PHOTO_LIMIT) - chosen.length),
  };
}

/**
 * Saves the admin's choice. Only photos still in an active talent's portfolio
 * are kept; an empty list hands the choice back to the site. Audited.
 */
export async function saveHomePhotoPicks(picks: HomePhotoPick[], actor: AuditActor): Promise<HomePhoto[]> {
  const talents = await activePortfolios();
  const chosen = resolvePicks(talents, picks);
  const before = await getHomePhotoPicks();
  const value = chosen.map((p) => ({ talentId: p.talentId, url: p.src }));
  await sql`
    INSERT INTO platform_settings (key, value, confirmed, updated_by, updated_at)
    VALUES (${HOME_PHOTOS_KEY}, ${JSON.stringify(value)}, true, ${actor.userId ?? null}, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()
  `;
  await logAudit(actor, 'update', 'platform_setting', HOME_PHOTOS_KEY, { before: { count: before.length }, after: { count: value.length } });
  return chosen;
}
