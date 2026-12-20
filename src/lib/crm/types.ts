/**
 * CRM constants and shapes shared by the API and the admin pages.
 * No server imports here: this file is bundled into client components.
 */

export const DEAL_STAGES = [
  { key: 'lead', label: 'Lead', probability: 0.1 },
  { key: 'qualified', label: 'Qualified', probability: 0.25 },
  { key: 'proposal', label: 'Proposal sent', probability: 0.5 },
  { key: 'negotiation', label: 'Negotiation', probability: 0.75 },
  { key: 'won', label: 'Won', probability: 1 },
  { key: 'lost', label: 'Lost', probability: 0 },
] as const;
export type DealStage = (typeof DEAL_STAGES)[number]['key'];
export const DEAL_STAGE_KEYS = DEAL_STAGES.map((s) => s.key) as [DealStage, ...DealStage[]];
export const OPEN_STAGES: DealStage[] = ['lead', 'qualified', 'proposal', 'negotiation'];
export const STAGE_LABELS = Object.fromEntries(DEAL_STAGES.map((s) => [s.key, s.label])) as Record<DealStage, string>;
export const STAGE_PROBABILITY = Object.fromEntries(DEAL_STAGES.map((s) => [s.key, s.probability])) as Record<
  DealStage,
  number
>;

export const DEAL_SOURCES = {
  website_form: 'Website form',
  referral: 'Referral',
  outreach: 'Outreach',
  inbound_email: 'Email',
  instagram: 'Instagram',
  phone: 'Phone',
  event: 'At an event',
  other: 'Other',
} as const;
export type DealSource = keyof typeof DEAL_SOURCES;

export const ORG_TYPES = {
  brand: 'Brand',
  agency: 'Agency',
  venue: 'Venue',
  promoter: 'Promoter',
  production: 'Production company',
  private: 'Private client',
  other: 'Other',
} as const;
export type OrgType = keyof typeof ORG_TYPES;

/** Activity types a person can log by hand */
export const LOGGABLE_ACTIVITY_TYPES = {
  note: 'Note',
  call: 'Call',
  email: 'Email',
  meeting: 'Meeting',
  task: 'Task',
} as const;
export type ActivityType = keyof typeof LOGGABLE_ACTIVITY_TYPES | 'stage_change' | 'system';

export const CRM_CURRENCIES = ['GBP', 'EUR', 'USD'] as const;

export const ENQUIRY_FORMS = {
  contact: 'Contact form',
  brand: 'Brand partnership',
  talent: 'Talent application',
  booking: 'Booking enquiry',
} as const;
export type EnquiryForm = keyof typeof ENQUIRY_FORMS;
export type EnquiryStatus = 'new' | 'converted' | 'archived' | 'spam';

/** Hidden form field that people never see but bots fill in (also Netlify's honeypot) */
export const HONEYPOT_FIELD = 'bot-field';

/** A deal with no activity or stage change for this long is flagged as stale */
export const STALE_DEAL_DAYS = 14;

export interface PersonRef {
  id: string;
  name: string;
}

export interface Organisation {
  id: string;
  name: string;
  type: OrgType;
  website: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  country: string | null;
  notes: string | null;
  tags: string[];
  owner: PersonRef | null;
  open_deals: number;
  contacts_count: number;
  created_at: string;
  updated_at: string;
}

export interface Contact {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  lawful_basis: 'legitimate_interest' | 'consent';
  do_not_contact: boolean;
  /** Sole traders count as individuals: marketing emails need their consent */
  is_sole_trader: boolean;
  linkedin_url: string | null;
  instagram: string | null;
  notes: string | null;
  organisation: PersonRef | null;
  /** Also a VersaTalent Creative customer (migration 068) */
  is_creative_customer: boolean;
  created_at: string;
}

export interface Deal {
  id: string;
  title: string;
  stage: DealStage;
  value_cents: number | null;
  currency: string;
  expected_close: string | null;
  source: DealSource;
  lost_reason: string | null;
  notes: string | null;
  organisation: PersonRef | null;
  contact: (PersonRef & { email: string | null; phone: string | null }) | null;
  owner: PersonRef | null;
  talents: PersonRef[];
  stage_changed_at: string;
  closed_at: string | null;
  last_activity_at: string | null;
  next_task: { subject: string; due_at: string } | null;
  created_at: string;
}

export interface Activity {
  id: string;
  type: ActivityType;
  subject: string;
  body: string | null;
  due_at: string | null;
  completed_at: string | null;
  owner: PersonRef | null;
  created_by: string | null; // user id of whoever logged it
  created_by_name: string | null;
  deal: PersonRef | null; // name = deal title
  organisation: PersonRef | null;
  contact: PersonRef | null;
  created_at: string;
}

export interface Enquiry {
  id: string;
  form: EnquiryForm;
  name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  subject: string | null;
  message: string | null;
  payload: Record<string, string>;
  status: EnquiryStatus;
  deal: PersonRef | null;
  /** Booking enquiries: the talent asked about */
  talent: PersonRef | null;
  /** card_tap: the prospect came from a talent tapping their card on their phone */
  source: 'website' | 'card_tap';
  marketing_consent: boolean;
  handled_by_name: string | null;
  handled_at: string | null;
  created_at: string;
}

/**
 * Someone a task (or meeting action item) can be given to: admins and
 * managers, road managers (they see their tasks on their dashboard) and
 * talents with a portal login (they see them in the portal)
 */
export interface TaskAssignee {
  id: string;
  name: string;
  group: 'team' | 'road_manager' | 'talent';
  /** For talents: which talent the login belongs to */
  talent_id: string | null;
}

export const ASSIGNEE_GROUPS: Record<TaskAssignee['group'], string> = {
  team: 'Admins and managers',
  road_manager: 'Road managers',
  talent: 'Talents (in their portal)',
};

export interface CrmOptions {
  owners: PersonRef[];
  talents: PersonRef[];
  assignees: TaskAssignee[];
}

export function weightedValue(deal: Pick<Deal, 'stage' | 'value_cents'>): number {
  return Math.round((deal.value_cents ?? 0) * STAGE_PROBABILITY[deal.stage]);
}

// ---------------------------------------------------------------------------
// Meetings (phase 3b)
// ---------------------------------------------------------------------------

export type MeetingAiStatus = 'none' | 'pending' | 'ready' | 'failed';

/** About 100k tokens: a long meeting. Longer transcripts are refused rather than cut short. */
export const MAX_TRANSCRIPT_CHARS = 400_000;

/** A drafting job still pending after this long has probably failed silently */
export const MEETING_AI_STALE_MINUTES = 10;

export interface MeetingActionItem {
  id: string;
  title: string;
  owner_name: string | null;
  owner_user_id: string | null;
  due_date: string | null; // YYYY-MM-DD
  task_activity_id: string | null; // set once it's been turned into a CRM task
}

export interface MeetingSummary {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  deal: PersonRef | null; // name = deal title
  organisation: PersonRef | null;
  talents: PersonRef[];
  has_transcript: boolean;
  has_notes: boolean;
  ai_status: MeetingAiStatus;
  open_action_items: number;
  created_by_name: string | null;
}

export interface Meeting extends MeetingSummary {
  attendees: string | null;
  transcript: string | null;
  transcript_consent_at: string | null;
  summary: string | null;
  decisions: string[];
  action_items: MeetingActionItem[];
  notes_reviewed_at: string | null;
  notes_reviewed_by_name: string | null;
  ai_requested_at: string | null;
  ai_generated_at: string | null;
  ai_error: string | null;
  created_by: string | null;
  created_at: string;
}
