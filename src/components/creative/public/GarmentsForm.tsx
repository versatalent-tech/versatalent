"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageIcon, Loader2, Pencil, Trash2, Upload } from "lucide-react";
import { buttonClass, FormError, inputClass } from "./AccountForms";
import { CONDITION_LABELS } from "@/lib/creative/garments";
import type { Garment, GarmentView } from "@/lib/db/repositories/creative-garments";

const outlineClass =
  "inline-flex items-center justify-center gap-2 border border-white/40 px-4 py-2 text-xs font-semibold uppercase tracking-wider hover:border-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-50";
const gbp = (p: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(p / 100);

async function send(url: string, init: RequestInit) {
  const res = await fetch(url, init).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(json?.error ?? "Something went wrong. Please try again.");
  return json?.data;
}

type Draft = { name: string; sku: string; size: string; colour: string; quantity: string; value: string; notes: string };
const empty: Draft = { name: "", sku: "", size: "", colour: "", quantity: "1", value: "", notes: "" };
const toDraft = (g: Garment): Draft => ({
  name: g.name,
  sku: g.sku ?? "",
  size: g.size ?? "",
  colour: g.colour ?? "",
  quantity: String(g.quantity),
  value: (g.declaredValuePence / 100).toFixed(2),
  notes: g.handlingNotes ?? "",
});
const toBody = (d: Draft) => ({
  name: d.name,
  sku: d.sku || null,
  size: d.size || null,
  colour: d.colour || null,
  quantity: Math.round(Number(d.quantity)) || 0,
  declared_value_pence: Math.round(Number(d.value || "0") * 100),
  handling_notes: d.notes || null,
});

/** The item list, item photos, and "I've sent them" */
export function GarmentsForm({ view }: { view: GarmentView }) {
  const router = useRouter();
  const base = `/api/creative/bookings/${view.reference}/garments`;
  const [draft, setDraft] = useState<Draft>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tracking, setTracking] = useState("");
  const [courier, setCourier] = useState("");
  const [accept, setAccept] = useState(false);
  const photoFor = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const sent = !!view.shipment?.sentAt;
  const received = !!view.shipment?.receivedAt;

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (ok) setNotice(ok);
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };
  const json = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const field = (key: keyof Draft, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-sm">
      {label}
      <input className={inputClass} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} {...props} />
    </label>
  );

  return (
    <div className="space-y-8">
      <section aria-labelledby="items-heading" className="space-y-4">
        <h2 id="items-heading" className="font-creative-display text-3xl tracking-wide">Your items</h2>
        {view.items.length === 0 ? (
          <p className="text-sm text-gray-400">No items yet. Add each item you’re sending, with its value, so we can check everything in.</p>
        ) : (
          <ul className="divide-y divide-white/10 border-y border-white/10" data-testid="garment-items">
            {view.items.map((g) => {
              const photos = view.photos.filter((p) => p.garmentId === g.id);
              return (
                <li key={g.id} className="space-y-2 py-4 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">
                        {g.quantity} × {g.name}
                      </p>
                      <p className="text-gray-400">
                        {[g.sku && `SKU ${g.sku}`, g.size && `size ${g.size}`, g.colour, `${gbp(g.declaredValuePence)} each`].filter(Boolean).join(" · ")}
                      </p>
                      {g.handlingNotes && <p className="text-gray-300">Handling: {g.handlingNotes}</p>}
                      {received && (
                        <p className="text-gray-200" data-testid="garment-received">
                          Received {g.receivedQuantity ?? 0} of {g.quantity}
                          {g.condition ? ` · ${CONDITION_LABELS[g.condition]}` : ""}
                          {g.conditionNotes ? ` · ${g.conditionNotes}` : ""}
                          {g.usedInProduction ? " · used in your production" : ""}
                        </p>
                      )}
                    </div>
                    {view.editable && (
                      <span className="flex gap-3">
                        <button type="button" aria-label={`Change ${g.name}`} className="text-gray-300 hover:text-white" onClick={() => (setEditing(g.id), setDraft(toDraft(g)))}>
                          <Pencil className="h-4 w-4" aria-hidden />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${g.name}`}
                          className="text-gray-300 hover:text-white"
                          onClick={() => window.confirm(`Remove ${g.name}?`) && run(`rm-${g.id}`, () => send(`${base}/items/${g.id}`, { method: "DELETE" }))}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {photos.map((p) => (
                      <span key={p.id} className="inline-flex items-center gap-2">
                        <a href={`/api/creative/garment-photos/${p.id}`} className="inline-flex items-center gap-1 text-gold underline">
                          <ImageIcon className="h-4 w-4" aria-hidden />
                          {p.kind === "product" ? p.filename : `${p.kind === "condition" ? "Condition" : "Issue"} photo`}
                        </a>
                        {view.editable && p.byCustomer && (
                          <button
                            type="button"
                            aria-label={`Remove ${p.filename}`}
                            className="text-gray-400 hover:text-white"
                            onClick={() => run(`rmp-${p.id}`, () => send(`${base}/photos/${p.id}`, { method: "DELETE" }))}
                          >
                            <Trash2 className="h-3 w-3" aria-hidden />
                          </button>
                        )}
                      </span>
                    ))}
                    {view.editable && (
                      <button
                        type="button"
                        className={outlineClass}
                        disabled={!!busy}
                        onClick={() => {
                          photoFor.current = g.id;
                          fileInput.current?.click();
                        }}
                      >
                        {busy === `photo-${g.id}` ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Upload className="h-3 w-3" aria-hidden />}
                        Add a photo
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label="Item photo"
          data-testid="garment-photo-input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            const id = photoFor.current;
            if (!file || !id) return;
            const form = new FormData();
            form.append("file", file);
            run(`photo-${id}`, () => send(`${base}/items/${id}/photos`, { method: "POST", body: form }), `${file.name} added`).finally(() => {
              if (fileInput.current) fileInput.current.value = "";
            });
          }}
        />
        <p className="text-sm text-gray-300" data-testid="garments-total">
          Declared total: {gbp(view.declaredTotalPence)}. We cover up to {gbp(view.settings.liabilityCapPence)} per booking.
          {view.uncoveredPence > 0 && (
            <strong className="mt-1 block text-gold" role="note">
              {gbp(view.uncoveredPence)} is above our cover, so please insure your items for that amount yourself.
            </strong>
          )}
        </p>
      </section>

      {view.editable && (
        <form
          aria-labelledby="add-heading"
          className="space-y-4 border border-white/15 p-5"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await run(
              "item",
              () => (editing ? send(`${base}/items/${editing}`, json("PUT", toBody(draft))) : send(base, json("POST", toBody(draft)))),
              editing ? "Item saved" : "Item added"
            );
            if (ok) {
              setDraft(empty);
              setEditing(null);
            }
          }}
        >
          <h2 id="add-heading" className="font-creative-display text-2xl tracking-wide">{editing ? "Change the item" : "Add an item"}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("name", "Item", { required: true, maxLength: 200 })}
            {field("sku", "SKU or style code (optional)", { maxLength: 100 })}
            {field("size", "Size (optional)", { maxLength: 60 })}
            {field("colour", "Colour (optional)", { maxLength: 60 })}
            {field("quantity", "Quantity", { type: "number", min: 1, max: 100, required: true })}
            {field("value", "Value of each (£)", { type: "number", min: 0, step: "0.01", required: true })}
          </div>
          {field("notes", "Handling notes (optional)", { maxLength: 1000, placeholder: "e.g. steam only, keep folded" })}
          <div className="flex flex-wrap gap-3">
            <button type="submit" className={buttonClass} disabled={busy === "item"}>
              {busy === "item" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {editing ? "Save the item" : "Add the item"}
            </button>
            {editing && (
              <button type="button" className={outlineClass} onClick={() => (setEditing(null), setDraft(empty))}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}

      {view.editable && view.items.length > 0 && (
        <form
          aria-labelledby="sent-heading"
          className="space-y-4 border border-white/15 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            run("sent", () => send(`${base}/sent`, json("POST", { courier: courier || null, tracking, accept_terms: accept })), "Thanks: we’ll let you know when they arrive.");
          }}
        >
          <h2 id="sent-heading" className="font-creative-display text-2xl tracking-wide">{sent ? "Update your tracking" : "I’ve sent them"}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              Courier (optional)
              <input className={inputClass} value={courier} maxLength={100} onChange={(e) => setCourier(e.target.value)} />
            </label>
            <label className="block text-sm">
              Tracking number
              <input className={inputClass} required minLength={3} maxLength={100} value={tracking} onChange={(e) => setTracking(e.target.value)} />
            </label>
          </div>
          <details className="text-sm text-gray-300">
            <summary className="cursor-pointer text-gold">Read the garment terms</summary>
            <p className="mt-2 whitespace-pre-line" data-testid="garment-terms">{view.settings.terms}</p>
          </details>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1" checked={accept} onChange={(e) => setAccept(e.target.checked)} required />
            <span>
              I accept the garment terms. VersaTalent covers up to {gbp(view.settings.liabilityCapPence)} for this booking; I’ll insure anything above that.
            </span>
          </label>
          <button type="submit" className={buttonClass} disabled={busy === "sent"}>
            {busy === "sent" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {sent ? "Update tracking" : "Confirm they’re on the way"}
          </button>
        </form>
      )}

      {!view.editable && !received && (
        <p className="text-sm text-gray-400">This booking’s item list can’t be changed online.</p>
      )}
      {received && <p className="text-sm text-gray-400">We’ve received your items, so the list can’t be changed online. Contact us if something’s wrong.</p>}
      {notice && (
        <p role="status" className="text-sm text-gold">
          {notice}
        </p>
      )}
      {error && <FormError>{error}</FormError>}
    </div>
  );
}
