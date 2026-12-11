"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Mail, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import { Pill, useCreativeViewer, gbp, londonDate, londonDateTime, londonTime, pct, type CatalogueData } from "./shared";
import { QUOTE_STATUS_LABELS, quoteMargin, quoteTotals, type QuoteStatus } from "@/lib/creative/quotes";
import type { AdminQuote } from "@/lib/db/repositories/creative-quotes";

export const QUOTE_STATUS_STYLES: Record<QuoteStatus, string> = {
  draft: "bg-gray-100 text-gray-800",
  sent: "bg-blue-100 text-blue-900",
  accepted: "bg-green-100 text-green-800",
  declined: "bg-red-100 text-red-800",
  expired: "bg-amber-100 text-amber-900",
  withdrawn: "bg-gray-100 text-gray-500",
};

interface Draft {
  title: string;
  date: string;
  start_time: string;
  end_time: string;
  location_id: string;
  method: "in_person" | "remote";
  model_talent_ids: string[];
  requirements: string;
  deliverables: string;
  usage_rights: string;
  lines: { description: string; quantity: string; unit: string }[];
  internal_costs: { description: string; amount: string }[];
  discount: string;
  deposit: string;
  expires_date: string;
  terms: string;
}

const pounds = (p: number) => (p / 100).toFixed(2);
const toPence = (s: string) => Math.round(Number(s || "0") * 100);
const inDays = (n: number) => londonDate(new Date(Date.now() + n * 86_400_000).toISOString());

function draftFrom(q: AdminQuote, catalogue: CatalogueData, terms: string): Draft {
  const v = q.versions[0];
  if (!v) {
    return {
      title: `${q.packageName} for ${q.customerBrand || q.customerName}`,
      date: inDays(28),
      start_time: "09:00",
      end_time: "15:00",
      location_id: "",
      method: "in_person",
      model_talent_ids: [],
      requirements: "",
      deliverables: "",
      usage_rights: "",
      lines: [{ description: q.packageName, quantity: "1", unit: "" }],
      internal_costs: [],
      discount: "0",
      deposit: String(catalogue.defaults.depositBp / 100),
      expires_date: inDays(14),
      terms,
    };
  }
  return {
    title: v.title,
    date: londonDate(v.startsAt),
    start_time: londonTime(v.startsAt),
    end_time: londonTime(v.endsAt),
    location_id: v.locationId ?? "",
    method: v.method,
    model_talent_ids: v.models.map((m) => m.talentId),
    requirements: v.requirements ?? "",
    deliverables: v.deliverables ?? "",
    usage_rights: v.usageRights ?? "",
    lines: v.lines.map((l) => ({ description: l.description, quantity: String(l.quantity), unit: pounds(l.unit_pence) })),
    internal_costs: v.internalCosts.map((c) => ({ description: c.description, amount: pounds(c.amount_pence) })),
    discount: pounds(v.discountPence),
    deposit: String(v.depositBp / 100),
    expires_date: londonDate(v.expiresAt),
    terms: v.terms,
  };
}

function body(d: Draft) {
  return {
    title: d.title,
    date: d.date,
    start_time: d.start_time,
    end_time: d.end_time,
    location_id: d.location_id || null,
    method: d.method,
    model_talent_ids: d.model_talent_ids,
    requirements: d.requirements || null,
    deliverables: d.deliverables || null,
    usage_rights: d.usage_rights || null,
    lines: d.lines.map((l) => ({ description: l.description, quantity: Math.max(1, Math.round(Number(l.quantity || "1"))), unit_pence: toPence(l.unit) })),
    internal_costs: d.internal_costs.filter((c) => c.description.trim()).map((c) => ({ description: c.description, amount_pence: toPence(c.amount) })),
    discount_pence: toPence(d.discount),
    deposit_bp: Math.round(Number(d.deposit || "0") * 100),
    expires_date: d.expires_date,
    terms: d.terms,
  };
}

export function QuoteEditor({ id, catalogue }: { id: string; catalogue: CatalogueData }) {
  const [quote, setQuote] = useState<AdminQuote | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<string>("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentLink, setSentLink] = useState<{ url: string; mailto: string } | null>(null);
  // Internal costs and the margin are admins' (the server leaves them out for managers and keeps them on save)
  const money = !!useCreativeViewer()?.money;

  const load = useCallback(async () => {
    try {
      const [q, content] = await Promise.all([
        api<AdminQuote>(`/api/admin/creative/quotes/${id}`),
        api<{ content: { booking_terms?: { text: string } } }>("/api/admin/creative/content").catch(() => null),
      ]);
      setQuote(q);
      const d = draftFrom(q, catalogue, content?.content.booking_terms?.text ?? "");
      setDraft(d);
      setSaved(JSON.stringify(body(d)));
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    }
  }, [id, catalogue]);
  useEffect(() => {
    load();
  }, [load]);

  const totals = useMemo(() => {
    if (!draft) return null;
    const b = body(draft);
    const t = quoteTotals(b.lines, b.discount_pence, b.deposit_bp);
    return { ...t, ...quoteMargin(t.totalPence, b.internal_costs) };
  }, [draft]);

  if (!quote || !draft || !totals) return msg ? <p role="alert" className="text-red-700">{msg.text}</p> : <Loader2 className="h-6 w-6 animate-spin text-gray-400" />;

  const latest = quote.versions[0];
  const accepted = !!quote.bookingId;
  const closed = quote.status === "withdrawn";
  const dirty = JSON.stringify(body(draft)) !== saved;
  const canSend = !!latest && !latest.sentAt && !dirty && !closed;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await load();
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const target = catalogue.defaults.targetMarginBp;
  const models = catalogue.models.filter((m) => m.profile?.eligible && m.isActive);

  return (
    <div className="space-y-6" data-testid="quote-editor">
      <section className="rounded-lg border bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wider text-gray-500">{quote.reference} · based on {quote.packageName}</p>
            <h2 className="text-xl font-semibold">{quote.customerName}{quote.customerBrand ? `, ${quote.customerBrand}` : ""}</h2>
            <p className="text-sm text-gray-600">{quote.customerEmail}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Pill className={QUOTE_STATUS_STYLES[quote.status]}>{QUOTE_STATUS_LABELS[quote.status]}</Pill>
            {quote.bookingId && (
              <Button asChild size="sm" variant="outline"><Link href={`/admin/creative/bookings?id=${quote.bookingId}`}>Booking {quote.bookingReference}</Link></Button>
            )}
            {quote.dayId && <Button asChild size="sm" variant="outline"><Link href={`/admin/creative/days/${quote.dayId}`}>Private day</Link></Button>}
            {!accepted && !closed && (
              <Button
                size="sm"
                variant="ghost"
                className="text-red-700"
                disabled={busy}
                onClick={() => window.confirm("Withdraw this quotation? The customer won’t be able to accept it.") && run(() => api(`/api/admin/creative/quotes/${id}/withdraw`, { method: "POST" }), "Withdrawn")}
              >
                Withdraw
              </Button>
            )}
          </div>
        </div>
        <p className="mt-2 text-sm text-gray-600">
          {quote.holdModels ? "Models are held in the schedule from sending until the quote expires." : "Models aren’t held while the quote waits."}
          {quote.holds.length > 0 && ` Held now: ${quote.holds.map((h) => h.name).join(", ")} (until ${londonDateTime(quote.holds[0].expiresAt)}).`}
        </p>
        {accepted && (
          <p className="mt-2 rounded bg-green-50 p-2 text-sm text-green-900">
            Accepted. Check the studio, suppliers and models, then confirm the private day. Changes now make an amendment the customer accepts again; the date, times, studio and models change on the day page.
          </p>
        )}
      </section>

      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded p-3 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      {sentLink && (
        <div className="flex flex-wrap items-center gap-2 rounded border border-blue-200 bg-blue-50 p-3 text-sm" data-testid="quote-sent">
          <span>Sent. Email the customer their link:</span>
          <Button asChild size="sm"><a href={sentLink.mailto}><Mail className="mr-2 h-4 w-4" />Email the customer</a></Button>
          <code className="break-all text-xs">{sentLink.url}</code>
        </div>
      )}

      <form
        className="space-y-6"
        aria-label="Quotation"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api(`/api/admin/creative/quotes/${id}/version`, { method: "PUT", json: body(draft) }), latest?.sentAt ? "Saved as a new version: send it when ready" : "Saved");
        }}
      >
        <fieldset disabled={closed} className="grid gap-3 rounded-lg border bg-white p-4 sm:grid-cols-4">
          <legend className="px-1 text-sm font-semibold">Production</legend>
          <div className="sm:col-span-4"><Field label="Title"><Input required value={draft.title} onChange={(e) => set({ title: e.target.value })} /></Field></div>
          <Field label="Date"><Input type="date" required disabled={accepted} value={draft.date} onChange={(e) => set({ date: e.target.value })} /></Field>
          <Field label="Starts (UK)"><Input type="time" required disabled={accepted} value={draft.start_time} onChange={(e) => set({ start_time: e.target.value })} /></Field>
          <Field label="Ends (UK)"><Input type="time" required disabled={accepted} value={draft.end_time} onChange={(e) => set({ end_time: e.target.value })} /></Field>
          <Field label="Products">
            <select className={selectClass} disabled={accepted} value={draft.method} onChange={(e) => set({ method: e.target.value as Draft["method"] })}>
              <option value="in_person">Brought on the day</option>
              <option value="remote">Sent to us (remote)</option>
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Studio">
              <select className={selectClass} disabled={accepted} value={draft.location_id} onChange={(e) => set({ location_id: e.target.value })}>
                <option value="">To be confirmed</option>
                {catalogue.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </Field>
          </div>
          <div className="sm:col-span-4">
            <p className="mb-1 text-sm font-medium">Models</p>
            <div className="flex flex-wrap gap-3">
              {models.map((m) => (
                <label key={m.talentId} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    disabled={accepted}
                    checked={draft.model_talent_ids.includes(m.talentId)}
                    onChange={(e) =>
                      set({ model_talent_ids: e.target.checked ? [...draft.model_talent_ids, m.talentId] : draft.model_talent_ids.filter((x) => x !== m.talentId) })
                    }
                  />
                  {m.name}
                </label>
              ))}
            </div>
          </div>
          <div className="sm:col-span-4 grid gap-3 sm:grid-cols-3">
            <Field label="Photography and video"><Textarea rows={3} value={draft.requirements} onChange={(e) => set({ requirements: e.target.value })} /></Field>
            <Field label="Deliverables"><Textarea rows={3} value={draft.deliverables} onChange={(e) => set({ deliverables: e.target.value })} /></Field>
            <Field label="Usage rights"><Textarea rows={3} value={draft.usage_rights} onChange={(e) => set({ usage_rights: e.target.value })} /></Field>
          </div>
        </fieldset>

        <fieldset disabled={closed} className="rounded-lg border bg-white p-4">
          <legend className="px-1 text-sm font-semibold">Price</legend>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-500">
                <th className="py-1 font-medium">Line</th>
                <th className="w-20 py-1 font-medium">Qty</th>
                <th className="w-32 py-1 font-medium">Each (£)</th>
                <th className="w-28 py-1 text-right font-medium">Amount</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((l, i) => (
                <tr key={i}>
                  <td className="py-1 pr-2"><Input aria-label={`Line ${i + 1}`} required value={l.description} onChange={(e) => set({ lines: draft.lines.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} /></td>
                  <td className="py-1 pr-2"><Input aria-label={`Quantity ${i + 1}`} type="number" min={1} value={l.quantity} onChange={(e) => set({ lines: draft.lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)) })} /></td>
                  <td className="py-1 pr-2"><Input aria-label={`Price ${i + 1}`} type="number" min={0} step="0.01" required value={l.unit} onChange={(e) => set({ lines: draft.lines.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)) })} /></td>
                  <td className="py-1 text-right">{gbp(toPence(l.unit) * Math.max(1, Number(l.quantity || "1")))}</td>
                  <td className="py-1 text-right">
                    {draft.lines.length > 1 && (
                      <button type="button" aria-label={`Remove line ${i + 1}`} className="text-red-700" onClick={() => set({ lines: draft.lines.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Button type="button" size="sm" variant="ghost" onClick={() => set({ lines: [...draft.lines, { description: "", quantity: "1", unit: "" }] })}><Plus className="mr-1 h-4 w-4" />Add a line</Button>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label="Discount (£)"><Input type="number" min={0} step="0.01" value={draft.discount} onChange={(e) => set({ discount: e.target.value })} /></Field>
            <Field label="Reservation payment (%)"><Input type="number" min={0} max={100} step="1" value={draft.deposit} onChange={(e) => set({ deposit: e.target.value })} /></Field>
            <Field label="Expires (end of day, UK)"><Input type="date" required value={draft.expires_date} onChange={(e) => set({ expires_date: e.target.value })} /></Field>
          </div>
          <p className="mt-3 text-sm" data-testid="quote-totals">
            Subtotal {gbp(totals.subtotalPence)} · discount {gbp(totals.discountPence)} · <strong>total {gbp(totals.totalPence)}</strong> · reservation payment {gbp(totals.depositPence)} · balance {gbp(totals.balancePence)}
          </p>
        </fieldset>

        {money && <fieldset disabled={closed} className="rounded-lg border border-dashed bg-gray-50 p-4">
          <legend className="px-1 text-sm font-semibold">Internal costs (staff only)</legend>
          {draft.internal_costs.map((c, i) => (
            <div key={i} className="mb-2 flex gap-2">
              <Input aria-label={`Cost ${i + 1}`} placeholder="e.g. Photographer, studio" value={c.description} onChange={(e) => set({ internal_costs: draft.internal_costs.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} />
              <Input aria-label={`Cost amount ${i + 1}`} className="w-36" type="number" min={0} step="0.01" value={c.amount} onChange={(e) => set({ internal_costs: draft.internal_costs.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)) })} />
              <button type="button" aria-label={`Remove cost ${i + 1}`} className="text-red-700" onClick={() => set({ internal_costs: draft.internal_costs.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <Button type="button" size="sm" variant="ghost" onClick={() => set({ internal_costs: [...draft.internal_costs, { description: "", amount: "" }] })}><Plus className="mr-1 h-4 w-4" />Add a cost</Button>
          <p className={`mt-2 text-sm ${totals.marginBp !== null && totals.marginBp < target ? "text-amber-800" : ""}`} data-testid="quote-margin">
            Costs {gbp(totals.costsPence)} · contribution {gbp(totals.contributionPence)} · margin {totals.marginBp === null ? "—" : pct(totals.marginBp)}
            {totals.marginBp !== null && totals.marginBp < target && ` (below the ${pct(target)} target)`}
          </p>
        </fieldset>}

        <fieldset disabled={closed} className="rounded-lg border bg-white p-4">
          <legend className="px-1 text-sm font-semibold">Terms</legend>
          <Textarea rows={8} aria-label="Terms" value={draft.terms} onChange={(e) => set({ terms: e.target.value })} />
          <p className="mt-1 text-xs text-gray-500">The customer’s page adds that VersaTalent Management Ltd is not VAT registered.</p>
        </fieldset>

        {!closed && (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy || !dirty}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{latest?.sentAt && dirty ? "Save as new version" : "Save"}</Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy || !canSend}
              onClick={() =>
                run(async () => {
                  const r = await api<{ email: string; reference: string; version: number; url: string }>(`/api/admin/creative/quotes/${id}/send`, { method: "POST" });
                  const subject = encodeURIComponent(`Your VersaTalent Creative quotation ${r.reference}${r.version > 1 ? ` (version ${r.version})` : ""}`);
                  const text = encodeURIComponent(
                    `Hello ${quote.customerName},\n\nThank you for your enquiry. Your quotation is ready to view, print and accept here:\n${r.url}\n\nSign in (or create an account) with this email address to open it. It’s valid until ${londonDateTime(latest!.expiresAt)}.\n\nBest wishes,\nVersaTalent Creative`
                  );
                  setSentLink({ url: r.url, mailto: `mailto:${r.email}?subject=${subject}&body=${text}` });
                }, "Sent")
              }
            >
              Send{latest && !latest.sentAt ? ` version ${latest.version}` : ""}
            </Button>
            {dirty && <span className="text-xs text-amber-800">Unsaved changes</span>}
            {!dirty && latest?.sentAt && <span className="text-xs text-gray-500">Version {latest.version} was sent {londonDateTime(latest.sentAt)}. Change anything to make a new version.</span>}
          </div>
        )}
      </form>

      {quote.versions.length > 0 && (
        <section className="rounded-lg border bg-white p-4" aria-labelledby="versions-heading">
          <h2 id="versions-heading" className="mb-2 text-lg font-semibold">Versions</h2>
          <table className="w-full text-sm">
            <tbody>
              {quote.versions.map((v) => (
                <tr key={v.id} className="border-t">
                  <td className="py-1.5">Version {v.version}</td>
                  <td className="py-1.5 text-right">{gbp(v.totalPence)}</td>
                  <td className="py-1.5 pl-4">{v.sentAt ? `sent ${londonDateTime(v.sentAt)}` : "draft"}</td>
                  <td className="py-1.5">
                    {v.acceptedAt ? `accepted ${londonDateTime(v.acceptedAt)}` : v.declinedAt ? `declined ${londonDateTime(v.declinedAt)}${v.declineReason ? `: “${v.declineReason}”` : ""}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
