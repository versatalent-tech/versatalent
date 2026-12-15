/**
 * Platform settings and feature flags for central availability and
 * VersaTalent Creative: what exists, defaults, limits and validation.
 *
 * Values live in platform_settings / feature_flags (migration 048). A
 * missing or unreadable row falls back to the default here, so the site
 * keeps working. `confirmed: false` marks a default VersaTalent hasn't
 * agreed yet (the admin shows it as "to confirm") — never a business fact.
 *
 * Changes apply to new bookings only; bookings keep the values they were
 * made with (spec: changes apply prospectively).
 *
 * Pure module: no imports, so the unit tests can run it directly.
 */

export type SettingKind = 'minutes' | 'pence' | 'basis_points' | 'boolean' | 'choice';
export type SettingValue = number | boolean | string;

export interface SettingDefinition {
  key: string;
  label: string;
  description: string;
  kind: SettingKind;
  default: SettingValue;
  /** Whether the default is an agreed figure (true) or a placeholder to confirm (false) */
  confirmed: boolean;
  min?: number;
  max?: number;
  choices?: readonly string[];
}

export const SETTINGS = [
  // Central talent availability
  {
    key: 'availability.hold_minutes',
    label: 'Checkout hold',
    description: 'How long a model and time slot are held while a customer pays.',
    kind: 'minutes',
    default: 15,
    confirmed: true,
    min: 5,
    max: 120,
  },
  {
    key: 'availability.default_event_minutes',
    label: 'Event length when no end time is set',
    description: 'Used for events without an end time. Those events are flagged for review.',
    kind: 'minutes',
    default: 240,
    confirmed: true,
    min: 30,
    max: 1440,
  },
  {
    key: 'availability.default_prep_minutes',
    label: 'Default preparation time',
    description: 'Time before an assignment for hair, makeup and getting ready. Each model can have their own.',
    kind: 'minutes',
    default: 30,
    confirmed: false,
    min: 0,
    max: 480,
  },
  {
    key: 'availability.default_travel_before_minutes',
    label: 'Default travel time before',
    description: 'Travel time blocked before an assignment. Each model can have their own.',
    kind: 'minutes',
    default: 0,
    confirmed: false,
    min: 0,
    max: 720,
  },
  {
    key: 'availability.default_travel_after_minutes',
    label: 'Default travel time after',
    description: 'Travel time blocked after an assignment. Each model can have their own.',
    kind: 'minutes',
    default: 0,
    confirmed: false,
    min: 0,
    max: 720,
  },
  {
    key: 'availability.holiday_approval',
    label: 'Holiday requests from models',
    description: 'Whether holidays and unavailable periods models submit need an admin to approve them.',
    kind: 'choice',
    default: 'when_conflicting',
    confirmed: true,
    choices: ['always', 'when_conflicting', 'never'],
  },

  // VersaTalent Creative
  {
    key: 'creative.deposit_bp',
    label: 'Reservation payment',
    description: 'Share of the booking total taken when reserving. Packages, dates and quotations can override it.',
    kind: 'basis_points',
    default: 5000,
    confirmed: true,
    min: 0,
    max: 10000,
  },
  {
    key: 'creative.target_margin_bp',
    label: 'Target contribution margin',
    description: 'Production days below this are highlighted.',
    kind: 'basis_points',
    default: 2500,
    confirmed: true,
    min: 0,
    max: 10000,
  },
  {
    key: 'creative.warning_margin_bp',
    label: 'Warning contribution margin',
    description: 'Production days below this need a recorded reason to go ahead.',
    kind: 'basis_points',
    default: 2000,
    confirmed: true,
    min: 0,
    max: 10000,
  },
  {
    key: 'creative.vat_registered',
    label: 'VAT registered',
    description: 'Whether VersaTalent Management Ltd charges VAT on Creative services. Not registered as of Dec 2026; switch on only once registered.',
    kind: 'boolean',
    default: false,
    confirmed: true,
  },
  {
    key: 'creative.vat_rate_bp',
    label: 'VAT rate',
    description: 'Standard UK rate. Only used when VAT registered.',
    kind: 'basis_points',
    default: 2000,
    confirmed: true,
    min: 0,
    max: 10000,
  },
  {
    key: 'creative.model_hourly_rate_pence',
    label: 'Default model hourly rate (gross)',
    description: 'Each model can have their own rate. Existing bookings keep the rate they were made with.',
    kind: 'pence',
    default: 3500,
    confirmed: true,
    min: 0,
    max: 1_000_000,
  },
  {
    key: 'creative.agency_commission_bp',
    label: 'Default agency commission',
    description: 'Each model can have their own commission.',
    kind: 'basis_points',
    default: 3500,
    confirmed: true,
    min: 0,
    max: 10000,
  },
  {
    key: 'creative.model_usage_payment_pence',
    label: 'Usage payment per participating brand',
    description: 'Paid to the model for each brand that uses their content. Proposed policy.',
    kind: 'pence',
    default: 2500,
    confirmed: false,
    min: 0,
    max: 1_000_000,
  },
  {
    key: 'creative.payment_fee_bp',
    label: 'Card processing fee',
    description: 'Share of each online payment the card processor keeps. Used in production-day costing. Check against SumUp’s actual rate.',
    kind: 'basis_points',
    default: 250,
    confirmed: false,
    min: 0,
    max: 1000,
  },
  {
    key: 'creative.contingency_bp',
    label: 'Costing contingency',
    description: 'Added on top of a production day’s estimated costs, to allow for the unexpected.',
    kind: 'basis_points',
    default: 0,
    confirmed: false,
    min: 0,
    max: 5000,
  },
] as const satisfies readonly SettingDefinition[];

export type SettingKey = (typeof SETTINGS)[number]['key'];

export interface FlagDefinition {
  key: string;
  label: string;
  description: string;
}

/** Every flag starts off. Later phases ship switched off until they're ready. */
export const FEATURE_FLAGS = [
  { key: 'availability_central', label: 'Central talent availability', description: 'Admin Talent Availability section and availability checks.' },
  { key: 'availability_portal', label: 'Availability in the talent portal', description: 'Models can submit holidays and unavailable periods.' },
  { key: 'availability_external_calendars', label: 'Talents’ own calendars', description: 'Talents link their own calendar (a private iCal link); busy times block bookings. Needs Talent Availability.' },
  { key: 'creative_admin', label: 'Creative administration', description: 'Creative sections in the admin.' },
  { key: 'creative_public', label: 'Creative public pages', description: 'The /creative pages and the Creative menu item.' },
  { key: 'creative_booking', label: 'Creative online booking', description: 'Customers can reserve and pay online.' },
  { key: 'creative_partnerships', label: 'Brand partnerships', description: 'Recurring partnerships and prepaid credits.' },
] as const satisfies readonly FlagDefinition[];

export type FlagKey = (typeof FEATURE_FLAGS)[number]['key'];

export class SettingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettingError';
  }
}

const SETTINGS_BY_KEY = new Map<string, SettingDefinition>(SETTINGS.map((s) => [s.key, s]));
const FLAG_KEYS = new Set<string>(FEATURE_FLAGS.map((f) => f.key));

export function getSettingDefinition(key: string): SettingDefinition | undefined {
  return SETTINGS_BY_KEY.get(key);
}

export function isFlagKey(key: string): key is FlagKey {
  return FLAG_KEYS.has(key);
}

/** Check a value for a setting; returns it, or throws SettingError with a message for the admin */
export function validateSettingValue(key: string, value: unknown): SettingValue {
  const def = SETTINGS_BY_KEY.get(key);
  if (!def) throw new SettingError(`Unknown setting: ${key}`);
  switch (def.kind) {
    case 'boolean':
      if (typeof value !== 'boolean') throw new SettingError(`${def.label} must be on or off`);
      return value;
    case 'choice':
      if (typeof value !== 'string' || !def.choices?.includes(value)) {
        throw new SettingError(`${def.label} must be one of: ${def.choices?.join(', ')}`);
      }
      return value;
    default: {
      if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new SettingError(`${def.label} must be a whole number`);
      if (def.min !== undefined && value < def.min) throw new SettingError(`${def.label} must be at least ${def.min}`);
      if (def.max !== undefined && value > def.max) throw new SettingError(`${def.label} must be at most ${def.max}`);
      return value;
    }
  }
}

export interface ResolvedSetting {
  key: SettingKey;
  value: SettingValue;
  confirmed: boolean;
  /** No valid saved value: the catalogue default is in use */
  usingDefault: boolean;
}

export interface StoredSetting {
  key: string;
  value: unknown;
  confirmed: boolean;
}

/** Every setting, from the saved rows where valid and the defaults otherwise. Unknown rows are ignored. */
export function resolveSettings(rows: StoredSetting[]): Record<SettingKey, ResolvedSetting> {
  const saved = new Map(rows.map((r) => [r.key, r]));
  const result = {} as Record<SettingKey, ResolvedSetting>;
  for (const def of SETTINGS) {
    const row = saved.get(def.key);
    let resolved: ResolvedSetting = { key: def.key, value: def.default, confirmed: def.confirmed, usingDefault: true };
    if (row) {
      try {
        resolved = { key: def.key, value: validateSettingValue(def.key, row.value), confirmed: row.confirmed, usingDefault: false };
      } catch {
        // A bad saved value (e.g. edited by hand) never breaks the site: the default applies
      }
    }
    result[def.key] = resolved;
  }
  return result;
}

/** Every flag; anything not saved as enabled is off */
export function resolveFlags(rows: { key: string; enabled: boolean }[]): Record<FlagKey, boolean> {
  const result = {} as Record<FlagKey, boolean>;
  for (const flag of FEATURE_FLAGS) {
    result[flag.key] = rows.some((r) => r.key === flag.key && r.enabled === true);
  }
  return result;
}
