"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, Mail, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import { CheckboxRow, CreativeShell, Pill, gbp, percentText, poundsText, toBp, toInt, toPence, useCatalogue, useCreativeViewer } from "@/components/creative/admin/shared";
import { FREQUENCY_LABELS, FREQUENCIES, PARTNERSHIP_STATUS_LABELS, PERIOD_STATE_LABELS, type Frequency, type PeriodState } from "@/lib/creative/partnerships";
import type { Partnership, Period, Plan } from "@/lib/db/repositories/creative-partnerships";

const STATUS_STYLES: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  offered: "bg-blue-100 text-blue-800",
  active: "bg-green-100 text-green-800",
  ended: "bg-gray-200 text-gray-700",
  cancelled: "bg-gray-200 text-gray-700",
};
const STATE_STYLES: Record<PeriodState, string> = {
  paid: "bg-green-100 text-green-800",
  waived: "bg-gray-100 text-gray-700",
  scheduled: "bg-gray-100 text-gray-700",
  due_soon: "bg-amber-100 text-amber-800",
  requested: "bg-blue-100 text-blue-800",
  overdue: "bg-red-100 text-red-800",
};
const ukDate = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

export default function PartnershipsPageWrapper() {
  return (
    <Suspense>
      <PartnershipsPage />
    </Suspense>
  );
}

function PartnershipsPage() {
  const viewer = useCreativeViewer();
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("id");
  const [data, setData] = useState<{ plans: Plan[]; partnerships: Partnership[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Plan | "new" | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api("/api/admin/creative/partnerships"));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const toChase = useMemo(
    () =>
      (data?.partnerships ?? [])
        .filter((p) => p.status === "active")
        .flatMap((p) => p.periods.filter((x) => ["due_soon", "overdue", "requested"].includes(x.state)).map((x) => ({ p, x })))
        .sort((a, b) => a.x.dueOn.localeCompare(b.x.dueOn)),
    [data]
  );

  if (viewer && !viewer.money) {
    return (
      <CreativeShell title="Partnerships">
        <p className="rounded-lg border bg-white p-6 text-sm text-gray-700">Brand partnerships are managed by admins.</p>
      </CreativeShell>
    );
  }

  return (
    <CreativeShell
      title="Partnerships"
      subtitle="Recurring production for brands: plans, agreements, payments and credits. Nothing is charged automatically: you request each payment."
      actions={
        <>
          <Button variant="outline" className="bg-white" onClick={() => setEditing("new")}>
            <Plus className="mr-1 h-4 w-4" /> New plan
          </Button>
          <Button onClick={() => setCreating(true)} disabled={!data?.plans.some((p) => p.status === "active")}>
            <Plus className="mr-1 h-4 w-4" /> New partnership
          </Button>
        </>
      }
    >
      {error && <p className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!data ? (
        <Loader2 className="h-5 w-5 animate-spin text-gray-500" aria-label="Loading" />
      ) : (
        <div className="space-y-8">
          {editing && <PlanForm plan={editing === "new" ? null : editing} onDone={() => (setEditing(null), load())} />}
          {creating && <NewAgreement plans={data.plans.filter((p) => p.status === "active")} onDone={(id) => (setCreating(false), load(), id && router.push(`?id=${id}`))} />}

          {selected && data.partnerships.some((p) => p.id === selected) && (
            <AgreementDetail id={selected} onChanged={load} onClose={() => router.push("/admin/creative/partnerships")} />
          )}

          <section aria-labelledby="chase">
            <h2 id="chase" className="mb-2 text-lg font-semibold">Payments to request or chase</h2>
            {toChase.length === 0 ? (
              <p className="text-sm text-gray-600">Nothing due in the next week.</p>
            ) : (
              <ul className="divide-y rounded-lg border bg-white" data-testid="payments-to-chase">
                {toChase.map(({ p, x }) => (
                  <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                    <span>
                      <strong>{p.customer.brand || p.customer.name}</strong> · {p.plan.name} · payment {x.number}, {gbp(x.amountPence)} · due {ukDate(x.dueOn)}
                    </span>
                    <span className="flex items-center gap-2">
                      <Pill className={STATE_STYLES[x.state]}>{PERIOD_STATE_LABELS[x.state]}</Pill>
                      <Button size="sm" variant="outline" onClick={() => router.push(`?id=${p.id}`)}>
                        Open
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="agreements">
            <h2 id="agreements" className="mb-2 text-lg font-semibold">Agreements</h2>
            {data.partnerships.length === 0 ? (
              <p className="text-sm text-gray-600">No partnerships yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border bg-white">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                    <tr>
                      <th className="p-3">Customer</th>
                      <th className="p-3">Plan</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Credits left</th>
                      <th className="p-3">Next payment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.partnerships.map((p) => (
                      <tr key={p.id} className={p.id === selected ? "bg-amber-50" : undefined}>
                        <td className="p-3">
                          <button className="text-left font-medium underline" onClick={() => router.push(`?id=${p.id}`)}>
                            {p.customer.brand || p.customer.name}
                          </button>
                          <div className="text-xs text-gray-500">{p.reference}</div>
                        </td>
                        <td className="p-3">{p.plan.name}</td>
                        <td className="p-3">
                          <Pill className={STATUS_STYLES[p.status]}>{PARTNERSHIP_STATUS_LABELS[p.status] ?? p.status}</Pill>
                        </td>
                        <td className="p-3">{p.credits.available}</td>
                        <td className="p-3">{p.next ? `${gbp(p.next.amountPence)}, ${ukDate(p.next.dueOn)}` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="plans">
            <h2 id="plans" className="mb-2 text-lg font-semibold">Plans</h2>
            {data.plans.length === 0 ? (
              <p className="text-sm text-gray-600">No plans yet. Create one to offer partnerships.</p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {data.plans.map((p) => (
                  <li key={p.id} className="rounded-lg border bg-white p-4 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{p.name}</p>
                        <p className="text-gray-600">
                          {gbp(p.pricePence)} {p.frequency === "bundle" ? "once" : `per ${FREQUENCY_LABELS[p.frequency].toLowerCase()} period`} · {p.creditsPerPeriod} credit
                          {p.creditsPerPeriod === 1 ? "" : "s"} · {p.frequency === "bundle" ? "prepaid bundle" : `${p.commitmentPeriods} periods`}
                        </p>
                        <p className="text-xs text-gray-500">
                          Credits last {p.creditExpiryMonths} months · book {p.earlyBookingDays} days early
                          {p.repeatDiscountBp ? ` · ${p.repeatDiscountBp / 100}% off card bookings` : ""} · version {p.version} · {p.agreements} agreement{p.agreements === 1 ? "" : "s"}
                        </p>
                      </div>
                      <Pill className={p.status === "active" ? STATUS_STYLES.active : STATUS_STYLES.draft}>{p.status}</Pill>
                    </div>
                    <Button size="sm" variant="outline" className="mt-3" onClick={() => setEditing(p)}>
                      Edit
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </CreativeShell>
  );
}

// ---------------------------------------------------------------------------

function PlanForm({ plan, onDone }: { plan: Plan | null; onDone: () => void }) {
  const { data: catalogue } = useCatalogue();
  const [f, setF] = useState({
    name: plan?.name ?? "",
    description: plan?.description ?? "",
    status: plan?.status ?? "draft",
    frequency: (plan?.frequency ?? "quarterly") as Frequency,
    price: plan ? poundsText(plan.pricePence) : "695",
    credits: String(plan?.creditsPerPeriod ?? 1),
    packageIds: plan?.packageIds ?? ([] as string[]),
    deliverables: plan?.deliverables ?? "",
    commitment: String(plan?.commitmentPeriods ?? 4),
    renewal: plan?.renewalTerms ?? "",
    cancellation: plan?.cancellationTerms ?? "",
    notice: String(plan?.cancellationNoticeDays ?? 14),
    expiry: String(plan?.creditExpiryMonths ?? 6),
    early: String(plan?.earlyBookingDays ?? 7),
    discount: plan ? percentText(plan.repeatDiscountBp) : "0",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<typeof f>) => setF((s) => ({ ...s, ...patch }));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const body = {
        name: f.name,
        description: f.description,
        status: f.status,
        frequency: f.frequency,
        price_pence: toPence(f.price, "Price"),
        credits_per_period: toInt(f.credits, "Credits", { min: 1, max: 50 }),
        package_ids: f.packageIds,
        deliverables: f.deliverables,
        commitment_periods: f.frequency === "bundle" ? 1 : toInt(f.commitment, "Commitment", { min: 1, max: 24 }),
        renewal_terms: f.renewal,
        cancellation_terms: f.cancellation,
        cancellation_notice_days: toInt(f.notice, "Notice", { max: 90 }) ?? 0,
        credit_expiry_months: toInt(f.expiry, "Credit expiry", { min: 1, max: 36 }),
        early_booking_days: toInt(f.early, "Early booking", { max: 60 }) ?? 0,
        repeat_discount_bp: toBp(f.discount, "Discount") ?? 0,
      };
      await api(plan ? `/api/admin/creative/partnerships/plans/${plan.id}` : "/api/admin/creative/partnerships/plans", { method: plan ? "PUT" : "POST", json: body });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border bg-white p-5" aria-label={plan ? "Edit plan" : "New plan"}>
      <h2 className="mb-1 text-lg font-semibold">{plan ? `Edit ${plan.name}` : "New plan"}</h2>
      {plan && plan.agreements > 0 && <p className="mb-3 text-sm text-gray-600">Agreements already offered keep the terms they were offered. Changes apply to new offers.</p>}
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Name">
          <Input value={f.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Status">
          <select className={selectClass} value={f.status} onChange={(e) => set({ status: e.target.value as Plan["status"] })}>
            <option value="draft">Draft</option>
            <option value="active">Active (can be offered)</option>
            <option value="archived">Archived</option>
          </select>
        </Field>
        <Field label="Frequency">
          <select className={selectClass} value={f.frequency} onChange={(e) => set({ frequency: e.target.value as Frequency })}>
            {FREQUENCIES.map((x) => (
              <option key={x} value={x}>
                {FREQUENCY_LABELS[x]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Price per period (£)">
          <Input inputMode="decimal" value={f.price} onChange={(e) => set({ price: e.target.value })} />
        </Field>
        <Field label="Credits per period">
          <Input inputMode="numeric" value={f.credits} onChange={(e) => set({ credits: e.target.value })} />
        </Field>
        {f.frequency !== "bundle" && (
          <Field label="Commitment (periods)">
            <Input inputMode="numeric" value={f.commitment} onChange={(e) => set({ commitment: e.target.value })} />
          </Field>
        )}
        <Field label="Credits expire after (months)">
          <Input inputMode="numeric" value={f.expiry} onChange={(e) => set({ expiry: e.target.value })} />
        </Field>
        <Field label="Early booking (days)">
          <Input inputMode="numeric" value={f.early} onChange={(e) => set({ early: e.target.value })} />
        </Field>
        <Field label="Discount on card bookings (%)">
          <Input inputMode="decimal" value={f.discount} onChange={(e) => set({ discount: e.target.value })} />
        </Field>
        <Field label="Cancellation notice for a credit to come back (days)">
          <Input inputMode="numeric" value={f.notice} onChange={(e) => set({ notice: e.target.value })} />
        </Field>
      </div>
      <fieldset className="mt-4">
        <legend className="mb-1 text-sm font-medium">Packages a credit pays for</legend>
        <div className="grid gap-1 md:grid-cols-3">
          {(catalogue?.packages ?? [])
            .filter((p) => p.status !== "archived")
            .map((p) => (
              <CheckboxRow
                key={p.id}
                label={p.current.name}
                checked={f.packageIds.includes(p.id)}
                onChange={(v) => set({ packageIds: v ? [...f.packageIds, p.id] : f.packageIds.filter((x) => x !== p.id) })}
              />
            ))}
        </div>
      </fieldset>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Field label="Description">
          <textarea className="min-h-20 w-full rounded border p-2 text-sm" value={f.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <Field label="What's included">
          <textarea className="min-h-20 w-full rounded border p-2 text-sm" value={f.deliverables} onChange={(e) => set({ deliverables: e.target.value })} />
        </Field>
        <Field label="Cancellation terms">
          <textarea className="min-h-20 w-full rounded border p-2 text-sm" value={f.cancellation} onChange={(e) => set({ cancellation: e.target.value })} />
        </Field>
        <Field label="Renewal terms">
          <textarea className="min-h-20 w-full rounded border p-2 text-sm" value={f.renewal} onChange={(e) => set({ renewal: e.target.value })} />
        </Field>
      </div>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex gap-2">
        <Button onClick={save} disabled={busy}>
          {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Save plan
        </Button>
        <Button variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function NewAgreement({ plans, onDone }: { plans: Plan[]; onDone: (id?: string) => void }) {
  const [q, setQ] = useState("");
  const [customers, setCustomers] = useState<{ id: string; name: string; email: string; brand: string | null }[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [startsOn, setStartsOn] = useState(today());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      api<typeof customers>(`/api/admin/creative/customers?q=${encodeURIComponent(q)}`)
        .then(setCustomers)
        .catch(() => setCustomers([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ id: string }>("/api/admin/creative/partnerships", { method: "POST", json: { customer_id: customerId, plan_id: planId, starts_on: startsOn, internal_notes: notes } });
      onDone(r.id);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border bg-white p-5" aria-label="New partnership">
      <h2 className="mb-3 text-lg font-semibold">New partnership</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Find the customer">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, brand or email" />
        </Field>
        <Field label="Customer">
          <select className={selectClass} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            <option value="">Choose…</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {[c.brand, c.name, c.email].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Plan">
          <select className={selectClass} value={planId} onChange={(e) => setPlanId(e.target.value)}>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Starts on">
          <Input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
        </Field>
        <Field label="Notes for the team (not shown to the customer)">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex gap-2">
        <Button onClick={create} disabled={busy || !customerId || !planId}>
          Create draft
        </Button>
        <Button variant="outline" onClick={() => onDone()} disabled={busy}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

type Detail = Partnership & { reminders: Record<string, string> };

function AgreementDetail({ id, onChanged, onClose }: { id: string; onChanged: () => void; onClose: () => void }) {
  const [p, setP] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [change, setChange] = useState("1");
  const [reason, setReason] = useState("");
  const [endReason, setEndReason] = useState("");

  const load = useCallback(async () => {
    setP(await api<Detail>(`/api/admin/creative/partnerships/${id}`));
  }, [id]);
  useEffect(() => {
    load().catch((err) => setMessage({ ok: false, text: errorMessage(err) }));
  }, [load]);

  async function act(json: Record<string, unknown>, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      await api(`/api/admin/creative/partnerships/${id}`, { method: "POST", json });
      await load();
      onChanged();
      setMessage({ ok: true, text: done });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  if (!p) return <Loader2 className="h-5 w-5 animate-spin text-gray-500" aria-label="Loading" />;
  const live = p.status === "active";

  return (
    <section className="rounded-lg border-2 border-gold/60 bg-white p-5" aria-label={`Partnership ${p.reference}`} data-testid="partnership-detail">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            {p.customer.brand || p.customer.name} · {p.plan.name}
          </h2>
          <p className="text-sm text-gray-600">
            {p.reference} · {p.customer.name}, {p.customer.email} · starts {ukDate(p.startsOn)}
            {p.acceptedAt ? ` · accepted ${ukDate(p.acceptedAt)}` : ""}
          </p>
          {p.internalNotes && <p className="mt-1 text-sm text-gray-500">Notes: {p.internalNotes}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Pill className={STATUS_STYLES[p.status]}>{PARTNERSHIP_STATUS_LABELS[p.status] ?? p.status}</Pill>
          <Button size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>

      {message && <p className={`mt-3 rounded p-2 text-sm ${message.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`} role="status">{message.text}</p>}

      {p.status === "draft" && (
        <div className="mt-4 rounded bg-gray-50 p-3 text-sm">
          <p className="mb-2">Offering fixes the terms and plans the {p.plan.commitmentPeriods} payment{p.plan.commitmentPeriods === 1 ? "" : "s"}. The customer accepts it in their account.</p>
          <Button size="sm" onClick={() => act({ action: "offer" }, "Offered: the customer can accept it in their account")} disabled={busy}>
            Offer to the customer
          </Button>
        </div>
      )}
      {p.status === "offered" && <p className="mt-4 rounded bg-blue-50 p-3 text-sm text-blue-900">Waiting for the customer to accept in their account.</p>}

      {p.periods.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 font-semibold">Payments</h3>
          <ul className="divide-y rounded border">
            {p.periods.map((x: Period) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span>
                  Payment {x.number} · {gbp(x.amountPence)} · {x.endsOn ? `${ukDate(x.startsOn)} – ${ukDate(x.endsOn)}` : `from ${ukDate(x.startsOn)}`} · due {ukDate(x.dueOn)}
                  {x.paidAt ? ` · paid ${ukDate(x.paidAt)}, ${x.creditsGranted} credit${x.creditsGranted === 1 ? "" : "s"}` : ""}
                </span>
                <span className="flex items-center gap-2">
                  <Pill className={STATE_STYLES[x.state]}>{PERIOD_STATE_LABELS[x.state]}</Pill>
                  {live && x.status === "scheduled" && (
                    <Button size="sm" onClick={() => act({ action: "request_payment", period_id: x.id }, "Payment requested: the customer can pay it in their account")} disabled={busy}>
                      Request payment
                    </Button>
                  )}
                  {p.reminders[x.id] && (
                    <a className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs underline" href={p.reminders[x.id]}>
                      <Mail className="h-3 w-3" /> Reminder email
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {live && (
            <Button size="sm" variant="outline" className="mt-2" onClick={() => act({ action: "add_period" }, "Period added")} disabled={busy}>
              Add a period (renewal)
            </Button>
          )}
        </div>
      )}

      {(live || p.status === "ended") && (
        <div className="mt-5">
          <h3 className="mb-2 font-semibold">Credits</h3>
          <p className="text-sm" data-testid="credit-summary">
            {p.credits.available} available · {p.credits.held} held · {p.credits.used} used · {p.credits.expired} expired
            {p.credits.nextExpiry ? ` · next expiry ${ukDate(p.credits.nextExpiry)}` : ""}
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Field label="Add (+) or remove (−)">
              <Input className="w-24" inputMode="numeric" value={change} onChange={(e) => setChange(e.target.value)} />
            </Field>
            <Field label="Reason">
              <Input className="w-72" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Goodwill for the reshoot" />
            </Field>
            <Button size="sm" variant="outline" disabled={busy || reason.trim().length < 3} onClick={() => act({ action: "adjust_credits", change: Number(change), reason }, "Credits adjusted")}>
              Adjust credits
            </Button>
          </div>
          {p.events.length > 0 && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-gray-700">Credit history</summary>
              <ul className="mt-2 space-y-1 text-gray-600">
                {p.events.map((e, i) => (
                  <li key={i}>
                    {new Date(e.at).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {e.kind.replace("_", " ")}
                    {e.bookingReference ? ` · ${e.bookingReference}` : ""}
                    {e.reason ? ` · ${e.reason}` : ""}
                    {e.actor ? ` · ${e.actor}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {p.termsText && (
        <details className="mt-5 text-sm">
          <summary className="cursor-pointer font-semibold">Terms offered</summary>
          <div className="mt-2 whitespace-pre-line text-gray-700">{p.termsText}</div>
        </details>
      )}

      {["draft", "offered", "active"].includes(p.status) && (
        <div className="mt-5 flex flex-wrap items-end gap-2 border-t pt-4">
          <Field label={p.status === "active" ? "End the partnership: reason" : "Withdraw: reason"}>
            <Input className="w-80" value={endReason} onChange={(e) => setEndReason(e.target.value)} />
          </Field>
          <Button size="sm" variant="outline" className="text-red-700" disabled={busy || endReason.trim().length < 3} onClick={() => act({ action: "end", reason: endReason }, p.status === "active" ? "Partnership ended" : "Withdrawn")}>
            {p.status === "active" ? "End partnership" : "Withdraw"}
          </Button>
          {p.status === "active" && <p className="w-full text-xs text-gray-500">Unpaid payments can no longer be paid; credits already paid for last until they expire.</p>}
        </div>
      )}
    </section>
  );
}
