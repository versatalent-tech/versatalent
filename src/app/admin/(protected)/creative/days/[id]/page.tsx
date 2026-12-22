"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, Copy, Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import { DayForm } from "@/components/creative/admin/DayForm";
import { DayRunning } from "@/components/creative/admin/DayRunning";
import { DayMatchesPanel } from "@/components/creative/admin/DayMatchesPanel";
import { WaitlistPanel } from "@/components/creative/admin/WaitlistPanel";
import {
  CreativeShell,
  DAY_STATUS_LABELS,
  DAY_STATUS_STYLES,
  FeatureOff,
  MARGIN_STYLES,
  METHOD_LABELS,
  Pill,
  gbp,
  londonDateTime,
  londonTime,
  pct,
  useCatalogue,
  useCreativeViewer,
} from "@/components/creative/admin/shared";
import type { DayDetail } from "@/lib/db/repositories/creative-days";

type Detail = DayDetail & { candidates: { talentId: string; name: string; busy: boolean; onDay: boolean }[] };

const MARGIN_LABELS: Record<string, string> = {
  on_target: "On target",
  below_target: "Below target",
  below_warning: "Below the warning level",
  no_revenue: "No revenue yet",
};

function CostRow({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <tr className={strong ? "border-t font-semibold" : undefined}>
      <td className="py-1 pr-4">{label}</td>
      <td className="py-1 text-right tabular-nums">{gbp(value)}</td>
    </tr>
  );
}

export default function CreativeDayPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: catalogue, off } = useCatalogue();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [sessionMinutes, setSessionMinutes] = useState("45");
  const [breaks, setBreaks] = useState<{ start: string; minutes: string }[]>([]);
  const [talentId, setTalentId] = useState("");
  // Day setup and money are admins'; managers run the day (the server enforces both)
  const viewer = useCreativeViewer();
  const setup = !!viewer?.setup;
  const money = !!viewer?.money;

  const load = useCallback(async () => {
    try {
      const d = await api<Detail>(`/api/admin/creative/days/${id}`);
      setDetail(d);
      setError(null);
      const longest = Math.max(0, ...d.packages.map((p) => p.sessionMinutes ?? 0));
      if (longest > 0) setSessionMinutes((prev) => (prev === "45" ? String(longest) : prev));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    if (!off) load();
  }, [load, off]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      setMessage({ kind: "ok", text: ok });
      await load();
    } catch (err) {
      setMessage({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const setStatus = (json: Record<string, unknown>, ok: string) => run(() => api(`/api/admin/creative/days/${id}`, { method: "PATCH", json }), ok);

  const confirmDay = () => {
    if (!detail) return;
    let reason: string | null = null;
    const atRisk = !!detail.costing && (detail.costing.status === "below_warning" || (detail.costing.status === "no_revenue" && detail.costing.totalCostsPence > 0));
    if (atRisk && !detail.day.marginOverrideReason) {
      reason = window.prompt(
        detail.costing.status === "no_revenue" ? "There are no paid bookings yet, so the day runs at a loss. Why go ahead? (recorded)" : "The expected margin is below the warning level. Why go ahead? (recorded)"
      );
      if (!reason) return;
    }
    if (!window.confirm("Confirm this production? Its models’ time becomes confirmed. Check the studio and suppliers are booked first.")) return;
    setStatus({ status: "confirmed", override_reason: reason }, "Production confirmed");
  };

  const sessions = useMemo(() => detail?.slots.filter((s) => s.kind === "session") ?? [], [detail]);
  const scenarioPackages = useMemo(() => [...new Set(detail?.scenarios.map((s) => s.packageName) ?? [])], [detail]);
  const maxBookings = useMemo(() => Math.max(0, ...(detail?.scenarios.map((s) => s.bookings) ?? [0])), [detail]);

  if (off) return <CreativeShell title="Production day"><FeatureOff /></CreativeShell>;
  if (error) return <CreativeShell title="Production day"><p role="alert" className="text-red-700">{error}</p></CreativeShell>;
  if (!detail || !catalogue) return <CreativeShell title="Production day"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></CreativeShell>;

  const { day, costing } = detail;
  const closed = day.status === "cancelled" || day.status === "completed";

  return (
    <CreativeShell
      title={day.title}
      subtitle={
        <span>
          {londonDateTime(day.startsAt)}–{londonTime(day.endsAt)} · {day.locationName ?? "No studio set"} {day.theme && `· ${day.theme}`}
        </span>
      }
      actions={
        <>
          {setup && !closed && <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil className="mr-2 h-4 w-4" />Edit</Button>}
          {setup && <Button
            variant="outline"
            onClick={() => {
              const date = window.prompt("Copy to which date? (YYYY-MM-DD)");
              if (date) run(async () => { const r = await api<{ id: string }>(`/api/admin/creative/days/${id}/duplicate`, { method: "POST", json: { date } }); router.push(`/admin/creative/days/${r.id}`); }, "Copied");
            }}
          >
            <Copy className="mr-2 h-4 w-4" />Duplicate
          </Button>}
        </>
      }
    >
      {message && (
        <p role={message.kind === "error" ? "alert" : "status"} className={`mb-4 rounded p-3 text-sm ${message.kind === "error" ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800"}`}>
          {message.text}
        </p>
      )}

      {/* Status */}
      <section className="mb-6 rounded-lg border bg-white p-4" aria-labelledby="status-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="status-heading" className="text-sm font-semibold uppercase text-gray-500">Status</h2>
            <div className="mt-1 flex items-center gap-2">
              <Pill className={DAY_STATUS_STYLES[day.status]}>{DAY_STATUS_LABELS[day.status]}</Pill>
              <span className="text-sm text-gray-600">{day.published ? "Shown on the website" : "Not on the website"}</span>
            </div>
            <p className="mt-1 text-sm text-gray-700" data-testid="day-bookings">
              {detail.bookingSummary.reserved} paid booking{detail.bookingSummary.reserved === 1 ? "" : "s"}
              {detail.bookingSummary.held ? ` · ${detail.bookingSummary.held} paying now` : ""}
              {detail.bookingSummary.postponed ? ` · ${detail.bookingSummary.postponed} postponed` : ""}
              {detail.bookingSummary.needsResolution ? ` · ${detail.bookingSummary.needsResolution} need you` : ""}
              {detail.bookingSummary.paidPence ? ` · ${gbp(detail.bookingSummary.paidPence, { whole: true })} paid in` : ""}
              {" · "}
              <Link className="underline" href={`/admin/creative/bookings?day=${id}`}>See bookings</Link>
              {detail.bookingSummary.reserved > 0 && (
                <>
                  {" · Briefs: "}
                  <span data-testid="day-briefs">
                    {[
                      detail.briefSummary.approved && `${detail.briefSummary.approved} approved`,
                      detail.briefSummary.toReview && `${detail.briefSummary.toReview} to review`,
                      detail.briefSummary.changes && `${detail.briefSummary.changes} being changed`,
                      detail.briefSummary.missing && `${detail.briefSummary.missing} not sent`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </>
              )}
              {detail.garmentSummary.remote > 0 && (
                <>
                  {" · Garments: "}
                  <span data-testid="day-garments">
                    {[
                      detail.garmentSummary.received && `${detail.garmentSummary.received} with us`,
                      detail.garmentSummary.onTheWay && `${detail.garmentSummary.onTheWay} on the way`,
                      detail.garmentSummary.notSent && `${detail.garmentSummary.notSent} not sent`,
                      detail.garmentSummary.issues && `${detail.garmentSummary.issues} with issues`,
                      detail.garmentSummary.returned && `${detail.garmentSummary.returned} returned`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </>
              )}
              {(day.status === "open" || day.status === "closed") && detail.confirmation.met && (
                <>
                  {" · "}
                  <strong className="text-green-700">Minimum reached</strong>
                </>
              )}
            </p>
          </div>
          {!closed && (
            <div className="flex flex-wrap gap-2">
              {setup && day.status === "draft" && <Button size="sm" disabled={busy} onClick={() => setStatus({ status: "open" }, "Open for reservations")}>Open for reservations</Button>}
              {setup && day.status !== "draft" && !day.published && <Button size="sm" disabled={busy} onClick={() => setStatus({ published: true }, "Published")}>Publish</Button>}
              {setup && day.published && <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus({ published: false }, "Unpublished")}>Unpublish</Button>}
              {day.status !== "confirmed" && day.status !== "draft" && <Button size="sm" disabled={busy} onClick={confirmDay}>Confirm production</Button>}
              {setup && (day.status === "open" || day.status === "confirmed") && <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus({ status: "closed" }, "Bookings closed")}>Close bookings</Button>}
              {setup && day.status !== "draft" && day.status !== "postponed" && <Button size="sm" variant="outline" disabled={busy} onClick={() => window.confirm(`Postpone this day?${detail.bookingSummary.reserved ? ` Its ${detail.bookingSummary.reserved} paid booking(s) become postponed: offer each customer another session from Bookings.` : ""}${detail.bookingSummary.held ? " Customers part-way through paying lose their hold." : ""}`) && setStatus({ status: "postponed" }, "Postponed")}>Postpone</Button>}
              {(day.status === "confirmed" || day.status === "closed") && new Date(day.endsAt) < new Date() && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus({ status: "completed" }, "Completed")}>Mark completed</Button>
              )}
              {setup && <Button size="sm" variant="outline" className="text-red-700" disabled={busy} onClick={() => window.confirm(`Cancel this production day? Its models are freed.${detail.bookingSummary.reserved + detail.bookingSummary.postponed + detail.bookingSummary.needsResolution ? ` Every booking is cancelled, and ${gbp(detail.bookingSummary.paidPence)} paid shows as refunds due.` : ""} This can’t be undone.`) && setStatus({ status: "cancelled", published: false }, "Cancelled")}>
                Cancel day
              </Button>}
            </div>
          )}
        </div>
        <div className="mt-3 text-sm">
          {detail.confirmation.met ? (
            <p className="text-green-700">Confirmation rules are met.</p>
          ) : (
            <p className="text-gray-700">Before confirming: {detail.confirmation.missing.join("; ")}.</p>
          )}
          <p className="mt-1 text-xs text-gray-500">
            Packages: {detail.packages.map((p) => p.name).join(", ") || "none chosen"} · Methods: {day.methods.map((m) => METHOD_LABELS[m]).join(", ")}
            {day.minBookings && ` · Minimum ${day.minBookings} paid bookings`}
          </p>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Sessions */}
        <section className="rounded-lg border bg-white p-4" aria-labelledby="sessions-heading">
          <h2 id="sessions-heading" className="mb-3 text-lg font-semibold">Sessions</h2>
          {setup && !closed && (
            <form
              className="mb-4 space-y-3 rounded bg-gray-50 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  () => api(`/api/admin/creative/days/${id}/slots`, { method: "PUT", json: { session_minutes: Number(sessionMinutes), breaks: breaks.map((b) => ({ start: b.start, minutes: Number(b.minutes) })) } }),
                  "Sessions planned"
                );
              }}
            >
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Session length (min)"><Input className="w-28 bg-white" inputMode="numeric" value={sessionMinutes} onChange={(e) => setSessionMinutes(e.target.value)} /></Field>
                <Button type="button" variant="outline" size="sm" onClick={() => setBreaks((b) => [...b, { start: "12:00", minutes: "30" }])}>Add a break</Button>
                <Button type="submit" size="sm" disabled={busy}>{sessions.length ? "Re-plan sessions" : "Plan sessions"}</Button>
              </div>
              {breaks.map((b, i) => (
                <div key={i} className="flex items-end gap-2">
                  <Field label={`Break ${i + 1} at`}><Input type="time" className="bg-white" value={b.start} onChange={(e) => setBreaks((all) => all.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} /></Field>
                  <Field label="Minutes"><Input className="w-20 bg-white" inputMode="numeric" value={b.minutes} onChange={(e) => setBreaks((all) => all.map((x, j) => (j === i ? { ...x, minutes: e.target.value } : x)))} /></Field>
                  <Button type="button" variant="ghost" size="sm" aria-label={`Remove break ${i + 1}`} onClick={() => setBreaks((all) => all.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
                </div>
              ))}
              <p className="text-xs text-gray-500">Setup {day.setupMinutes} min, changeover {day.changeoverMinutes} min and pack-down {day.packDownMinutes} min come from the day’s settings.</p>
            </form>
          )}
          {detail.slots.length === 0 ? (
            <p className="text-sm text-gray-600">No sessions planned yet.</p>
          ) : (
            <ul className="divide-y text-sm" data-testid="slots">
              {detail.slots.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-1.5">
                  <span className={s.kind === "break" ? "text-gray-500" : s.status === "closed" ? "text-gray-400 line-through" : undefined}>
                    {londonTime(s.startsAt)}–{londonTime(s.endsAt)} {s.kind === "break" ? "Break" : "Session"}
                  </span>
                  {setup && s.kind === "session" && !closed && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api(`/api/admin/creative/days/${id}/slots`, { method: "PATCH", json: { slot_id: s.id, status: s.status === "open" ? "closed" : "open" } }), "Saved")}>
                      {s.status === "open" ? "Close" : "Reopen"}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Models */}
        <section className="rounded-lg border bg-white p-4" aria-labelledby="models-heading">
          <h2 id="models-heading" className="mb-1 text-lg font-semibold">Models</h2>
          <p className="mb-3 text-xs text-gray-500">Each model is reserved in the central schedule for the whole day. Pay terms are fixed when they’re added.</p>
          {!closed && (
            <form
              className="mb-4 flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (talentId) run(() => api(`/api/admin/creative/days/${id}/roster`, { method: "POST", json: { talent_id: talentId } }), "Model added").then(() => setTalentId(""));
              }}
            >
              <Field label="Add a model">
                <select className={`${selectClass} min-w-56`} value={talentId} onChange={(e) => setTalentId(e.target.value)} aria-describedby="model-hint">
                  <option value="">Choose…</option>
                  {detail.candidates.filter((c) => !c.onDay).map((c) => (
                    <option key={c.talentId} value={c.talentId} disabled={c.busy}>{c.name}{c.busy ? " (not free)" : ""}</option>
                  ))}
                </select>
              </Field>
              <Button type="submit" size="sm" disabled={busy || !talentId}>Add</Button>
              <p id="model-hint" className="w-full text-xs text-gray-500">
                {detail.candidates.length === 0 ? "No talents are set up for Creative yet (Models tab)." : "Models who aren’t free (other work, holds, time off, restrictions or suspension) can’t be added."}
              </p>
            </form>
          )}
          {detail.roster.length === 0 ? (
            <p className="text-sm text-gray-600">No models yet.</p>
          ) : (
            <ul className="divide-y text-sm" data-testid="roster">
              {detail.roster.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <div className="font-medium">{m.name}</div>
                    <div className="text-xs text-gray-500">
                      {money && `${gbp(m.hourlyPence)}/h · ${m.directEngagement ? "direct" : `${pct(m.commissionBp)} commission`} · `}schedule: {m.entryStatus ?? "—"}
                      {m.paidMinutes !== null && ` · ${m.paidMinutes / 60} paid hours`}
                    </div>
                  </div>
                  {!closed && (
                    <div className="flex gap-1">
                      {money && <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          const h = window.prompt("Paid hours for this model (empty: the whole day)", m.paidMinutes !== null ? String(m.paidMinutes / 60) : "");
                          if (h === null) return;
                          const minutes = h.trim() === "" ? null : Math.round(Number(h) * 60);
                          if (minutes !== null && (!Number.isFinite(minutes) || minutes < 0)) return;
                          run(() => api(`/api/admin/creative/days/${id}/roster/${m.id}`, { method: "PATCH", json: { paid_minutes: minutes } }), "Saved");
                        }}
                      >
                        Hours
                      </Button>}
                      <Button size="sm" variant="ghost" className="text-red-700" disabled={busy} onClick={() => window.confirm(`Take ${m.name} off this day? Their time is freed.`) && run(() => api(`/api/admin/creative/days/${id}/roster/${m.id}`, { method: "DELETE" }), "Removed")}>
                        Remove
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Costing (admins only: managers get no costing from the server) */}
      {costing && <section className="mt-6 rounded-lg border bg-white p-4" aria-labelledby="costing-heading">
        <h2 id="costing-heading" className="text-lg font-semibold">Profitability</h2>
        <p className="mb-3 text-xs text-gray-500">
          Contribution before overheads and corporation tax — not profit. Model costs are net pay, so retained commission isn’t counted twice. Paid bookings appear here once online booking is on.
        </p>
        {costing.unknownCosts.length > 0 && (
          <div className="mb-3 flex items-start gap-2 rounded bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span>To confirm: {costing.unknownCosts.join("; ")}.</span>
          </div>
        )}
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold">Fixed costs for the day</h3>
            <table className="w-full text-sm" data-testid="costs">
              <tbody>
                <CostRow label="Studio" value={costing.studioPence} />
                <CostRow label="Equipment" value={costing.equipmentPence} />
                <CostRow label="Photography (base)" value={costing.photographyPence} />
                <CostRow label="Videography (base)" value={costing.videographyPence} />
                <CostRow label={`Models: ${detail.roster.length} (net pay, before usage payments)`} value={costing.netModelPaymentsPence} />
                <CostRow label="Production management" value={costing.productionManagementPence} />
                <CostRow label="Shipping" value={costing.shippingPence} />
                <CostRow label="Other" value={costing.otherPence} />
                <CostRow label="Contingency" value={costing.contingencyPence} />
                <CostRow label="Total" value={costing.totalCostsPence} strong />
              </tbody>
            </table>
            <p className="mt-2 text-xs text-gray-500">Agency commission retained from models: {gbp(costing.modelCommissionPence)} (shown for information).</p>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Margin at different booking levels</h3>
            {scenarioPackages.length === 0 ? (
              <p className="text-sm text-gray-600">Choose fixed-price packages for the day to see forecasts.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="scenarios">
                  <thead className="text-left text-xs text-gray-500">
                    <tr>
                      <th className="py-1 pr-2">Bookings</th>
                      {scenarioPackages.map((p) => <th key={p} className="py-1 pr-2">{p}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: maxBookings }, (_, i) => i + 1).map((n) => (
                      <tr key={n} className="border-t">
                        <td className="py-1 pr-2">{n}</td>
                        {scenarioPackages.map((p) => {
                          const s = detail.scenarios.find((x) => x.packageName === p && x.bookings === n);
                          return (
                            <td key={p} className={`py-1 pr-2 tabular-nums ${s ? MARGIN_STYLES[s.status] : ""}`} title={s ? `${MARGIN_LABELS[s.status]}: contribution ${gbp(s.contributionPence)}` : undefined}>
                              {s ? pct(s.marginBp) : "—"}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="mt-2 text-xs text-gray-600">
                  {detail.breakEven.map((b) => (
                    <li key={b.packageName}>
                      {b.packageName}: {b.bookings ? `${b.bookings} bookings reach the ${pct(catalogue.defaults.targetMarginBp)} target` : `doesn’t reach the ${pct(catalogue.defaults.targetMarginBp)} target with the sessions available`}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </section>}

      <WaitlistPanel dayId={day.id} version={detail} />

      <DayMatchesPanel dayId={day.id} version={detail} />

      <DayRunning dayId={day.id} dayStartsAt={day.startsAt} dayEndsAt={day.endsAt} refreshKey={detail} />

      <DayForm day={day} open={editOpen} data={catalogue} onOpenChange={setEditOpen} onSaved={() => load()} />
    </CreativeShell>
  );
}
