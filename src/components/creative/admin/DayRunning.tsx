"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import { Pill, gbp, londonDate, londonDateTime, londonTime, pct } from "./shared";
import { CREW_ROLES, EXPENSE_CATEGORIES, type CrewRole, type ExpenseCategory } from "@/lib/creative/running";
import type { Assignment, Expense, ModelPayLine, ReplacementOption, RunningFinance, Substitution } from "@/lib/db/repositories/creative-running";

interface Running {
  assignments: Assignment[];
  expenses: Expense[];
  modelPay: ModelPayLine[];
  /** Null for managers: costs, expenses and model pay are admins' */
  finance: RunningFinance | null;
  substitutions: Substitution[];
  replacementOptions: Record<string, ReplacementOption[]>;
  suppliers: { id: string; name: string; category: string }[];
  team: { id: string; name: string; role: string }[];
}

const STAGE_LABELS = { estimated: "Estimated", committed: "Committed", actual: "Actual" } as const;
const SUB_STATUS: Record<string, string> = {
  pending: "Waiting for a replacement",
  asked: "Customer asked",
  accepted: "Customer accepted",
  declined: "Customer declined: move or refund",
  swapped: "Swapped",
  resolved: "Sorted",
};
const londonClock = (iso: string) => londonTime(iso);

type CrewDraft = {
  who: string; // "s:<id>", "u:<id>" or ""
  name: string;
  role: CrewRole;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  fee: string;
  status: "proposed" | "booked" | "cancelled";
  phone: string;
  sharePhone: boolean;
};

function Substitutions({ dayId, data, run }: { dayId: string; data: Running; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [replyBy, setReplyBy] = useState({ date: londonDate(new Date(Date.now() + 2 * 86_400_000).toISOString()), time: "18:00" });
  const [note, setNote] = useState<Record<string, string>>({});
  if (!data.substitutions.length) return null;
  return (
    <section className="rounded-lg border border-amber-300 bg-amber-50 p-4" aria-labelledby="subs-heading" data-testid="substitutions">
      <h2 id="subs-heading" className="mb-3 text-lg font-semibold">Model substitutions</h2>
      <ul className="space-y-4">
        {data.substitutions.map((s) => {
          const options = data.replacementOptions[s.id] ?? [];
          const asks = s.bookings.some((b) => b.needsConsent && b.status === "pending");
          return (
            <li key={s.id} className="space-y-2 rounded border bg-white p-3 text-sm" data-testid="substitution">
              <div className="flex flex-wrap items-center gap-2">
                <strong>{s.model}</strong>
                <span>{s.reason === "cant_make_it" ? "can’t make it" : "was taken off the day"}</span>
                <Pill className={s.status === "open" ? "bg-amber-100 text-amber-900" : "bg-green-100 text-green-800"}>{s.status === "open" ? "Open" : "Resolved"}</Pill>
                {s.replacement && <span>· replacement: <strong>{s.replacement.name}</strong></span>}
                <span className="text-gray-500">· flagged {londonDateTime(s.createdAt)}</span>
              </div>
              {s.note && <p className="text-gray-700">{s.note}</p>}
              <ul className="space-y-1">
                {s.bookings.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-1">
                    <span>
                      {b.reference} · {b.customer} · {londonClock(b.sessionStartsAt)} · {b.needsConsent ? "chose this model" : "team cast"}
                    </span>
                    <span className="flex items-center gap-2">
                      <Pill className="bg-gray-100 text-gray-800">{SUB_STATUS[b.status]}</Pill>
                      {b.status === "asked" && b.replyBy && <span className="text-xs text-gray-500">reply by {londonDateTime(b.replyBy)}</span>}
                      {s.status === "open" && ["pending", "asked", "declined"].includes(b.status) && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const r = window.prompt(`How was ${b.reference} sorted? (moved, refunded, kept the model…)`);
                            if (r) run(() => api(`/api/admin/creative/days/${dayId}/substitutions/${s.id}/close`, { method: "POST", json: { booking_id: b.bookingId, resolution: r } }), "Recorded");
                          }}
                        >
                          Sorted another way
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              {s.status === "open" && !s.replacement && (
                <div className="flex flex-wrap items-end gap-2 border-t pt-2">
                  <Field label="Replacement">
                    <select className={`${selectClass} min-w-56`} aria-label={`Replacement for ${s.model}`} value={choice[s.id] ?? ""} onChange={(e) => setChoice({ ...choice, [s.id]: e.target.value })}>
                      <option value="">Choose…</option>
                      {options.map((o) => (
                        <option key={o.talentId} value={o.talentId} disabled={!o.free}>
                          {o.name}
                          {o.onDay ? " (on the day)" : ""}
                          {o.free ? "" : " (not free)"}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {asks && (
                    <>
                      <Field label="Customers reply by">
                        <Input type="date" value={replyBy.date} onChange={(e) => setReplyBy({ ...replyBy, date: e.target.value })} />
                      </Field>
                      <Field label="Time (UK)">
                        <Input type="time" value={replyBy.time} onChange={(e) => setReplyBy({ ...replyBy, time: e.target.value })} />
                      </Field>
                    </>
                  )}
                  <Button
                    size="sm"
                    disabled={!choice[s.id]}
                    onClick={() =>
                      run(
                        () =>
                          api(`/api/admin/creative/days/${dayId}/substitutions/${s.id}`, {
                            method: "POST",
                            json: { replacement_talent_id: choice[s.id], ...(asks ? { reply_by_date: replyBy.date, reply_by_time: replyBy.time } : {}) },
                          }),
                        asks ? "Replacement chosen: customers who chose this model are asked on their booking page" : "Replacement chosen and swapped"
                      )
                    }
                  >
                    Choose replacement
                  </Button>
                  <p className="w-full text-xs text-gray-600">
                    Team-cast bookings are swapped at once. Customers who chose {s.model} by name are asked on their booking page; nothing changes for them until they say yes.
                  </p>
                </div>
              )}
              {s.status === "open" && (
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Or close it with a note">
                    <Input value={note[s.id] ?? ""} onChange={(e) => setNote({ ...note, [s.id]: e.target.value })} placeholder="e.g. the model can make it after all" />
                  </Field>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={(note[s.id] ?? "").trim().length < 3}
                    onClick={() => run(() => api(`/api/admin/creative/days/${dayId}/substitutions/${s.id}/close`, { method: "POST", json: { resolution: note[s.id] } }), "Closed")}
                  >
                    Close
                  </Button>
                </div>
              )}
              {s.resolution && s.status === "resolved" && <p className="text-xs text-gray-600">{s.resolution}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Crew, expenses, model pay, finance and substitutions for a production day */
export function DayRunning({ dayId, dayStartsAt, dayEndsAt, refreshKey }: { dayId: string; dayStartsAt: string; dayEndsAt: string; refreshKey: unknown }) {
  const [data, setData] = useState<Running | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const blankCrew = useCallback(
    (): CrewDraft => ({
      who: "",
      name: "",
      role: "photographer",
      startDate: londonDate(dayStartsAt),
      startTime: londonTime(dayStartsAt),
      endDate: londonDate(dayEndsAt),
      endTime: londonTime(dayEndsAt),
      fee: "",
      status: "proposed",
      phone: "",
      sharePhone: false,
    }),
    [dayStartsAt, dayEndsAt]
  );
  const [crew, setCrew] = useState<CrewDraft>(blankCrew);
  const [crewEditing, setCrewEditing] = useState<string | null>(null);
  const [expense, setExpense] = useState({ category: "studio" as ExpenseCategory, description: "", amount: "", stage: "committed" as Expense["stage"] });
  const receiptFor = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const base = `/api/admin/creative/days/${dayId}`;

  const load = useCallback(() => {
    api<Running>(`${base}/running`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [base]);
  useEffect(load, [load, refreshKey]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      load();
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p role="alert" className="mt-6 text-red-700">{error}</p>;
  if (!data) return <Loader2 className="mt-6 h-6 w-6 animate-spin text-gray-400" />;
  const f = data.finance;

  const crewBody = (d: CrewDraft) => ({
    supplier_id: d.who.startsWith("s:") ? d.who.slice(2) : null,
    user_id: d.who.startsWith("u:") ? d.who.slice(2) : null,
    name: d.name,
    role: d.role,
    start_date: d.startDate,
    start_time: d.startTime,
    end_date: d.endDate,
    end_time: d.endTime,
    fee_pence: Math.round(Number(d.fee || "0") * 100),
    status: d.status,
    phone: d.phone || null,
    share_phone: d.sharePhone,
    notes: null,
  });
  const editCrew = (a: Assignment) => {
    setCrewEditing(a.id);
    setCrew({
      who: a.supplierId ? `s:${a.supplierId}` : a.userId ? `u:${a.userId}` : "",
      name: a.name,
      role: a.role,
      startDate: londonDate(a.startsAt),
      startTime: londonTime(a.startsAt),
      endDate: londonDate(a.endsAt),
      endTime: londonTime(a.endsAt),
      fee: (a.feePence / 100).toFixed(2),
      status: a.status,
      phone: a.phone ?? "",
      sharePhone: a.sharePhone,
    });
  };

  return (
    <div className="mt-6 space-y-6" data-testid="day-running">
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`rounded p-3 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {msg.text}
        </p>
      )}
      <Substitutions dayId={dayId} data={data} run={run} />

      {/* Finance */}
      {f && <section className="rounded-lg border bg-white p-4" aria-labelledby="running-finance-heading" data-testid="running-finance">
        <h2 id="running-finance-heading" className="mb-1 text-lg font-semibold">Costs as the day runs</h2>
        <p className="mb-3 text-xs text-gray-500">
          Estimated is the plan above. Committed is what’s booked (crew, committed and actual costs, and model pay). Actual is what’s been paid or confirmed.
        </p>
        <table className="w-full max-w-2xl text-sm">
          <thead>
            <tr className="text-left text-gray-500">
              <th className="py-1 font-medium" />
              <th className="py-1 text-right font-medium">Estimated</th>
              <th className="py-1 text-right font-medium">Committed</th>
              <th className="py-1 text-right font-medium">Actual</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t">
              <td className="py-1">Costs other than models</td>
              <td className="py-1 text-right">{gbp(f.estimated.linesPence)}</td>
              <td className="py-1 text-right">{gbp(f.committed.linesPence)}</td>
              <td className="py-1 text-right">{gbp(f.actual.linesPence)}</td>
            </tr>
            <tr className="border-t">
              <td className="py-1">Model pay</td>
              <td className="py-1 text-right">{gbp(f.estimated.modelPence)}</td>
              <td className="py-1 text-right">{gbp(f.committed.modelPence)}</td>
              <td className="py-1 text-right">{gbp(f.actual.modelPence)}</td>
            </tr>
            <tr className="border-t font-semibold">
              <td className="py-1">Total costs</td>
              <td className="py-1 text-right">{gbp(f.estimated.totalPence)}</td>
              <td className="py-1 text-right" data-testid="committed-total">{gbp(f.committed.totalPence)}</td>
              <td className="py-1 text-right" data-testid="actual-total">{gbp(f.actual.totalPence)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-3 text-sm">
          Net revenue {gbp(f.netRevenuePence)} · expected contribution <strong>{gbp(f.expectedContributionPence)}</strong> ({f.expectedMarginBp === null ? "no revenue" : pct(f.expectedMarginBp)}) · actual so far{" "}
          <strong>{gbp(f.actualContributionPence)}</strong> ({f.actualMarginBp === null ? "no revenue" : pct(f.actualMarginBp)})
        </p>
        {f.estimatedLinesPence > 0 && <p className="text-xs text-gray-500">Estimated lines ({gbp(f.estimatedLinesPence)}) are planning notes and aren’t counted as committed.</p>}
      </section>}

      {/* Crew */}
      <section className="rounded-lg border bg-white p-4" aria-labelledby="crew-heading" data-testid="crew">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="crew-heading" className="text-lg font-semibold">Crew</h2>
          <Button asChild size="sm" variant="outline">
            <a href={`/admin/call-sheets/${dayId}`} target="_blank" rel="noreferrer">Call sheet</a>
          </Button>
        </div>
        {data.assignments.length > 0 && (
          <table className="mb-4 w-full text-sm">
            <tbody>
              {data.assignments.map((a) => (
                <tr key={a.id} className={`border-t ${a.status === "cancelled" ? "text-gray-400 line-through" : ""}`}>
                  <td className="py-1.5 pr-2 font-medium">{a.name}</td>
                  <td className="py-1.5 pr-2">{CREW_ROLES[a.role]}</td>
                  <td className="py-1.5 pr-2">{londonTime(a.startsAt)}–{londonTime(a.endsAt)}</td>
                  <td className="py-1.5 pr-2 text-right">{gbp(a.feePence)}</td>
                  <td className="py-1.5 pr-2"><Pill className={a.status === "booked" ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-700"}>{a.status}</Pill></td>
                  <td className="py-1.5 text-right">
                    <Button size="sm" variant="ghost" onClick={() => editCrew(a)}>Change</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <form
          className="grid gap-2 rounded border p-3 sm:grid-cols-4"
          aria-label={crewEditing ? "Change a crew member" : "Add a crew member"}
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => (crewEditing ? api(`${base}/crew/${crewEditing}`, { method: "PUT", json: crewBody(crew) }) : api(`${base}/crew`, { method: "POST", json: crewBody(crew) })),
              crewEditing ? "Crew member saved" : "Crew member added"
            ).then(() => {
              setCrew(blankCrew());
              setCrewEditing(null);
            });
          }}
        >
          <Field label="From">
            <select
              className={selectClass}
              value={crew.who}
              onChange={(e) => {
                const v = e.target.value;
                const name = v.startsWith("s:") ? data.suppliers.find((s) => `s:${s.id}` === v)?.name : v.startsWith("u:") ? data.team.find((u) => `u:${u.id}` === v)?.name : "";
                setCrew({ ...crew, who: v, name: name || crew.name });
              }}
            >
              <option value="">Someone else</option>
              <optgroup label="Suppliers">
                {data.suppliers.map((s) => <option key={s.id} value={`s:${s.id}`}>{s.name}</option>)}
              </optgroup>
              <optgroup label="Team">
                {data.team.map((u) => <option key={u.id} value={`u:${u.id}`}>{u.name}</option>)}
              </optgroup>
            </select>
          </Field>
          <Field label="Name"><Input required value={crew.name} onChange={(e) => setCrew({ ...crew, name: e.target.value })} /></Field>
          <Field label="Role">
            <select className={selectClass} value={crew.role} onChange={(e) => setCrew({ ...crew, role: e.target.value as CrewRole })}>
              {Object.entries(CREW_ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select className={selectClass} value={crew.status} onChange={(e) => setCrew({ ...crew, status: e.target.value as CrewDraft["status"] })}>
              <option value="proposed">Proposed</option>
              <option value="booked">Booked</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </Field>
          <Field label="Starts"><Input type="time" value={crew.startTime} onChange={(e) => setCrew({ ...crew, startTime: e.target.value })} /></Field>
          <Field label="Ends"><Input type="time" value={crew.endTime} onChange={(e) => setCrew({ ...crew, endTime: e.target.value })} /></Field>
          <Field label="Agreed fee (£)"><Input type="number" min={0} step="0.01" value={crew.fee} onChange={(e) => setCrew({ ...crew, fee: e.target.value })} /></Field>
          <Field label="Phone"><Input value={crew.phone} onChange={(e) => setCrew({ ...crew, phone: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={crew.sharePhone} onChange={(e) => setCrew({ ...crew, sharePhone: e.target.checked })} />
            They agreed to share their phone number on the call sheet
          </label>
          <div className="flex gap-2 sm:col-span-2 sm:justify-end">
            {crewEditing && <Button type="button" variant="ghost" size="sm" onClick={() => (setCrewEditing(null), setCrew(blankCrew()))}>Cancel</Button>}
            <Button type="submit" size="sm" disabled={busy}>{crewEditing ? "Save" : "Add to crew"}</Button>
          </div>
          <p className="text-xs text-gray-500 sm:col-span-4">Booking a crew member makes their fee a committed cost. Team members on the crew can open the call sheet.</p>
        </form>
      </section>

      {/* Expenses */}
      {f && <section className="rounded-lg border bg-white p-4" aria-labelledby="expenses-heading" data-testid="expenses">
        <h2 id="expenses-heading" className="mb-3 text-lg font-semibold">Expenses</h2>
        {data.expenses.length > 0 && (
          <table className="mb-4 w-full text-sm">
            <tbody>
              {data.expenses.map((e) => (
                <tr key={e.id} className="border-t">
                  <td className="py-1.5 pr-2">{EXPENSE_CATEGORIES[e.category]}</td>
                  <td className="py-1.5 pr-2">{e.description}{e.assignmentId ? <span className="ml-1 text-xs text-gray-500">(crew)</span> : null}</td>
                  <td className="py-1.5 pr-2 text-right">{gbp(e.amountPence)}</td>
                  <td className="py-1.5 pr-2">
                    <select
                      className={`${selectClass} h-8`}
                      aria-label={`Stage of ${e.description}`}
                      value={e.stage}
                      onChange={(ev) =>
                        run(
                          () => api(`${base}/expenses/${e.id}`, { method: "PUT", json: { supplier_id: e.supplierId, category: e.category, description: e.description, amount_pence: e.amountPence, stage: ev.target.value } }),
                          "Saved"
                        )
                      }
                    >
                      {Object.entries(STAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    {e.receipt ? (
                      <a className="inline-flex items-center gap-1 underline" href={`${base}/expenses/${e.id}/receipt`}>
                        <FileText className="h-4 w-4" aria-hidden />
                        {e.receipt.filename}
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-blue-700 underline"
                        onClick={() => {
                          receiptFor.current = e.id;
                          fileInput.current?.click();
                        }}
                      >
                        <Upload className="h-3 w-3" aria-hidden />
                        Receipt
                      </button>
                    )}
                  </td>
                  <td className="py-1.5 text-right">
                    <button
                      type="button"
                      aria-label={`Remove ${e.description}`}
                      className="text-red-700"
                      onClick={() => window.confirm(`Remove ${e.description}?`) && run(() => api(`${base}/expenses/${e.id}`, { method: "DELETE" }), "Removed")}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <form
          className="grid gap-2 rounded border p-3 sm:grid-cols-5"
          aria-label="Add an expense"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => api(`${base}/expenses`, { method: "POST", json: { category: expense.category, description: expense.description, amount_pence: Math.round(Number(expense.amount || "0") * 100), stage: expense.stage } }),
              "Expense added"
            ).then(() => setExpense({ ...expense, description: "", amount: "" }));
          }}
        >
          <Field label="Category">
            <select className={selectClass} value={expense.category} onChange={(e) => setExpense({ ...expense, category: e.target.value as ExpenseCategory })}>
              {Object.entries(EXPENSE_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="What"><Input required value={expense.description} onChange={(e) => setExpense({ ...expense, description: e.target.value })} /></Field>
          <Field label="Amount (£)"><Input required type="number" min={0} step="0.01" value={expense.amount} onChange={(e) => setExpense({ ...expense, amount: e.target.value })} /></Field>
          <Field label="Stage">
            <select className={selectClass} value={expense.stage} onChange={(e) => setExpense({ ...expense, stage: e.target.value as Expense["stage"] })}>
              {Object.entries(STAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <div className="flex items-end"><Button type="submit" size="sm" disabled={busy}>Add expense</Button></div>
        </form>
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label="Receipt file"
          data-testid="receipt-input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            const id = receiptFor.current;
            if (!file || !id) return;
            const form = new FormData();
            form.append("file", file);
            run(async () => {
              const res = await fetch(`${base}/expenses/${id}/receipt`, { method: "POST", body: form });
              const json = await res.json().catch(() => null);
              if (!res.ok) throw new Error(json?.error ?? "Upload failed");
            }, "Receipt added").finally(() => {
              if (fileInput.current) fileInput.current.value = "";
            });
          }}
        />
      </section>}

      {/* Model pay */}
      {f && <section className="rounded-lg border bg-white p-4" aria-labelledby="model-pay-heading" data-testid="model-pay">
        <h2 id="model-pay-heading" className="mb-1 text-lg font-semibold">Model pay</h2>
        <p className="mb-3 text-xs text-gray-500">
          Gross = hourly rate × paid hours; commission comes off (none for direct engagement); the usage payment is per paid booking, or the agreed amount when negotiated. Confirming makes it the actual cost.
        </p>
        {data.modelPay.length === 0 ? (
          <p className="text-sm text-gray-600">No models on the day.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-500">
                <th className="py-1 font-medium">Model</th>
                <th className="py-1 text-right font-medium">Gross</th>
                <th className="py-1 text-right font-medium">Commission</th>
                <th className="py-1 text-right font-medium">Usage</th>
                <th className="py-1 text-right font-medium">To pay</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {data.modelPay.map((m) => {
                const shown = m.confirmed ?? m.workedOut;
                return (
                  <tr key={m.rosterId} className="border-t" data-testid="model-pay-row">
                    <td className="py-1.5">
                      {m.name}
                      <span className="block text-xs text-gray-500">
                        {gbp(m.hourlyPence)}/h × {(m.paidMinutes / 60).toFixed(m.paidMinutes % 60 ? 2 : 0)}h · {m.directEngagement ? "direct engagement" : `${pct(m.commissionBp)} commission`} · usage {m.usagePolicy} · {m.customers} paid booking{m.customers === 1 ? "" : "s"}
                      </span>
                    </td>
                    <td className="py-1.5 text-right">{gbp(shown.grossPence)}</td>
                    <td className="py-1.5 text-right">{gbp(shown.commissionPence)}</td>
                    <td className="py-1.5 text-right">{gbp(shown.usagePence)}</td>
                    <td className="py-1.5 text-right font-semibold">{gbp(shown.netPence)}</td>
                    <td className="py-1.5 text-right">
                      {!data.substitutions.some((x) => x.status === "open" && x.rosterId === m.rosterId) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="mr-1 text-amber-800"
                          disabled={busy}
                          onClick={() => {
                            const note = window.prompt(`${m.name} can’t make it. Add a note for the team (optional):`);
                            if (note !== null) run(() => api(`${base}/substitutions`, { method: "POST", json: { roster_id: m.rosterId, note: note.trim() || null } }), "Flagged: choose a replacement above");
                          }}
                        >
                          Can’t make it
                        </Button>
                      )}
                      {m.confirmed ? (
                        <span className="flex items-center justify-end gap-2">
                          {m.paidAt ? (
                            // Paid out in Payouts: changes go through undoing the payment there
                            <a href="/admin/bookings/payouts" className="hover:underline">
                              <Pill className="bg-green-100 text-green-800">Paid {new Date(m.paidAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</Pill>
                            </a>
                          ) : (
                            <>
                              <Pill className="bg-green-100 text-green-800">Confirmed</Pill>
                              {m.changedSinceConfirmed && <span className="text-xs text-amber-800">now {gbp(m.workedOut.netPence)}</span>}
                              <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api(`${base}/model-pay`, { method: "POST", json: { roster_id: m.rosterId, confirm: false } }), "Confirmation undone")}>Undo</Button>
                            </>
                          )}
                        </span>
                      ) : (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api(`${base}/model-pay`, { method: "POST", json: { roster_id: m.rosterId, confirm: true } }), `${m.name}’s pay confirmed`)}>
                          Confirm
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>}
    </div>
  );
}
