"use client";

import type { AdminScheduleEntry, AdminScheduleRule, RosterTalent, TalentScheduleSettings } from "@/lib/db/repositories/schedule";
import { CATEGORY_LABELS, DAY_STATE_LABELS, STATUS_LABELS, type DayState, type ScheduleCategory } from "@/lib/availability/model";
import { londonParts } from "@/lib/time/london";

export type { AdminScheduleEntry, AdminScheduleRule, RosterTalent, TalentScheduleSettings };

export interface AvailabilityData {
  talents: RosterTalent[];
  entries: AdminScheduleEntry[];
  rules: AdminScheduleRule[];
  settings: TalentScheduleSettings[];
  openConflicts: number;
  permissions: { edit: boolean; manage: boolean };
}

/**
 * Roster colours from the brief: green available, red booked, gold
 * provisional, blue holiday/away, grey admin. Every cell also carries a
 * letter and a full text label, so colour is never the only signal.
 */
export const STATE_STYLES: Record<DayState, { cell: string; dot: string; short: string }> = {
  available: { cell: "bg-green-50 text-green-800 border-green-200", dot: "bg-green-500", short: "✓" },
  booked: { cell: "bg-red-100 text-red-900 border-red-300", dot: "bg-red-600", short: "B" },
  provisional: { cell: "bg-amber-100 text-amber-900 border-amber-300 border-dashed", dot: "bg-[#D4AF37]", short: "P" },
  away: { cell: "bg-blue-100 text-blue-900 border-blue-300", dot: "bg-blue-600", short: "H" },
  admin: { cell: "bg-gray-200 text-gray-800 border-gray-400", dot: "bg-gray-500", short: "X" },
};

export function StateLegend() {
  return (
    <ul className="flex flex-wrap gap-3 text-xs" aria-label="Key">
      {(Object.keys(STATE_STYLES) as DayState[]).map((state) => (
        <li key={state} className="flex items-center gap-1.5">
          <span className={`inline-flex h-5 w-5 items-center justify-center rounded border text-[10px] font-bold ${STATE_STYLES[state].cell}`} aria-hidden>
            {STATE_STYLES[state].short}
          </span>
          {DAY_STATE_LABELS[state]}
        </li>
      ))}
    </ul>
  );
}

const WORK_STYLE = "border-red-300 bg-red-50 text-red-900";
const AWAY_STYLE = "border-blue-300 bg-blue-50 text-blue-900";

export function entryStyle(entry: AdminScheduleEntry): string {
  if (entry.status === "provisional" || entry.status === "hold" || entry.status === "pending_approval") {
    return "border-amber-300 bg-amber-50 text-amber-900 border-dashed";
  }
  if (entry.status === "released" || entry.status === "cancelled" || entry.status === "rejected") {
    return "border-gray-200 bg-white text-gray-400 line-through";
  }
  if (entry.category === "admin_block") return "border-gray-400 bg-gray-100 text-gray-800";
  return ["holiday", "personal", "unavailable"].includes(entry.category) ? AWAY_STYLE : WORK_STYLE;
}

export function categoryLabel(category: ScheduleCategory): string {
  return CATEGORY_LABELS[category] ?? category;
}

export function statusLabel(status: AdminScheduleEntry["status"]): string {
  return STATUS_LABELS[status] ?? status;
}

export const SOURCE_LABELS: Record<string, string> = {
  booking: "Bookings calendar",
  event: "Event",
  unavailability: "Unavailable days",
  manual: "Added here",
  portal_request: "Talent portal",
  creative_production: "Creative production",
  creative_session: "Creative booking",
  creative_hold: "Creative checkout",
  external_calendar: "Talent’s own calendar",
};

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Tue 2 Jun" for a London date string */
export function dayLabel(date: string, withYear = false): string {
  const [y, m, d] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
  return `${DAY_NAMES[weekday]} ${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ""}`;
}

/** London time of an instant, "14:30" */
export function timeLabel(isoString: string): string {
  return londonParts(new Date(isoString)).time;
}

/** "Tue 2 Jun 09:00 – 17:00", "Tue 2 Jun – Thu 4 Jun (all day)", across days with dates */
export function whenLabel(entry: Pick<AdminScheduleEntry, "startsAt" | "endsAt" | "allDay">): string {
  const start = londonParts(new Date(entry.startsAt));
  const end = londonParts(new Date(entry.endsAt));
  if (entry.allDay) {
    // All-day entries end at midnight after their last day
    const last = londonParts(new Date(new Date(entry.endsAt).getTime() - 1)).date;
    return last === start.date ? `${dayLabel(start.date, true)} (all day)` : `${dayLabel(start.date)} – ${dayLabel(last, true)} (all day)`;
  }
  if (start.date === end.date) return `${dayLabel(start.date, true)} ${start.time} – ${end.time}`;
  return `${dayLabel(start.date)} ${start.time} – ${dayLabel(end.date, true)} ${end.time}`;
}

/** Preparation and travel, when there are any: "prep 30 min · travel 60/30 min" */
export function buffersLabel(entry: Pick<AdminScheduleEntry, "prepMinutes" | "travelBeforeMinutes" | "travelAfterMinutes">): string | null {
  const parts: string[] = [];
  if (entry.prepMinutes) parts.push(`prep ${entry.prepMinutes} min`);
  if (entry.travelBeforeMinutes || entry.travelAfterMinutes) parts.push(`travel ${entry.travelBeforeMinutes}/${entry.travelAfterMinutes} min`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export const WEEKDAY_OPTIONS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];
