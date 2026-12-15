"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarPlus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/components/crm/shared";
import { DAY_STATUS_LABELS, MARGIN_STYLES, METHOD_LABELS, gbp, pct, useCreativeViewer } from "@/components/creative/admin/shared";
import { ukDate } from "@/lib/creative/matching";
import type { SuggestionView } from "@/lib/db/repositories/creative-matching";

interface Result {
  suggestions: SuggestionView[];
  openRequests: number;
  reference: string | null;
}

const MARGIN_LABELS: Record<string, string> = {
  on_target: "On target",
  below_target: "Below target",
  below_warning: "Below the warning level",
  no_revenue: "No revenue",
};

function SuggestionCard({ s, setup, money, reference, onSelect }: { s: SuggestionView; setup: boolean; money: boolean; reference: string | null; onSelect: (id: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const createDraft = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ id: string; added: number; notAdded: string[] }>("/api/admin/creative/matching/draft-day", {
        method: "POST",
        json: {
          date: s.date,
          start: s.times.start,
          end: s.times.end,
          format: s.times.format,
          methods: s.methods,
          package_id: s.package?.packageId ?? null,
          talent_ids: s.draftTalentIds,
          enquiry_ids: s.requests.map((r) => r.request.id),
        },
      });
      router.push(`/admin/creative/days/${r.id}`);
    } catch (err) {
      setMsg(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <li className="rounded-lg border bg-white p-4" data-testid={`suggestion-${s.date}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{ukDate(s.date)}</h3>
          <p className="text-sm text-gray-600">
            {s.requests.length} request{s.requests.length === 1 ? "" : "s"} fit · {s.times.label} ({s.times.start}–{s.times.end}) · {s.methods.map((m) => METHOD_LABELS[m]).join(" and ")}
            {s.package && ` · ${s.package.name}`}
          </p>
        </div>
        {setup && s.existingDays.length === 0 && (
          <Button size="sm" onClick={createDraft} disabled={busy}>
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <CalendarPlus className="mr-1 h-4 w-4" />}
            Create draft day
          </Button>
        )}
      </div>

      {s.existingDays.length > 0 && (
        <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900">
          Already planned on this date:{" "}
          {s.existingDays.map((d, i) => (
            <span key={d.id}>
              {i > 0 && ", "}
              <Link className="underline" href={`/admin/creative/days/${d.id}#matching`}>{d.title}</Link> ({DAY_STATUS_LABELS[d.status] ?? d.status})
            </span>
          ))}
          . Link the requests from that day instead.
        </p>
      )}

      <ul className="mt-3 space-y-1 text-sm" aria-label={`Requests that fit ${ukDate(s.date)}`}>
        {s.requests.map((r) => (
          <li key={r.request.id}>
            <button type="button" className="font-medium text-gray-900 underline-offset-2 hover:underline" onClick={() => onSelect(r.request.id)}>
              {r.request.name}{r.request.brand ? `, ${r.request.brand}` : ""}
            </button>
            <span className="text-gray-600"> — {r.reasons.join(" · ")}</span>
          </li>
        ))}
      </ul>

      <p className="mt-3 text-sm text-gray-700">
        <span className="font-medium">Free models:</span>{" "}
        {s.freeModels.length === 0 ? "none free at these times" : s.freeModels.map((m) => (m.preferred ? `${m.name} (asked for)` : m.name)).join(", ")}
        {s.draftTalentIds.length > 0 && setup && s.existingDays.length === 0 && (
          <span className="text-gray-500"> · A draft day starts with {s.freeModels.filter((m) => s.draftTalentIds.includes(m.talentId)).map((m) => m.name).join(", ")}</span>
        )}
        {s.busyPreferred.length > 0 && <span className="text-red-700"> · Not free: {s.busyPreferred.join(", ")}</span>}
      </p>

      {money && (
        <p className="mt-2 text-sm" data-testid="suggestion-estimate">
          <span className="font-medium">Estimated contribution:</span>{" "}
          {s.estimate ? (
            <>
              <span className={MARGIN_STYLES[s.estimate.status]}>
                {gbp(s.estimate.contributionPence)} ({pct(s.estimate.marginBp)}, {MARGIN_LABELS[s.estimate.status] ?? s.estimate.status})
              </span>
              <span className="text-gray-500">
                {" "}· {s.requests.length} booking{s.requests.length === 1 ? "" : "s"} at the package price, costs from “{s.estimate.basis}”
                {s.estimate.unknownCosts.length > 0 && ` · ${s.estimate.unknownCosts.join(", ")}`}
              </span>
            </>
          ) : (
            <span className="text-gray-500">No earlier day to take costs from{reference ? "" : " yet"}</span>
          )}
        </p>
      )}
      {msg && <p role="alert" className="mt-2 text-sm text-red-700">{msg}</p>}
    </li>
  );
}

/** Suggested dates from the open availability requests: recommendations only, nothing is booked or sent */
export function MatchingSuggestions({ onSelect }: { onSelect: (id: string) => void }) {
  const viewer = useCreativeViewer();
  const [min, setMin] = useState(1);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setData(null);
    try {
      setData(await api<Result>(`/api/admin/creative/matching?min=${min}`));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [min]);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <section aria-labelledby="suggestions-heading">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 rounded-lg border bg-white p-3">
        <div>
          <h2 id="suggestions-heading" className="font-semibold">Suggested dates</h2>
          <p className="text-sm text-gray-600">
            Worked out now from {data ? data.openRequests : "the"} open availability request{data?.openRequests === 1 ? "" : "s"}. Only a recommendation: nothing is booked or sent.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={min > 1} onChange={(e) => setMin(e.target.checked ? 2 : 1)} />
          Only dates two or more requests share
        </label>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!data && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {data && data.suggestions.length === 0 && <p className="rounded-lg border bg-white p-6 text-gray-600">No dates to suggest from the open requests.</p>}
      {data && data.suggestions.length > 0 && (
        <ul className="space-y-4" aria-label="Suggested dates">
          {data.suggestions.map((s) => (
            <SuggestionCard key={s.date} s={s} setup={!!viewer?.setup} money={!!viewer?.money} reference={data.reference} onSelect={onSelect} />
          ))}
        </ul>
      )}
    </section>
  );
}
