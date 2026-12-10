"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import { CheckboxRow, CreativeShell, FeatureOff, Pill, gbp, londonDateTime, useCatalogue } from "@/components/creative/admin/shared";
import { QUOTE_STATUS_LABELS } from "@/lib/creative/quotes";
import { QUOTE_STATUS_STYLES } from "@/components/creative/admin/QuoteEditor";
import type { QuoteSummary } from "@/lib/db/repositories/creative-quotes";

function Quotes() {
  const router = useRouter();
  const params = useSearchParams();
  const { data: catalogue, off } = useCatalogue();
  const [list, setList] = useState<QuoteSummary[] | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    package_id: "",
    customer_name: params.get("name") ?? "",
    customer_email: params.get("email") ?? "",
    customer_brand: params.get("brand") ?? "",
    hold_models: true,
  });
  const [creating, setCreating] = useState(!!params.get("enquiry"));

  const load = useCallback(() => {
    api<QuoteSummary[]>(`/api/admin/creative/quotes${status ? `?status=${status}` : ""}`).then(setList).catch((e) => setError(errorMessage(e)));
  }, [status]);
  useEffect(load, [load]);

  if (off) return <CreativeShell title="Quotations"><FeatureOff /></CreativeShell>;
  // Quotes are built on a "from"-priced private package
  const packages = (catalogue?.packages ?? []).filter((p) => p.status !== "archived").sort((a, b) => Number(b.current.pricing === "from") - Number(a.current.pricing === "from"));

  return (
    <CreativeShell
      title="Quotations"
      subtitle="Private productions quoted to one customer. The customer signs in to see, accept or decline."
      actions={!creating && <Button onClick={() => setCreating(true)}>New quotation</Button>}
    >
      {creating && (
        <form
          className="mb-6 grid gap-3 rounded-lg border bg-white p-4 sm:grid-cols-2"
          aria-label="New quotation"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const r = await api<{ id: string }>("/api/admin/creative/quotes", {
                method: "POST",
                json: { ...form, customer_brand: form.customer_brand || null, enquiry_id: params.get("enquiry") || null },
              });
              router.push(`/admin/creative/quotes/${r.id}`);
            } catch (err) {
              setError(errorMessage(err));
              setBusy(false);
            }
          }}
        >
          <Field label="Customer name"><Input required value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} /></Field>
          <Field label="Customer email" hint="They sign in with this email to see the quote">
            <Input required type="email" value={form.customer_email} onChange={(e) => setForm({ ...form, customer_email: e.target.value })} />
          </Field>
          <Field label="Brand"><Input value={form.customer_brand} onChange={(e) => setForm({ ...form, customer_brand: e.target.value })} /></Field>
          <Field label="Based on package">
            <select required className={selectClass} value={form.package_id} onChange={(e) => setForm({ ...form, package_id: e.target.value })}>
              <option value="">Choose…</option>
              {packages.map((p) => (
                <option key={p.id} value={p.id}>{p.current.name}{p.current.pricing === "from" ? " (quoted)" : ""}</option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <CheckboxRow checked={form.hold_models} onChange={(v) => setForm({ ...form, hold_models: v })} label="Hold the quoted models until the quote expires" />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Create</Button>
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="mb-4 rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="mb-3 flex items-end gap-2">
        <Field label="Status">
          <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {Object.entries(QUOTE_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      </div>
      {!list ? (
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      ) : list.length === 0 ? (
        <p className="text-sm text-gray-600">No quotations yet.</p>
      ) : (
        <table className="w-full rounded-lg border bg-white text-sm">
          <thead>
            <tr className="text-left text-gray-500">
              <th className="p-2 font-medium">Quote</th>
              <th className="p-2 font-medium">Customer</th>
              <th className="p-2 font-medium">Production</th>
              <th className="p-2 text-right font-medium">Total</th>
              <th className="p-2 font-medium">Expires</th>
              <th className="p-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((q) => (
              <tr key={q.id} className="border-t">
                <td className="p-2"><Link className="font-medium underline" href={`/admin/creative/quotes/${q.id}`}>{q.reference}</Link> <span className="text-xs text-gray-500">v{q.latestVersion}</span></td>
                <td className="p-2">{q.customer}</td>
                <td className="p-2">{q.startsAt ? londonDateTime(q.startsAt) : "—"}</td>
                <td className="p-2 text-right">{q.totalPence !== null ? gbp(q.totalPence) : "—"}</td>
                <td className="p-2">{q.expiresAt ? londonDateTime(q.expiresAt) : "—"}</td>
                <td className="p-2">
                  <Pill className={QUOTE_STATUS_STYLES[q.status]}>{QUOTE_STATUS_LABELS[q.status]}</Pill>
                  {q.pendingAmendment && <span className="ml-1 text-xs text-amber-800">amendment waiting</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </CreativeShell>
  );
}

export default function QuotesPage() {
  return (
    <Suspense>
      <Quotes />
    </Suspense>
  );
}
