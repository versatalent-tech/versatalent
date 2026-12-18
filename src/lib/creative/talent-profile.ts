/**
 * The talent profile (the website's talent page) is the one source of a
 * model's details. Creative keeps only what is Creative's own (categories,
 * rates, packages, notes); where its copy of a shared detail is left blank,
 * the talent profile's value shows instead, so an edit there reaches
 * Creative straight away. A value typed in Creative overrides it for
 * Creative only (e.g. a shorter bio for brands).
 */

/** Talent-profile fields Creative can inherit, as stored on `talents` */
export interface TalentSource {
  bio?: string | null;
  location?: string | null;
  industry_details?: Record<string, unknown> | null;
  portfolio?: unknown;
}

/** Creative's own copy, as stored on `talent_creative_profiles` */
export interface CreativeOwn {
  measurements?: Record<string, string> | null;
  public_bio?: string | null;
  portfolio_urls?: string[] | null;
  base_location?: string | null;
}

export interface InheritedDetails {
  measurements: Record<string, string>;
  bio: string | null;
  portfolio: string[];
  location: string | null;
}

/**
 * Model detail keys on the talent profile, under the labels Creative's
 * measurement fields use, so each field can inherit its own value
 */
const MEASUREMENT_LABELS: [key: string, label: string][] = [
  ['height', 'Height'],
  ['chest', 'Chest/Bust'],
  ['waist', 'Waist'],
  ['hips', 'Hips'],
  ['dress_size', 'Dress size'],
  ['top_size', 'Top size'],
  ['bottom_size', 'Bottom size'],
  ['shoe_size', 'Shoe size'],
  ['hair_colour', 'Hair'],
  ['eye_colour', 'Eyes'],
];

/** The measurement fields of the Creative model form, in order */
export const CREATIVE_MEASUREMENTS = [
  'Height', 'Chest/Bust', 'Waist', 'Hips', 'Dress size', 'Suit size', 'Top size', 'Bottom size', 'Shoe size', 'Hair', 'Eyes',
];

/** Most portfolio photos Creative takes from the talent profile */
export const INHERITED_PORTFOLIO_LIMIT = 12;

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/** What the talent profile offers Creative, before Creative's own values */
export function detailsFromTalent(t: TalentSource): InheritedDetails {
  const details = t.industry_details && typeof t.industry_details === 'object' ? t.industry_details : {};
  const measurements: Record<string, string> = {};
  for (const [key, label] of MEASUREMENT_LABELS) {
    const v = text(details[key]);
    if (v) measurements[label] = v.slice(0, 40);
  }
  const items = Array.isArray(t.portfolio) ? t.portfolio : [];
  const portfolio = items
    .filter((p): p is { url: string; type?: string } => !!p && typeof p === 'object' && typeof (p as any).url === 'string')
    .filter((p) => (p.type ?? 'image') === 'image')
    .map((p) => p.url.trim())
    .filter((u) => u.startsWith('/') || /^https:\/\//.test(u))
    .slice(0, INHERITED_PORTFOLIO_LIMIT);
  return { measurements, bio: text(t.bio), portfolio, location: text(t.location) };
}

/**
 * The details Creative shows: its own value where it has one, otherwise the
 * talent profile's. Measurements merge field by field (a Creative value
 * wins); the portfolio is taken as a whole list, so photos never mix.
 */
export function resolveModelDetails(own: CreativeOwn | null | undefined, t: TalentSource): InheritedDetails {
  const fromTalent = detailsFromTalent(t);
  const ownMeasurements = own?.measurements ?? {};
  return {
    measurements: mergeMeasurements(fromTalent.measurements, ownMeasurements),
    bio: text(own?.public_bio) ?? fromTalent.bio,
    portfolio: own?.portfolio_urls?.length ? own.portfolio_urls : fromTalent.portfolio,
    location: text(own?.base_location) ?? fromTalent.location,
  };
}

/** Profile values under Creative's, in the form's field order, blanks dropped */
function mergeMeasurements(fromTalent: Record<string, string>, own: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = { ...fromTalent };
  for (const [k, v] of Object.entries(own)) if (text(v)) merged[k] = v.trim();
  const order = (k: string) => {
    const i = CREATIVE_MEASUREMENTS.indexOf(k);
    return i === -1 ? CREATIVE_MEASUREMENTS.length : i;
  };
  return Object.fromEntries(Object.entries(merged).sort(([a], [b]) => order(a) - order(b)));
}
