"use client";

import { useEffect, useState } from "react";
import { Loader2, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import { CheckboxRow, CreativeShell, FeatureOff, ToConfirm, type CatalogueData, gbp, poundsText, toInt, toPence, useCatalogue } from "@/components/creative/admin/shared";

type Location = CatalogueData["locations"][number];
type Supplier = CatalogueData["suppliers"][number];
type Rate = Supplier["rates"][number];

/** A small form dialog: text fields keyed by name, a save that turns them into JSON */
function FormDialog({
  title,
  description,
  open,
  initial,
  fields,
  onOpenChange,
  submit,
}: {
  title: string;
  description?: string;
  open: boolean;
  initial: Record<string, string | boolean>;
  fields: { key: string; label: string; kind?: "text" | "money" | "number" | "long" | "check" | "select"; options?: [string, string][]; hint?: string; required?: boolean }[];
  onOpenChange: (o: boolean) => void;
  submit: (values: Record<string, string | boolean>) => Promise<void>;
}) {
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setValues(initial);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await submit(values);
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
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          {fields.map((f) => {
            const v = values[f.key];
            const set = (x: string | boolean) => setValues((p) => ({ ...p, [f.key]: x }));
            if (f.kind === "check") return <div key={f.key} className="sm:col-span-2"><CheckboxRow checked={v === true} onChange={set} label={f.label} /></div>;
            return (
              <div key={f.key} className={f.kind === "long" ? "sm:col-span-2" : undefined}>
                <Field label={f.label} hint={f.hint}>
                  {f.kind === "long" ? (
                    <Textarea rows={2} value={String(v ?? "")} onChange={(e) => set(e.target.value)} />
                  ) : f.kind === "select" ? (
                    <select className={selectClass} value={String(v ?? "")} onChange={(e) => set(e.target.value)}>
                      {f.options!.map(([ov, ol]) => <option key={ov} value={ov}>{ol}</option>)}
                    </select>
                  ) : (
                    <Input inputMode={f.kind === "money" ? "decimal" : f.kind === "number" ? "numeric" : undefined} value={String(v ?? "")} required={f.required} onChange={(e) => set(e.target.value)} />
                  )}
                </Field>
              </div>
            );
          })}
          {error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}</p>}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const s = (v: string | boolean | undefined) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

const LOCATION_FIELDS = [
  { key: "name", label: "Name", required: true },
  { key: "city", label: "Town or city" },
  { key: "address", label: "Address", kind: "long" as const },
  { key: "contact", label: "Contact", kind: "long" as const },
  { key: "hourly", label: "Hourly (£)", kind: "money" as const },
  { key: "half", label: "Half day (£)", kind: "money" as const },
  { key: "full", label: "Full day (£)", kind: "money" as const },
  { key: "fullMinutes", label: "Full day length (minutes)", kind: "number" as const },
  { key: "equipmentPence", label: "Equipment (£)", kind: "money" as const },
  { key: "capacity", label: "Capacity (people)", kind: "number" as const },
  { key: "equipment", label: "Equipment available", kind: "long" as const },
  { key: "facilities", label: "Facilities", kind: "long" as const },
  { key: "accessibility", label: "Accessibility", kind: "long" as const },
  { key: "bookingTerms", label: "Booking terms", kind: "long" as const },
  { key: "depositTerms", label: "Deposit", kind: "long" as const },
  { key: "cancellationTerms", label: "Cancellation terms", kind: "long" as const },
  { key: "insurance", label: "Insurance requirements", kind: "long" as const },
  { key: "notes", label: "Internal notes", kind: "long" as const },
  { key: "confirmed", label: "Costs confirmed with the studio", kind: "check" as const },
  { key: "status", label: "Status", kind: "select" as const, options: [["active", "Active"], ["archived", "Archived"]] as [string, string][] },
];

function locationInitial(l: Location | null): Record<string, string | boolean> {
  return {
    name: l?.name ?? "", city: l?.city ?? "", address: l?.address ?? "", contact: l?.contact ?? "", hourly: poundsText(l?.hourly_pence),
    half: poundsText(l?.half_day_pence), full: poundsText(l?.full_day_pence), fullMinutes: String(l?.full_day_minutes ?? 480),
    equipmentPence: poundsText(l?.equipment_pence), capacity: l?.capacity ? String(l.capacity) : "", equipment: l?.equipment ?? "",
    facilities: l?.facilities ?? "", accessibility: l?.accessibility ?? "", bookingTerms: l?.booking_terms ?? "", depositTerms: l?.deposit_terms ?? "",
    cancellationTerms: l?.cancellation_terms ?? "", insurance: l?.insurance_requirements ?? "", notes: l?.internal_notes ?? "",
    confirmed: l?.costs_confirmed ?? false, status: l?.status ?? "active",
  };
}

function locationJson(v: Record<string, string | boolean>) {
  return {
    name: String(v.name).trim(), city: s(v.city), address: s(v.address), contact: s(v.contact), hourly_pence: toPence(String(v.hourly), "Hourly"),
    half_day_pence: toPence(String(v.half), "Half day"), full_day_pence: toPence(String(v.full), "Full day"),
    full_day_minutes: toInt(String(v.fullMinutes), "Full day length", { min: 60, max: 1440 }) ?? 480,
    equipment_pence: toPence(String(v.equipmentPence), "Equipment"), capacity: toInt(String(v.capacity), "Capacity", { min: 1, max: 1000 }),
    equipment: s(v.equipment), facilities: s(v.facilities), accessibility: s(v.accessibility), booking_terms: s(v.bookingTerms),
    deposit_terms: s(v.depositTerms), cancellation_terms: s(v.cancellationTerms), insurance_requirements: s(v.insurance),
    costs_confirmed: v.confirmed === true, status: v.status, internal_notes: s(v.notes),
  };
}

const CATEGORY_OPTIONS: [string, string][] = [
  ["photographer", "Photographer"], ["videographer", "Videographer"], ["makeup", "Makeup artist"], ["hair", "Hairstylist"],
  ["stylist", "Fashion stylist"], ["studio", "Studio"], ["other", "Other"],
];

const SUPPLIER_FIELDS = [
  { key: "name", label: "Name", required: true },
  { key: "category", label: "Service", kind: "select" as const, options: CATEGORY_OPTIONS },
  { key: "contactName", label: "Contact name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "vat", label: "VAT registered", kind: "select" as const, options: [["", "Not known"], ["yes", "Yes"], ["no", "No"]] as [string, string][] },
  { key: "turnaround", label: "Delivery times", kind: "long" as const },
  { key: "paymentTerms", label: "Payment terms", kind: "long" as const },
  { key: "cancellationTerms", label: "Cancellation terms", kind: "long" as const },
  { key: "insurance", label: "Insurance", kind: "long" as const },
  { key: "notes", label: "Internal notes", kind: "long" as const },
  { key: "status", label: "Status", kind: "select" as const, options: [["active", "Active"], ["archived", "Archived"]] as [string, string][] },
];

const RATE_FIELDS = [
  { key: "label", label: "Name", required: true, hint: "e.g. Four hours" },
  { key: "minutes", label: "Length (minutes)", kind: "number" as const },
  { key: "base", label: "Price (£)", kind: "money" as const },
  { key: "photos", label: "Edited photos included", kind: "number" as const },
  { key: "videos", label: "Videos included", kind: "number" as const },
  { key: "extraPhoto", label: "Each extra photo (£)", kind: "money" as const },
  { key: "extraVideo", label: "Each extra video (£)", kind: "money" as const, hint: "Empty: not agreed yet" },
  { key: "landscape", label: "Landscape edit (£)", kind: "money" as const },
  { key: "confirmed", label: "Confirmed with the supplier", kind: "check" as const },
  { key: "status", label: "Status", kind: "select" as const, options: [["active", "Active"], ["archived", "Archived"]] as [string, string][] },
];

export default function CreativePlacesPage() {
  const { data, error, off, reload } = useCatalogue();
  const [location, setLocation] = useState<{ open: boolean; item: Location | null }>({ open: false, item: null });
  const [supplier, setSupplier] = useState<{ open: boolean; item: Supplier | null }>({ open: false, item: null });
  const [rate, setRate] = useState<{ open: boolean; supplier: Supplier | null; item: Rate | null }>({ open: false, supplier: null, item: null });

  return (
    <CreativeShell title="Studios & suppliers" subtitle="Costs here feed production-day costing. Estimates show as “to confirm”.">
      {off && <FeatureOff />}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!data && !off && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {data && (
        <div className="grid gap-8 lg:grid-cols-2">
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Studios and locations</h2>
              <Button size="sm" onClick={() => setLocation({ open: true, item: null })}><Plus className="mr-1 h-4 w-4" />Add</Button>
            </div>
            <div className="space-y-3">
              {data.locations.map((l) => (
                <div key={l.id} className="rounded-lg border bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium">{l.name}{l.city ? `, ${l.city}` : ""} {l.status === "archived" && <span className="text-xs text-gray-500">(archived)</span>}</div>
                      <div className="mt-1 text-sm text-gray-600">
                        Full day {gbp(l.full_day_pence)} ({l.full_day_minutes / 60} h) · Half day {gbp(l.half_day_pence)} · Hourly {gbp(l.hourly_pence)}{" "}
                        {!l.costs_confirmed && <ToConfirm />}
                      </div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => setLocation({ open: true, item: l })} aria-label={`Edit ${l.name}`}><Pencil className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Suppliers</h2>
              <Button size="sm" onClick={() => setSupplier({ open: true, item: null })}><Plus className="mr-1 h-4 w-4" />Add</Button>
            </div>
            <div className="space-y-3">
              {data.suppliers.map((sup) => (
                <div key={sup.id} className="rounded-lg border bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium">{sup.name} <span className="text-xs text-gray-500">{CATEGORY_OPTIONS.find(([v]) => v === sup.category)?.[1]}</span></div>
                      {sup.turnaround && <div className="text-xs text-gray-500">{sup.turnaround}</div>}
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => setRate({ open: true, supplier: sup, item: null })}><Plus className="mr-1 h-3.5 w-3.5" />Rate</Button>
                      <Button size="sm" variant="outline" onClick={() => setSupplier({ open: true, item: sup })} aria-label={`Edit ${sup.name}`}><Pencil className="h-3.5 w-3.5" /></Button>
                    </div>
                  </div>
                  <ul className="mt-2 divide-y text-sm">
                    {sup.rates.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                        <span>
                          {r.label}: <strong>{gbp(r.base_pence)}</strong>
                          {r.included_photos > 0 && ` · ${r.included_photos} photos`}
                          {r.included_videos > 0 && ` · ${r.included_videos} videos`}
                          {r.extra_photo_pence != null && ` · extra photo ${gbp(r.extra_photo_pence)}`}
                          {sup.category === "videographer" && (r.extra_video_pence != null ? ` · extra video ${gbp(r.extra_video_pence)}` : " · extra video not agreed")}
                          {r.landscape_edit_pence != null && ` · landscape ${gbp(r.landscape_edit_pence)}`} {!r.confirmed && <ToConfirm />}
                          {r.status === "archived" && <span className="text-xs text-gray-500"> (archived)</span>}
                        </span>
                        <Button size="sm" variant="ghost" onClick={() => setRate({ open: true, supplier: sup, item: r })} aria-label={`Edit rate ${r.label}`}><Pencil className="h-3.5 w-3.5" /></Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      <FormDialog
        title={location.item ? `Edit ${location.item.name}` : "New studio or location"}
        open={location.open}
        initial={locationInitial(location.item)}
        fields={LOCATION_FIELDS}
        onOpenChange={(o) => setLocation((p) => ({ ...p, open: o }))}
        submit={async (v) => {
          await api(location.item ? `/api/admin/creative/locations/${location.item.id}` : "/api/admin/creative/locations", { method: location.item ? "PUT" : "POST", json: locationJson(v) });
          await reload();
        }}
      />
      <FormDialog
        title={supplier.item ? `Edit ${supplier.item.name}` : "New supplier"}
        description="Contact details are for the team only."
        open={supplier.open}
        initial={{
          name: supplier.item?.name ?? "", category: supplier.item?.category ?? "photographer", contactName: supplier.item?.contact_name ?? "",
          email: supplier.item?.email ?? "", phone: supplier.item?.phone ?? "", vat: supplier.item?.vat_registered == null ? "" : supplier.item.vat_registered ? "yes" : "no",
          turnaround: supplier.item?.turnaround ?? "", paymentTerms: supplier.item?.payment_terms ?? "", cancellationTerms: supplier.item?.cancellation_terms ?? "",
          insurance: supplier.item?.insurance ?? "", notes: supplier.item?.internal_notes ?? "", status: supplier.item?.status ?? "active",
        }}
        fields={SUPPLIER_FIELDS}
        onOpenChange={(o) => setSupplier((p) => ({ ...p, open: o }))}
        submit={async (v) => {
          const json = {
            name: String(v.name).trim(), category: v.category, contact_name: s(v.contactName), email: s(v.email), phone: s(v.phone),
            vat_registered: v.vat === "" ? null : v.vat === "yes", turnaround: s(v.turnaround), payment_terms: s(v.paymentTerms),
            cancellation_terms: s(v.cancellationTerms), insurance: s(v.insurance), status: v.status, internal_notes: s(v.notes),
          };
          await api(supplier.item ? `/api/admin/creative/suppliers/${supplier.item.id}` : "/api/admin/creative/suppliers", { method: supplier.item ? "PUT" : "POST", json });
          await reload();
        }}
      />
      <FormDialog
        title={rate.item ? `Edit rate: ${rate.item.label}` : `New rate for ${rate.supplier?.name ?? ""}`}
        open={rate.open}
        initial={{
          label: rate.item?.label ?? "", minutes: String(rate.item?.minutes ?? 240), base: poundsText(rate.item?.base_pence),
          photos: String(rate.item?.included_photos ?? 0), videos: String(rate.item?.included_videos ?? 0), extraPhoto: poundsText(rate.item?.extra_photo_pence),
          extraVideo: poundsText(rate.item?.extra_video_pence), landscape: poundsText(rate.item?.landscape_edit_pence), confirmed: rate.item?.confirmed ?? false,
          status: rate.item?.status ?? "active",
        }}
        fields={RATE_FIELDS}
        onOpenChange={(o) => setRate((p) => ({ ...p, open: o }))}
        submit={async (v) => {
          const base = toPence(String(v.base), "Price");
          if (base === null) throw new Error("Price: enter the price");
          const json = {
            label: String(v.label).trim(), minutes: toInt(String(v.minutes), "Length", { min: 15, max: 1440 }) ?? 240, base_pence: base,
            included_photos: toInt(String(v.photos), "Photos") ?? 0, included_videos: toInt(String(v.videos), "Videos") ?? 0,
            extra_photo_pence: toPence(String(v.extraPhoto), "Extra photo"), extra_video_pence: toPence(String(v.extraVideo), "Extra video"),
            landscape_edit_pence: toPence(String(v.landscape), "Landscape edit"), confirmed: v.confirmed === true, status: v.status,
          };
          const sup = rate.supplier!;
          await api(rate.item ? `/api/admin/creative/suppliers/${sup.id}/rates/${rate.item.id}` : `/api/admin/creative/suppliers/${sup.id}/rates`, {
            method: rate.item ? "PUT" : "POST",
            json,
          });
          await reload();
        }}
      />
    </CreativeShell>
  );
}
