"use client";

import { ImageUpload } from "@/components/admin/ImageUpload";
import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import {
  CheckboxRow,
  ChoiceChips,
  CreativeShell,
  FeatureOff,
  METHOD_LABELS,
  Pill,
  type CatalogueData,
  gbp,
  poundsText,
  toInt,
  toPence,
  useCatalogue,
} from "@/components/creative/admin/shared";

type Addon = CatalogueData["addons"][number];
type Method = "in_person" | "remote" | "private";

const PRICING_LABELS: Record<string, string> = { fixed: "Fixed price", per_unit: "Per unit", from: "From (approved per booking)", quote: "On quotation" };

function AddonDialog({ addon, open, data, onOpenChange, onSaved }: { addon: Addon | null; open: boolean; data: CatalogueData; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const empty = {
    slug: "", name: "", description: "", pricing: "fixed", price: "", cost: "", confirmed: false, max: "1", packages: [] as string[],
    methods: ["in_person", "remote", "private"] as Method[], minutes: "0", photos: "0", videos: "0", landscape: "0", approval: false,
    status: "active", image: "", order: "0",
  };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof empty>(k: K, v: (typeof empty)[K]) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    setError(null);
    setF(
      addon
        ? {
            slug: addon.slug, name: addon.name, description: addon.description ?? "", pricing: addon.pricing, price: poundsText(addon.pricePence),
            cost: poundsText(addon.supplierCostPence), confirmed: addon.costConfirmed, max: String(addon.maxQuantity), packages: addon.packageIds,
            methods: addon.methods as Method[], minutes: String(addon.extraMinutes), photos: String(addon.extraPhotos), videos: String(addon.extraVideos),
            landscape: String(addon.landscapeEdits), approval: addon.needsApproval, status: addon.status, image: addon.imageUrl ?? "", order: String(addon.displayOrder),
          }
        : empty
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addon, open]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    let json;
    try {
      json = {
        slug: f.slug, name: f.name, description: f.description || null, pricing: f.pricing, price_pence: toPence(f.price, "Price"),
        supplier_cost_pence: toPence(f.cost, "Supplier cost"), cost_confirmed: f.confirmed, max_quantity: toInt(f.max, "Maximum", { min: 1, max: 100 }) ?? 1,
        package_ids: f.packages, methods: f.methods, extra_minutes: toInt(f.minutes, "Extra time", { max: 600 }) ?? 0,
        extra_photos: toInt(f.photos, "Extra photos", { max: 1000 }) ?? 0, extra_videos: toInt(f.videos, "Extra videos", { max: 100 }) ?? 0,
        landscape_edits: toInt(f.landscape, "Landscape edits", { max: 100 }) ?? 0, needs_approval: f.approval, status: f.status,
        image_url: f.image || null, display_order: toInt(f.order, "Order", { max: 10000 }) ?? 0,
      };
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    setBusy(true);
    try {
      await api(addon ? `/api/admin/creative/addons/${addon.id}` : "/api/admin/creative/addons", { method: addon ? "PUT" : "POST", json });
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{addon ? `Edit ${addon.name}` : "New add-on"}</DialogTitle>
          <DialogDescription>Add-ons on quotation, or with unconfirmed costs, are never sold automatically: an admin approves them per booking.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={f.name} onChange={(e) => set("name", e.target.value)} required /></Field>
            <Field label="Web address" hint="Lower-case, dashes"><Input value={f.slug} onChange={(e) => set("slug", e.target.value)} required /></Field>
          </div>
          <Field label="Description"><Textarea rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Pricing">
              <select className={selectClass} value={f.pricing} onChange={(e) => set("pricing", e.target.value)}>
                {Object.entries(PRICING_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Price (£)"><Input inputMode="decimal" value={f.price} onChange={(e) => set("price", e.target.value)} /></Field>
            <Field label="Supplier cost (£)"><Input inputMode="decimal" value={f.cost} onChange={(e) => set("cost", e.target.value)} /></Field>
            <Field label="Maximum quantity"><Input inputMode="numeric" value={f.max} onChange={(e) => set("max", e.target.value)} /></Field>
            <Field label="Extra production time (min)"><Input inputMode="numeric" value={f.minutes} onChange={(e) => set("minutes", e.target.value)} /></Field>
            <Field label="Order"><Input inputMode="numeric" value={f.order} onChange={(e) => set("order", e.target.value)} /></Field>
            <Field label="Adds edited photos"><Input inputMode="numeric" value={f.photos} onChange={(e) => set("photos", e.target.value)} /></Field>
            <Field label="Adds edited videos"><Input inputMode="numeric" value={f.videos} onChange={(e) => set("videos", e.target.value)} /></Field>
            <Field label="Adds landscape edits"><Input inputMode="numeric" value={f.landscape} onChange={(e) => set("landscape", e.target.value)} /></Field>
          </div>
          <div className="space-y-2">
            <CheckboxRow checked={f.confirmed} onChange={(v) => set("confirmed", v)} label="Supplier cost confirmed" />
            <CheckboxRow checked={f.approval} onChange={(v) => set("approval", v)} label="Needs approval before it’s sold" />
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Methods</p>
            <ChoiceChips label="Methods" options={(["in_person", "remote", "private"] as Method[]).map((m) => ({ value: m, label: METHOD_LABELS[m] }))} value={f.methods} onChange={(v) => set("methods", v)} />
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Packages</p>
            <p className="mb-2 text-xs text-gray-500">None selected: every package.</p>
            <ChoiceChips label="Packages" options={data.packages.map((p) => ({ value: p.id, label: p.current.name }))} value={f.packages} onChange={(v) => set("packages", v)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Status">
              <select className={selectClass} value={f.status} onChange={(e) => set("status", e.target.value)}>
                <option value="active">Available</option>
                <option value="hidden">Hidden</option>
                <option value="archived">Archived</option>
              </select>
            </Field>
            <Field label="Image"><ImageUpload type="portfolio" value={f.image} onChange={(url) => set("image", url)} /></Field>
          </div>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function CreativeAddonsPage() {
  const { data, error, off, reload } = useCatalogue();
  const [editing, setEditing] = useState<Addon | null>(null);
  const [open, setOpen] = useState(false);

  return (
    <CreativeShell
      title="Add-ons"
      subtitle="Extra services. Warnings show when a price is below the supplier cost or the target margin."
      actions={data && <Button onClick={() => { setEditing(null); setOpen(true); }}><Plus className="mr-2 h-4 w-4" /> New add-on</Button>}
    >
      {off && <FeatureOff />}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!data && !off && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {data && (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr><th className="p-3">Add-on</th><th className="p-3">Price</th><th className="p-3">Supplier cost</th><th className="p-3">Status</th><th className="p-3" /></tr>
            </thead>
            <tbody>
              {data.addons.map((a) => (
                <tr key={a.id} className="border-t" data-testid={`addon-${a.slug}`}>
                  <td className="p-3">
                    <div className="font-medium">{a.name}</div>
                    {a.warning && <div className="mt-0.5 flex items-center gap-1 text-xs text-amber-700"><AlertTriangle className="h-3 w-3" />{a.warning}</div>}
                  </td>
                  <td className="p-3">{a.pricing === "quote" ? "On quotation" : `${a.pricing === "from" ? "From " : ""}${gbp(a.pricePence)}`}</td>
                  <td className="p-3">{gbp(a.supplierCostPence)} {a.supplierCostPence !== null && !a.costConfirmed && <Pill className="bg-amber-50 text-amber-800">to confirm</Pill>}</td>
                  <td className="p-3">{a.status === "active" ? (a.needsApproval ? "Needs approval" : "Available") : a.status}</td>
                  <td className="p-3 text-right"><Button size="sm" variant="outline" onClick={() => { setEditing(a); setOpen(true); }}><Pencil className="mr-1 h-3.5 w-3.5" />Edit</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <AddonDialog addon={editing} open={open} data={data} onOpenChange={setOpen} onSaved={reload} />}
    </CreativeShell>
  );
}
