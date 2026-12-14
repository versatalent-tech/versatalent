"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import { CreativeShell, gbp, useCreativeViewer } from "@/components/creative/admin/shared";
import type { ReportColumn, ReportGroup, ReportRow, ReportTable } from "@/lib/creative/analytics";

interface Options {
  customers: { id: string; name: string }[];
  packages: { id: string; name: string }[];
  models: { id: string; name: string }[];
}

const GROUP_LABELS: Record<ReportGroup, string> = { money: "Revenue and costs", bookings: "Bookings", production: "Production" };

/** The column drawn as a bar in each table */
const BAR: Partial<Record<string, string>> = {
  revenue_package: "total",
  revenue_method: "total",
  revenue_customer: "total",
  revenue_extras: "revenue",
  model_pay: "net",
  supplier_expenses: "committed",
  day_margins: "contribution",
  booking_summary: "rate",
  sources: "bookings",
  occupancy: "occupancy",
  model_use: "sessions",
};

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const shift = (day: string, months: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
};
const PRESETS: { label: string; range: () => [string, string] }[] = [
  { label: "This year", range: () => [`${today().slice(0, 4)}-01-01`, `${today().slice(0, 4)}-12-31`] },
  { label: "Last 12 months", range: () => [shift(today(), -12), today()] },
  { label: "Next 3 months", range: () => [today(), shift(today(), 3)] },
];

function show(c: ReportColumn, v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === "") return c.kind === "text" ? "" : "–";
  if (typeof v === "string") return v;
  if (c.kind === "pence") return gbp(v);
  if (c.kind === "bp") return `${(v / 100).toFixed(1)}%`;
  return v.toLocaleString("en-GB");
}

function Table({ t, query }: { t: ReportTable; query: string }) {
  const bar = BAR[t.key];
  const max = bar ? Math.max(0, ...t.rows.map((r) => Number(r[bar] ?? 0))) : 0;
  const cell = (c: ReportColumn, r: ReportRow, total = false) => (
    <td key={c.key} className={`px-3 py-2 ${c.kind === "text" ? "text-left" : "text-right tabular-nums"} ${total ? "font-semibold" : ""}`}>
      {show(c, r[c.key])}
      {!total && c.key === bar && max > 0 && Number(r[c.key] ?? 0) > 0 && (
        <span aria-hidden className="mt-1 block h-1.5 rounded bg-gold/70" style={{ width: `${Math.max(2, (Number(r[c.key]) / max) * 100)}%`, marginLeft: "auto" }} />
      )}
    </td>
  );
  return (
    <section className="rounded-lg border bg-white p-4" aria-labelledby={`report-${t.key}`} data-testid={`report-${t.key}`}>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={`report-${t.key}`} className="text-lg font-semibold">{t.title}</h2>
          {t.note && <p className="max-w-3xl text-sm text-gray-600">{t.note}</p>}
        </div>
        <a href={`/api/admin/creative/reports/export?report=${t.key}&${query}`} className="inline-flex items-center gap-1 rounded border px-3 py-1.5 text-sm hover:bg-gray-50" download>
          <Download className="h-4 w-4" aria-hidden /> CSV
        </a>
      </div>
      {t.rows.length === 0 ? (
        <p className="text-sm text-gray-500">Nothing in this range.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-gray-600">
                {t.columns.map((c) => (
                  <th key={c.key} scope="col" className={`px-3 py-2 font-medium ${c.kind === "text" ? "text-left" : "text-right"}`}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.rows.map((r, i) => (
                <tr key={i} className="border-b last:border-0">
                  {t.columns.map((c) => cell(c, r))}
                </tr>
              ))}
            </tbody>
            {t.totals && (
              <tfoot>
                <tr className="border-t-2">{t.columns.map((c) => cell(c, t.totals!, true))}</tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}

/** Reports (step 6a): revenue and costs for admins; bookings and production for admins and managers */
export default function ReportsPage() {
  const viewer = useCreativeViewer();
  const [options, setOptions] = useState<Options | null>(null);
  const [group, setGroup] = useState<ReportGroup>("bookings");
  const [range, setRange] = useState<[string, string]>(PRESETS[0].range());
  const [filters, setFilters] = useState({ customer_id: "", package_id: "", talent_id: "", method: "", status: "all" });
  const [tables, setTables] = useState<ReportTable[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Options>("/api/admin/creative/reports/options").then(setOptions).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    if (viewer?.money && group === "bookings" && tables === null) setGroup("money");
    // Only on the first answer about who's looking
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer]);

  const query = useMemo(() => {
    const q = new URLSearchParams({ from: range[0], to: range[1] });
    for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
    return q.toString();
  }, [range, filters]);

  useEffect(() => {
    if (!viewer) return;
    let live = true;
    setTables(null);
    setError(null);
    api<{ tables: ReportTable[] }>(`/api/admin/creative/reports?group=${group}&${query}`)
      .then((d) => live && setTables(d.tables))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [group, query, viewer]);

  const groups = (Object.keys(GROUP_LABELS) as ReportGroup[]).filter((g) => g !== "money" || viewer?.money);
  const set = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLSelectElement>) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  return (
    <CreativeShell title="Reports" subtitle="Figures by production date, with CSV downloads. Actual results and forecasts are shown apart.">
      <div className="space-y-4">
        <form className="flex flex-wrap items-end gap-3 rounded-lg border bg-white p-4" aria-label="Report filters" onSubmit={(e) => e.preventDefault()}>
          <Field label="From">
            <Input type="date" value={range[0]} onChange={(e) => e.target.value && setRange([e.target.value, range[1]])} />
          </Field>
          <Field label="To">
            <Input type="date" value={range[1]} onChange={(e) => e.target.value && setRange([range[0], e.target.value])} />
          </Field>
          <div className="flex gap-1">
            {PRESETS.map((p) => (
              <Button key={p.label} type="button" size="sm" variant="outline" onClick={() => setRange(p.range())}>
                {p.label}
              </Button>
            ))}
          </div>
          <Field label="Customer">
            <select className={selectClass} value={filters.customer_id} onChange={set("customer_id")}>
              <option value="">All customers</option>
              {options?.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Package">
            <select className={selectClass} value={filters.package_id} onChange={set("package_id")}>
              <option value="">All packages</option>
              {options?.packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Model">
            <select className={selectClass} value={filters.talent_id} onChange={set("talent_id")}>
              <option value="">All models</option>
              {options?.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
          <Field label="Method">
            <select className={selectClass} value={filters.method} onChange={set("method")}>
              <option value="">Both</option>
              <option value="in_person">In person</option>
              <option value="remote">Remote</option>
            </select>
          </Field>
          <Field label="Booking status">
            <select className={selectClass} value={filters.status} onChange={set("status")}>
              <option value="all">Reserved or cancelled</option>
              <option value="reserved">Reserved</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </Field>
        </form>

        <div role="tablist" aria-label="Report groups" className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <Button key={g} role="tab" aria-selected={group === g} variant={group === g ? "default" : "outline"} size="sm" onClick={() => setGroup(g)}>
              {GROUP_LABELS[g]}
            </Button>
          ))}
        </div>

        {error && <p role="alert" className="text-red-700">{error}</p>}
        {!tables && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" aria-label="Loading reports" />}
        {tables?.map((t) => <Table key={t.key} t={t} query={query} />)}
      </div>
    </CreativeShell>
  );
}
