import { sql } from '../client';
import { logAudit, type AuditActor } from './audit-log';
import { cache } from '@/lib/utils/cache';
import type { PortfolioItem as TalentPortfolioItem } from '@/lib/db/types';

/**
 * The site's one portfolio (migration 069). Every photo or video lives once
 * in portfolio_items and can be linked to several talents; the Creative
 * portfolio shows the items put on it. A talent's portfolio (talents.portfolio)
 * is a read-only copy the database refreshes from here.
 */

/** Saves a talent's whole portfolio as the talent editor sends it */
export async function saveTalentPortfolio(talentId: string, items: TalentPortfolioItem[]): Promise<void> {
  await sql`SELECT save_talent_portfolio(${talentId}::uuid, ${JSON.stringify(items ?? [])}::jsonb)`;
}

const PORTFOLIO_MESSAGES = {
  NOT_FOUND: 'That portfolio item no longer exists',
  UNKNOWN_TALENT: 'One of the chosen talents no longer exists',
  NOT_A_MODEL: 'Only active models can be tagged in Creative work',
} as const;

/** Talent pages are cached: clear them when a shared item changes (as invalidateTalentCache does) */
const refreshTalentPages = () => cache.invalidatePrefix('talents:');

export class PortfolioError extends Error {
  readonly code: keyof typeof PORTFOLIO_MESSAGES;
  constructor(code: keyof typeof PORTFOLIO_MESSAGES) {
    super(PORTFOLIO_MESSAGES[code]);
    this.name = 'PortfolioError';
    this.code = code;
  }
}

export interface PortfolioTalent {
  id: string;
  name: string;
}

/** One item as the Creative portfolio shows and edits it */
export interface CreativePortfolioItem {
  id: string;
  title: string;
  brand: string | null;
  description: string | null;
  image_url: string;
  image_alt: string | null;
  video_url: string | null;
  consent_confirmed: boolean;
  published: boolean;
  display_order: number;
  /** Where it was added: made in the Creative admin, or from a talent's portfolio */
  source: 'creative' | 'talent';
  /** The talents in it; their pages link to it once it's published */
  talents: PortfolioTalent[];
}

export interface CreativePortfolioInput {
  title: string;
  brand: string | null;
  description: string | null;
  image_url: string;
  image_alt: string | null;
  video_url: string | null;
  consent_confirmed: boolean;
  published: boolean;
  display_order: number;
  talent_ids: string[];
}

const creativeRow = (r: any): CreativePortfolioItem => ({
  id: r.id,
  title: r.title,
  brand: r.client || null,
  description: r.description || null,
  // A video's poster is its thumbnail
  image_url: r.media_type === 'video' ? r.thumbnail_url || '' : r.url,
  image_alt: r.image_alt,
  video_url: r.media_type === 'video' ? r.url : null,
  consent_confirmed: r.consent_confirmed,
  published: r.creative_published,
  display_order: r.creative_order,
  source: r.source,
  talents: r.talents ?? [],
});

/** The Creative portfolio: published only for the public pages, everything for the admin */
export async function listCreativePortfolio(publishedOnly: boolean): Promise<CreativePortfolioItem[]> {
  const rows = await sql`
    SELECT i.*,
           COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name) ORDER BY t.name)
                       FROM portfolio_item_talents l JOIN talents t ON t.id = l.talent_id
                      WHERE l.item_id = i.id AND (t.is_active OR NOT ${publishedOnly})), '[]') AS talents
      FROM portfolio_items i
     WHERE i.on_creative AND ((i.creative_published AND i.consent_confirmed) OR NOT ${publishedOnly})
     ORDER BY i.creative_order, i.created_at DESC`;
  return rows.map(creativeRow);
}

/** Creative is for models only: anyone newly tagged must be an active model (people already tagged stay) */
async function assertTalents(ids: string[], itemId: string | null): Promise<void> {
  if (ids.length === 0) return;
  const rows = await sql`
    SELECT t.id, t.is_active AND t.industry = 'modeling' AS model,
           EXISTS (SELECT 1 FROM portfolio_item_talents l WHERE l.talent_id = t.id AND l.item_id = ${itemId}::uuid) AS tagged
      FROM talents t WHERE t.id = ANY(${ids}::uuid[])`;
  if (rows.length !== new Set(ids).size) throw new PortfolioError('UNKNOWN_TALENT');
  if (rows.some((r: any) => !r.model && !r.tagged)) throw new PortfolioError('NOT_A_MODEL');
}

/** Links exactly these talents; new ones get it at the end of their portfolio */
function linkQueries(itemId: string, talentIds: string[]) {
  return [
    sql`DELETE FROM portfolio_item_talents WHERE item_id = ${itemId} AND NOT (talent_id = ANY(${talentIds}::uuid[]))`,
    sql`INSERT INTO portfolio_item_talents (item_id, talent_id, position)
        SELECT ${itemId}::uuid, t.id,
               COALESCE((SELECT max(position) FROM portfolio_item_talents x WHERE x.talent_id = t.id), 0) + 1
          FROM talents t WHERE t.id = ANY(${talentIds}::uuid[])
        ON CONFLICT (item_id, talent_id) DO NOTHING`,
  ];
}

/** Adds (id null) or saves an item on the Creative portfolio; returns its id */
export async function saveCreativePortfolioItem(id: string | null, v: CreativePortfolioInput, actor: AuditActor): Promise<string> {
  const talentIds = [...new Set(v.talent_ids)];
  await assertTalents(talentIds, id);
  const mediaType = v.video_url ? 'video' : 'image';
  const url = v.video_url ?? v.image_url;
  const thumbnail = v.video_url ? v.image_url : null;
  let itemId = id;
  let before: unknown = null;
  if (id) {
    const existing = await sql`SELECT row_to_json(i) AS item FROM portfolio_items i WHERE id = ${id} AND on_creative`;
    if (existing.length === 0) throw new PortfolioError('NOT_FOUND');
    before = existing[0].item;
    await sql.transaction([
      sql`UPDATE portfolio_items SET title = ${v.title}, client = ${v.brand}, description = ${v.description}, media_type = ${mediaType},
                 url = ${url}, thumbnail_url = ${thumbnail}, image_alt = ${v.image_alt}, consent_confirmed = ${v.consent_confirmed},
                 creative_published = ${v.published}, creative_order = ${v.display_order}, updated_at = now()
           WHERE id = ${id}`,
      ...linkQueries(id, talentIds),
    ]);
  } else {
    const rows = await sql`
      INSERT INTO portfolio_items (title, client, description, media_type, url, thumbnail_url, image_alt, source,
                                   on_creative, consent_confirmed, creative_published, creative_order)
      VALUES (${v.title}, ${v.brand}, ${v.description}, ${mediaType}, ${url}, ${thumbnail}, ${v.image_alt}, 'creative',
              true, ${v.consent_confirmed}, ${v.published}, ${v.display_order})
      RETURNING id`;
    itemId = rows[0].id as string;
    if (talentIds.length > 0) await sql.transaction(linkQueries(itemId!, talentIds));
  }
  refreshTalentPages();
  await logAudit(actor, id ? 'creative_portfolio_updated' : 'creative_portfolio_created', 'portfolio_item', itemId, {
    before,
    after: { ...v, talent_ids: talentIds },
  });
  return itemId!;
}

/**
 * Takes an item off the Creative portfolio. One made in the Creative admin is
 * deleted (from the talents' pages too); a talent's own photo stays in their
 * portfolio.
 */
export async function removeCreativePortfolioItem(id: string, actor: AuditActor): Promise<void> {
  const rows = await sql`SELECT row_to_json(i) AS item, i.source FROM portfolio_items i WHERE id = ${id} AND on_creative`;
  if (rows.length === 0) throw new PortfolioError('NOT_FOUND');
  if (rows[0].source === 'creative') {
    await sql`DELETE FROM portfolio_items WHERE id = ${id}`;
  } else {
    await sql`UPDATE portfolio_items SET on_creative = false, creative_published = false, updated_at = now() WHERE id = ${id}`;
  }
  refreshTalentPages();
  await logAudit(actor, 'creative_portfolio_deleted', 'portfolio_item', id, { before: rows[0].item });
}

/** Photos in active models' portfolios that aren't on the Creative portfolio yet, for the admin's picker */
export interface TalentPhotoOption {
  id: string;
  title: string;
  image_url: string;
  client: string | null;
  talents: PortfolioTalent[];
}

export async function listTalentPhotosForCreative(): Promise<TalentPhotoOption[]> {
  const rows = await sql`
    SELECT i.id, i.title, i.client, COALESCE(NULLIF(btrim(i.thumbnail_url), ''), i.url) AS image_url,
           json_agg(json_build_object('id', t.id, 'name', t.name) ORDER BY t.name) AS talents,
           min(t.name) AS first_name, min(l.position) AS first_position
      FROM portfolio_items i
      JOIN portfolio_item_talents l ON l.item_id = i.id
      JOIN talents t ON t.id = l.talent_id AND t.is_active AND t.industry = 'modeling'
     WHERE NOT i.on_creative AND i.source = 'talent'
       AND (i.media_type = 'image' OR NULLIF(btrim(i.thumbnail_url), '') IS NOT NULL)
     GROUP BY i.id
     ORDER BY first_name, first_position`;
  return rows.map((r: any) => ({ id: r.id, title: r.title, image_url: r.image_url, client: r.client || null, talents: r.talents }));
}

/** Puts a talent's photo on the Creative portfolio, unpublished until the brand's consent is recorded */
export async function addTalentPhotoToCreative(itemId: string, actor: AuditActor): Promise<void> {
  const rows = await sql`
    UPDATE portfolio_items
       SET on_creative = true, creative_published = false, updated_at = now(),
           creative_order = COALESCE((SELECT max(creative_order) + 1 FROM portfolio_items WHERE on_creative), 0)
     WHERE id = ${itemId} AND NOT on_creative
     RETURNING id`;
  if (rows.length === 0) throw new PortfolioError('NOT_FOUND');
  refreshTalentPages();
  await logAudit(actor, 'creative_portfolio_created', 'portfolio_item', itemId, { after: { from: 'talent_portfolio' } });
}
