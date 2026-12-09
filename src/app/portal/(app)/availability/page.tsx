"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { LegacyDaysOff } from "@/components/portal/LegacyDaysOff";
import { PortalSchedule } from "@/components/portal/PortalSchedule";
import { errorMessage } from "@/components/crm/shared";
import type { PortalRule, PortalScheduleEntry, RequestPolicy } from "@/lib/db/repositories/schedule-portal";

type ScheduleData = { entries: PortalScheduleEntry[]; rules: PortalRule[]; policy: RequestPolicy };

/**
 * The talent's availability. With the central schedule switched on for the
 * portal (availability_portal), their whole schedule; otherwise the
 * original "Days off" page, unchanged.
 */
export default function PortalAvailabilityPage() {
  const [state, setState] = useState<{ kind: "loading" } | { kind: "legacy" } | { kind: "schedule"; data: ScheduleData } | { kind: "error"; message: string }>({
    kind: "loading",
  });

  const fetchSchedule = useCallback(async (): Promise<ScheduleData | null> => {
    const response = await fetch("/api/portal/schedule", { cache: "no-store" });
    const body = await response.json().catch(() => ({}));
    if (response.status === 404 && body.code === "FEATURE_OFF") return null;
    if (!response.ok || body.success === false) throw new Error(body.error || "Failed to load your schedule");
    return body.data;
  }, []);

  useEffect(() => {
    fetchSchedule()
      .then((data) => setState(data ? { kind: "schedule", data } : { kind: "legacy" }))
      .catch((err) => setState({ kind: "error", message: errorMessage(err) }));
  }, [fetchSchedule]);

  const reload = useCallback(async () => {
    const data = await fetchSchedule();
    if (!data) throw new Error("Your schedule was switched off. Reload the page.");
    return data;
  }, [fetchSchedule]);

  if (state.kind === "loading") return <Loader2 className="mx-auto h-6 w-6 animate-spin text-gold" aria-label="Loading" />;
  if (state.kind === "legacy") return <LegacyDaysOff />;
  if (state.kind === "error") return <p className="text-sm text-red-700" role="alert">{state.message}</p>;
  return <PortalSchedule initial={state.data} onReload={reload} />;
}
