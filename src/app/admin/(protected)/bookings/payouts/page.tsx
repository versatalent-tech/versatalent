"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { ArrowLeft, CheckCircle2, Loader2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SimpleMainLayout } from "@/components/layout/SimpleMainLayout";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Booking } from "@/lib/bookings/types";
import type { CreativePayLine } from "@/lib/db/repositories/creative-payouts";
import { Field, api, errorMessage, formatMoney } from "@/components/crm/shared";
import { TeamPayouts } from "@/components/bookings/TeamPayouts";

type View = "owed" | "paid";
type Tab = "talents" | "team";

/** One line to pay: a booking's fee, or a Creative production day's model pay */
interface PayRow {
  key: string;
  kind: "booking" | "creative";
  id: string;
  talent: { id: string; name: string };
  title: string;
  startsAt: string;
  detail: string;
  cents: number;
  currency: string;
  paidAt: string | null;
  reference: string | null;
}

function bookingRow(b: Booking, view: View): PayRow {
  const m = b.money;
  return {
    key: `b:${b.id}`,
    kind: "booking",
    id: b.id,
    talent: b.talent,
    title: b.title,
    startsAt: b.starts_at,
    detail: [
      b.client?.name,
      view === "owed" && m?.fee_cents != null ? `fee ${formatMoney(m.fee_cents, m.currency)} − ${m.commission_percent ?? 0}%` : null,
    ].filter(Boolean).join(" · "),
    cents: (view === "paid" ? m?.paid_cents : m?.net_cents) ?? 0,
    currency: m?.currency ?? "GBP",
    paidAt: m?.paid_at ?? null,
    reference: m?.paid_reference ?? null,
  };
}

function creativeRow(c: CreativePayLine, view: View): PayRow {
  return {
    key: `c:${c.rosterId}`,
    kind: "creative",
    id: c.rosterId,
    talent: c.talent,
    title: c.dayTitle,
    startsAt: c.startsAt,
    detail: [
      "VersaTalent Creative",
      view === "owed" && c.grossPence != null ? `${formatMoney(c.grossPence)} − ${formatMoney((c.commissionPence ?? 0))} commission${c.usagePence ? ` + ${formatMoney(c.usagePence)} usage` : ""}` : null,
    ].filter(Boolean).join(" · "),
    cents: (view === "paid" ? c.paidPence : c.netPence) ?? 0,
    currency: "GBP",
    paidAt: c.paidAt,
    reference: c.paidReference,
  };
}

/** "£1,200 + €300" */
function totalLabel(items: { cents: number; currency: string }[]): string {
  const totals = new Map<string, number>();
  for (const i of items) totals.set(i.currency, (totals.get(i.currency) ?? 0) + i.cents);
  return totals.size === 0 ? formatMoney(0) : [...totals].map(([c, cents]) => formatMoney(cents, c)).join(" + ");
}

export default function PayoutsPage() {
  const [tab, setTab] = useState<Tab>("talents");
  const [canTeam, setCanTeam] = useState(false);
  // null until the options say whether Creative model pay is shown here (admins)
  const [canCreative, setCanCreative] = useState<boolean | null>(null);
  const [view, setView] = useState<View>("owed");
  const [rows, setRows] = useState<PayRow[] | null>(null);
  const [creativeError, setCreativeError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState(false);
  const [paidOn, setPaidOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (canCreative === null) return;
    setRows(null);
    try {
      const [bookings, creative] = await Promise.all([
        api<Booking[]>(`/api/payouts?view=${view}`),
        // Creative pay can't hide the bookings: a problem there shows as its own note
        canCreative
          ? api<CreativePayLine[]>(`/api/payouts/creative?view=${view}`).then(
              (c) => (setCreativeError(null), c),
              (err) => (setCreativeError(errorMessage(err)), [] as CreativePayLine[])
            )
          : Promise.resolve([] as CreativePayLine[]),
      ]);
      setRows([...bookings.map((b) => bookingRow(b, view)), ...creative.map((c) => creativeRow(c, view))]);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [view, canCreative]);

  useEffect(() => {
    setSelected(new Set());
    load();
  }, [load]);

  // The Team tab is for admins only; ?tab=team opens it (e.g. from the dashboard)
  useEffect(() => {
    api<{ can: { teamPayouts: boolean; creativePayouts?: boolean } }>("/api/bookings/options")
      .then((options) => {
        setCanTeam(options.can.teamPayouts);
        setCanCreative(Boolean(options.can.creativePayouts));
        if (options.can.teamPayouts && new URLSearchParams(window.location.search).get("tab") === "team") setTab("team");
      })
      .catch(() => setCanCreative(false));
  }, []);

  const byTalent = useMemo(() => {
    const groups = new Map<string, { name: string; items: PayRow[] }>();
    const sorted = [...(rows ?? [])].sort((a, b) =>
      view === "paid" ? (b.paidAt ?? "").localeCompare(a.paidAt ?? "") : a.startsAt.localeCompare(b.startsAt)
    );
    for (const r of sorted) {
      const g = groups.get(r.talent.id) ?? { name: r.talent.name, items: [] };
      g.items.push(r);
      groups.set(r.talent.id, g);
    }
    return [...groups.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name));
  }, [rows, view]);

  const chosen = (rows ?? []).filter((r) => selected.has(r.key));

  const toggle = (ids: string[], on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const markPaid = async () => {
    setSaving(true);
    setError(null);
    try {
      const post = async (url: string, json: Record<string, unknown>) => {
        const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) });
        const body = await response.json();
        if (!body.success) throw new Error(body.error);
        return body.message as string;
      };
      const bookingIds = chosen.filter((r) => r.kind === "booking").map((r) => r.id);
      const rosterIds = chosen.filter((r) => r.kind === "creative").map((r) => r.id);
      const messages: string[] = [];
      if (bookingIds.length) messages.push(await post("/api/payouts/paid", { booking_ids: bookingIds, paid_on: paidOn, reference }));
      if (rosterIds.length) messages.push(`Creative: ${await post("/api/payouts/creative/paid", { roster_ids: rosterIds, paid_on: paidOn, reference })}`);
      setNotice(messages.join(". "));
      setDialog(false);
      setReference("");
      setSelected(new Set());
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const undo = async (r: PayRow) => {
    if (!window.confirm(`Remove the payment recorded for “${r.title}” (${r.talent.name})? It will show as owed again.`)) return;
    try {
      await api(r.kind === "creative" ? `/api/payouts/creative/${r.id}` : `/api/payouts/${r.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <SimpleMainLayout>
      <section className="bg-gradient-to-br from-black via-gray-900 to-black py-10 md:py-12">
        <div className="container mx-auto px-4">
          <Link href="/admin/bookings" className="mb-3 inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-gold">
            <ArrowLeft className="h-4 w-4" />
            Back to calendar
          </Link>
          <h1 className="mb-1 text-3xl font-bold text-white md:text-4xl">
            {tab === "team" ? "Team" : "Talent"} <span className="text-gold">Payouts</span>
          </h1>
          <p className="max-w-2xl text-gray-300">
            {tab === "team"
              ? "What managers and road managers are owed for finished jobs (their share of the agency's commission), and what's been paid. They see their own on their dashboard."
              : `What talents are owed for finished jobs (their fee minus commission)${canCreative ? " and confirmed VersaTalent Creative day pay" : ""}, and what's been paid. Talents see the same in their portal.`}
          </p>
        </div>
      </section>

      <div className="min-h-[50vh] bg-gray-50 py-6">
        <div className="container mx-auto max-w-4xl space-y-4 px-4">
          {canTeam && (
            <div className="flex w-fit rounded-md border bg-white p-0.5 text-sm" role="tablist">
              {(["talents", "team"] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`rounded px-4 py-1 font-medium ${tab === t ? "bg-gold text-black" : "text-gray-600"}`}
                >
                  {t === "talents" ? "Talents" : "Team"}
                </button>
              ))}
            </div>
          )}

          {tab === "team" ? (
            <TeamPayouts />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex rounded-md border bg-white p-0.5 text-sm">
                  {(["owed", "paid"] as const).map((v) => (
                    <button key={v} onClick={() => setView(v)} className={`rounded px-3 py-1 ${view === v ? "bg-black text-white" : "text-gray-600"}`}>
                      {v === "owed" ? "To pay" : "Paid (last 4 months)"}
                    </button>
                  ))}
                </div>
                {view === "owed" && (
                  <Button onClick={() => setDialog(true)} disabled={chosen.length === 0} className="bg-gold text-black hover:bg-gold/90">
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                    Mark {chosen.length || ""} as paid{chosen.length ? ` · ${totalLabel(chosen.map((r) => ({ cents: r.cents, currency: r.currency })))}` : ""}
                  </Button>
                )}
              </div>

              {notice && <p className="rounded border border-green-200 bg-green-50 p-3 text-sm text-green-900">{notice}</p>}
              {error && <p className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
              {creativeError && (
                <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Creative model pay couldn’t be loaded: {creativeError}</p>
              )}

              {!rows ? (
                <Loader2 className="mx-auto mt-10 h-8 w-8 animate-spin text-gold" />
              ) : byTalent.length === 0 ? (
                <p className="rounded-lg border bg-white p-10 text-center text-sm text-gray-500">
                  {view === "owed" ? "Nothing to pay: every finished job with a fee has been paid." : "No payments recorded recently."}
                </p>
              ) : (
                byTalent.map(([talentId, group]) => {
                  const ids = group.items.map((r) => r.key);
                  const allOn = ids.every((id) => selected.has(id));
                  return (
                    <section key={talentId} className="overflow-hidden rounded-lg border bg-white">
                      <header className="flex items-center justify-between gap-3 border-b bg-gray-50 px-4 py-2">
                        <label className="flex items-center gap-2 font-semibold">
                          {view === "owed" && (
                            <input type="checkbox" checked={allOn} onChange={(e) => toggle(ids, e.target.checked)} className="h-4 w-4 accent-[#D4AF37]" />
                          )}
                          {group.name}
                        </label>
                        <span className="text-sm font-medium">
                          {totalLabel(group.items.map((r) => ({ cents: r.cents, currency: r.currency })))}
                        </span>
                      </header>
                      <ul className="divide-y">
                        {group.items.map((r) => (
                          <li key={r.key} className="flex items-center justify-between gap-3 px-4 py-3 text-sm" data-testid={`payout-${r.key}`}>
                            <label className="flex min-w-0 items-center gap-3">
                              {view === "owed" && (
                                <input
                                  type="checkbox"
                                  checked={selected.has(r.key)}
                                  onChange={(e) => toggle([r.key], e.target.checked)}
                                  className="h-4 w-4 flex-shrink-0 accent-[#D4AF37]"
                                />
                              )}
                              <span className="min-w-0">
                                <span className="block truncate font-medium">{r.title}</span>
                                <span className="block text-xs text-gray-500">
                                  {format(new Date(r.startsAt), "EEE d MMM yyyy")}
                                  {r.detail ? ` · ${r.detail}` : ""}
                                  {view === "paid" && r.paidAt ? ` · paid ${format(new Date(r.paidAt), "d MMM yyyy")}` : ""}
                                  {view === "paid" && r.reference ? ` · ref ${r.reference}` : ""}
                                </span>
                              </span>
                            </label>
                            <span className="flex flex-shrink-0 items-center gap-2">
                              <span className="font-semibold">{formatMoney(r.cents, r.currency)}</span>
                              {view === "paid" && (
                                <button onClick={() => undo(r)} aria-label="Undo payment" className="text-gray-400 hover:text-red-600">
                                  <Undo2 className="h-4 w-4" />
                                </button>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })
              )}
            </>
          )}
        </div>
      </div>

      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record payment</DialogTitle>
            <DialogDescription>
              {chosen.length} item{chosen.length === 1 ? "" : "s"}, {totalLabel(chosen.map((r) => ({ cents: r.cents, currency: r.currency })))} in total. The talent will see these as paid.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field label="Paid on">
              <Input type="date" value={paidOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setPaidOn(e.target.value)} />
            </Field>
            <Field label="Reference (optional)" hint="e.g. bank transfer reference">
              <Input value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(false)}>
              Cancel
            </Button>
            <Button onClick={markPaid} disabled={saving} className="bg-gold text-black hover:bg-gold/90">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Mark as paid
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SimpleMainLayout>
  );
}
