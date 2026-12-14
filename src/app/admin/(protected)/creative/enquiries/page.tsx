"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import { CreativeShell, FeatureOff, Pill } from "@/components/creative/admin/shared";
import { MatchingSuggestions } from "@/components/creative/admin/MatchingSuggestions";
import { ENQUIRY_STATUS_LABELS, TIME_LABELS, WEEKDAY_LABELS } from "@/lib/creative/public-schemas";
import type { CreativeEnquiry } from "@/lib/db/repositories/creative-public";

const KIND_LABELS = { private_production: "Private production", availability: "Availability request" } as const;
const METHOD_LABELS: Record<string, string> = { in_person: "In person", remote: "Remote", private: "Private" };
const STATUS_STYLES: Record<string, string> = {
  new: "bg-blue-100 text-blue-800",
  in_review: "bg-amber-100 text-amber-900",
  quoted: "bg-purple-100 text-purple-800",
  invited: "bg-green-100 text-green-800",
  closed: "bg-gray-100 text-gray-700",
  spam: "bg-red-100 text-red-800",
};

const ukDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const ukDateTime = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Everything the customer told us, in plain words */
function detailRows(e: CreativeEnquiry): [string, string][] {
  const d = e.details;
  const join = (v: unknown) => (Array.isArray(v) && v.length ? v.join(", ") : null);
  const dates = (v: unknown) => (Array.isArray(v) && v.length ? v.map(ukDate).join(", ") : null);
  const rows: [string, string | null | undefined][] =
    e.kind === "private_production"
      ? [
          ["Preferred date", d.preferred_date ? ukDate(d.preferred_date) : null],
          ["Alternative dates", dates(d.alternative_dates)],
          ["Location", d.location],
          ["Models", d.model_count != null ? String(d.model_count) : null],
          ["Preferred models", join(d.preferred_models)],
          ["Outfits or products", d.product_count != null ? String(d.product_count) : null],
          ["Photography", d.photography],
          ["Videography", d.videography],
          ["Deliverables", d.deliverables],
          ["Objectives", d.objectives],
          ["Usage", d.usage],
          ["Budget", d.budget],
          ["References", d.references],
          ["Social media", d.social],
        ]
      : [
          ["Preferred dates", dates(d.preferred_dates)],
          ["Date range", d.from_date || d.to_date ? `${d.from_date ? ukDate(d.from_date) : "…"} to ${d.to_date ? ukDate(d.to_date) : "…"}` : null],
          ["Weekdays", join((d.weekdays ?? []).map((w: keyof typeof WEEKDAY_LABELS) => WEEKDAY_LABELS[w]))],
          ["Times", join((d.times ?? []).map((t: keyof typeof TIME_LABELS) => TIME_LABELS[t]))],
          ["Method", d.method ? METHOD_LABELS[d.method] : null],
          ["Remote would work", d.remote_ok ? "Yes" : null],
          ["Package", d.package_name ?? d.package_slug],
          ["Preferred models", join(d.preferred_models)],
          ["Budget", d.budget],
          ["Based in", d.location],
          ["Content needed by", d.content_deadline ? ukDate(d.content_deadline) : null],
          ["Notes", d.notes],
        ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

function EnquiryPanel({ enquiry, onSaved, onShowOverlaps }: { enquiry: CreativeEnquiry; onSaved: () => void; onShowOverlaps: () => void }) {
  const [notes, setNotes] = useState(enquiry.internalNotes ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    setNotes(enquiry.internalNotes ?? "");
    setMsg(null);
  }, [enquiry.id, enquiry.internalNotes]);

  const save = async (json: Record<string, unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/api/admin/creative/enquiries/${enquiry.id}`, { method: "PATCH", json });
      setMsg({ ok: true, text: ok });
      onSaved();
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const subject = encodeURIComponent(`VersaTalent Creative: your ${enquiry.kind === "private_production" ? "private production request" : "availability request"} (${enquiry.id.slice(0, 8).toUpperCase()})`);
  return (
    <section className="rounded-lg border bg-white p-5" aria-labelledby="enquiry-heading" data-testid="enquiry-panel">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-wider text-gray-500">{KIND_LABELS[enquiry.kind]} · {enquiry.id.slice(0, 8).toUpperCase()}</p>
          <h2 id="enquiry-heading" className="text-xl font-semibold">{enquiry.name}{enquiry.brand ? `, ${enquiry.brand}` : ""}</h2>
          <p className="text-sm text-gray-600">Received {ukDateTime(enquiry.createdAt)}{enquiry.handledBy && ` · last handled by ${enquiry.handledBy}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {enquiry.kind === "private_production" && (
            <Button asChild size="sm" variant="outline">
              <a
                href={`/admin/creative/quotes?${new URLSearchParams({ enquiry: enquiry.id, name: enquiry.name, email: enquiry.email, brand: enquiry.brand ?? "" })}`}
              >
                Create quotation
              </a>
            </Button>
          )}
          <Button asChild size="sm">
            <a href={`mailto:${enquiry.email}?subject=${subject}`}><Mail className="mr-2 h-4 w-4" />Reply by email</a>
          </Button>
        </div>
      </div>

      <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="text-gray-500">Email</dt>
        <dd><a className="underline" href={`mailto:${enquiry.email}`}>{enquiry.email}</a></dd>
        {enquiry.phone && (<><dt className="text-gray-500">Phone</dt><dd><a className="underline" href={`tel:${enquiry.phone}`}>{enquiry.phone}</a></dd></>)}
        {enquiry.website && (<><dt className="text-gray-500">Website</dt><dd className="break-all">{enquiry.website}</dd></>)}
        {detailRows(enquiry).map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-gray-500">{k}</dt>
            <dd className="whitespace-pre-line">{v}</dd>
          </div>
        ))}
        <dt className="text-gray-500">Marketing</dt>
        <dd>{enquiry.marketingConsent ? "Agreed to news and offers" : "No marketing"}</dd>
        {enquiry.matchedDay && (
          <>
            <dt className="text-gray-500">Production day</dt>
            <dd><Link className="underline" href={`/admin/creative/days/${enquiry.matchedDay.id}#matching`}>{enquiry.matchedDay.title}</Link></dd>
          </>
        )}
      </dl>

      {enquiry.kind === "availability" && enquiry.overlaps > 0 && (
        <p className="mt-4 rounded bg-green-50 p-3 text-sm text-green-900">
          {enquiry.overlaps} other open availability {enquiry.overlaps === 1 ? "request overlaps" : "requests overlap"} these dates.{" "}
          <button type="button" className="font-semibold underline" onClick={onShowOverlaps}>Show them</button>
        </p>
      )}
      <p className="mt-3 text-xs text-gray-500">Requests never reserve a studio or model. To plan a day for matching requests, create it in Production days.</p>

      <div className="mt-5 grid gap-4 sm:grid-cols-[14rem_1fr]">
        <Field label="Status">
          <select className={selectClass} value={enquiry.status} disabled={busy} onChange={(e) => save({ status: e.target.value }, "Status saved")}>
            {Object.entries(ENQUIRY_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Internal notes">
          <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      <div className="mt-2 flex justify-end">
        <Button size="sm" variant="outline" disabled={busy || notes === (enquiry.internalNotes ?? "")} onClick={() => save({ internal_notes: notes || null }, "Notes saved")}>Save notes</Button>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}

function EnquiriesInner() {
  const router = useRouter();
  const params = useSearchParams();
  const selectedId = params.get("id");
  const view = params.get("view") === "suggestions" ? "suggestions" : "requests";
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("open");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [list, setList] = useState<CreativeEnquiry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState(false);

  const load = useCallback(async () => {
    const q = new URLSearchParams();
    if (kind) q.set("kind", kind);
    if (status) q.set("status", status);
    if (from) q.set("from", from);
    if (to) q.set("to", to);
    try {
      setList(await api<CreativeEnquiry[]>(`/api/admin/creative/enquiries?${q}`));
      setError(null);
    } catch (err) {
      const message = errorMessage(err);
      if (/not switched on/.test(message)) setOff(true);
      else setError(message);
    }
  }, [kind, status, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  // A link from a notification may point at an enquiry the filters hide: fetch it unfiltered
  const [linked, setLinked] = useState<CreativeEnquiry | null>(null);
  useEffect(() => {
    if (!selectedId || !list || list.some((e) => e.id === selectedId)) return setLinked(null);
    api<CreativeEnquiry[]>("/api/admin/creative/enquiries")
      .then((all) => setLinked(all.find((e) => e.id === selectedId) ?? null))
      .catch(() => setLinked(null));
  }, [selectedId, list]);

  const selected = useMemo(() => list?.find((e) => e.id === selectedId) ?? linked, [list, selectedId, linked]);
  const select = (id: string) => router.replace(`/admin/creative/enquiries?id=${id}`, { scroll: false });
  const tabClass = (on: boolean) => `rounded-md border px-3 py-1.5 text-sm ${on ? "border-gold bg-gold text-black" : "bg-white text-gray-700 hover:border-gold"}`;

  return (
    <CreativeShell title="Enquiries" subtitle="Private production requests and availability requests from the website. Reply by email; nothing is sent automatically.">
      {off && <FeatureOff />}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!off && (
        <div className="mb-4 flex gap-2" role="tablist" aria-label="Enquiries view">
          <button type="button" role="tab" aria-selected={view === "requests"} className={tabClass(view === "requests")} onClick={() => router.replace("/admin/creative/enquiries", { scroll: false })}>
            Requests
          </button>
          <button type="button" role="tab" aria-selected={view === "suggestions"} className={tabClass(view === "suggestions")} onClick={() => router.replace("/admin/creative/enquiries?view=suggestions", { scroll: false })}>
            Suggestions
          </button>
        </div>
      )}
      {!off && view === "suggestions" && <MatchingSuggestions onSelect={select} />}
      {!off && view === "requests" && (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border bg-white p-3">
          <Field label="Type">
            <select className={selectClass} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">All</option>
              <option value="private_production">Private production</option>
              <option value="availability">Availability requests</option>
            </select>
          </Field>
          <Field label="Status">
            <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="open">Open (not closed or spam)</option>
              <option value="">All</option>
              {Object.entries(ENQUIRY_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <Field label="Dates from"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="to"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          {(kind || status !== "open" || from || to) && (
            <Button variant="ghost" size="sm" onClick={() => { setKind(""); setStatus("open"); setFrom(""); setTo(""); }}>Clear filters</Button>
          )}
        </div>
      )}
      {!off && view === "requests" && !list && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {list && view === "requests" && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div>
            {list.length === 0 ? (
              <p className="rounded-lg border bg-white p-6 text-gray-600">No enquiries match.</p>
            ) : (
              <ul className="divide-y overflow-hidden rounded-lg border bg-white" aria-label="Enquiries">
                {list.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => select(e.id)}
                      aria-current={e.id === selectedId ? "true" : undefined}
                      className={`block w-full p-3 text-left text-sm hover:bg-gray-50 ${e.id === selectedId ? "bg-amber-50" : ""}`}
                      data-testid={`enquiry-${e.id}`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-medium">{e.name}{e.brand ? `, ${e.brand}` : ""}</span>
                        <Pill className={STATUS_STYLES[e.status]}>{ENQUIRY_STATUS_LABELS[e.status]}</Pill>
                      </span>
                      <span className="mt-0.5 block text-xs text-gray-500">
                        {KIND_LABELS[e.kind]} · {ukDateTime(e.createdAt)}
                        {e.earliestDate && ` · ${ukDate(e.earliestDate)}${e.latestDate && e.latestDate !== e.earliestDate ? ` to ${ukDate(e.latestDate)}` : ""}`}
                        {e.kind === "availability" && e.overlaps > 0 && ` · overlaps ${e.overlaps}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            {selected ? (
              <EnquiryPanel
                enquiry={selected}
                onSaved={load}
                onShowOverlaps={() => {
                  setKind("availability");
                  setStatus("open");
                  setFrom(selected.earliestDate ?? "");
                  setTo(selected.latestDate ?? selected.earliestDate ?? "");
                }}
              />
            ) : (
              <p className="rounded-lg border bg-white p-6 text-sm text-gray-600">Choose an enquiry to see the details.</p>
            )}
          </div>
        </div>
      )}
    </CreativeShell>
  );
}

export default function CreativeEnquiriesPage() {
  return (
    <Suspense>
      <EnquiriesInner />
    </Suspense>
  );
}
