"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import type { ProductionDay } from "@/lib/db/repositories/creative-days";
import { londonLocalToInstant } from "@/lib/time/london";
import { ChoiceChips, METHOD_LABELS, type CatalogueData, londonDate, londonTime, percentText, poundsText, toBp, toInt, toPence } from "./shared";

export const THEMES = [
  "Streetwear Edition",
  "Luxury Womenswear Edition",
  "Menswear Edition",
  "African Fashion Edition",
  "Beauty and Lifestyle Edition",
  "E-commerce Edition",
  "Bridal and Occasionwear Edition",
];

type DayMethod = "in_person" | "remote";

/** datetime-local value for an instant, in London time (the operational time zone) */
function londonLocal(iso: string | null): string {
  return iso ? `${londonDate(iso)}T${londonTime(iso)}` : "";
}

function initial(day: ProductionDay | null, data: CatalogueData) {
  const photo = data.suppliers.find((s) => s.category === "photographer")?.rates.find((r) => r.status === "active");
  const video = data.suppliers.find((s) => s.category === "videographer")?.rates.find((r) => r.status === "active");
  return {
    title: day?.title ?? "",
    theme: day?.theme ?? "",
    description: day?.publicDescription ?? "",
    notes: day?.internalNotes ?? "",
    locationId: day?.locationId ?? data.locations.find((l) => l.status === "active")?.id ?? "",
    date: day ? londonDate(day.startsAt) : "",
    start: day ? londonTime(day.startsAt) : "09:00",
    end: day ? londonTime(day.endsAt) : "13:00",
    format: day?.format ?? "half_day",
    setup: String(day?.setupMinutes ?? 30),
    changeover: String(day?.changeoverMinutes ?? 15),
    packDown: String(day?.packDownMinutes ?? 30),
    packages: day?.packageIds ?? [],
    methods: (day?.methods ?? ["in_person", "remote"]) as DayMethod[],
    casting: day?.castingPolicy ?? "admin_led",
    capacity: day?.capacity ? String(day.capacity) : "",
    minBookings: day?.minBookings ? String(day.minBookings) : "",
    minRevenue: poundsText(day?.minRevenuePence),
    minMargin: percentText(day?.minMarginBp),
    bookingDeadline: londonLocal(day?.bookingDeadline ?? null),
    publicFrom: londonLocal(day?.publicBookingFrom ?? null),
    paymentDeadline: londonLocal(day?.paymentDeadline ?? null),
    garmentDeadline: londonLocal(day?.garmentDeadline ?? null),
    briefDeadline: londonLocal(day?.briefDeadline ?? null),
    deposit: percentText(day?.depositBp),
    photographer: day ? day.photographerRateId ?? "" : photo?.id ?? "",
    videographer: day ? day.videographerRateId ?? "" : video?.id ?? "",
    studio: poundsText(day?.studioPence),
    equipment: poundsText(day?.equipmentPence ?? 0),
    management: poundsText(day?.managementPence ?? 0),
    shipping: poundsText(day?.shippingPence ?? 0),
    other: poundsText(day?.otherPence ?? 0),
  };
}

/** A London date-time from the form as an instant */
function londonToIso(value: string): string | null {
  if (!value) return null;
  const [d, t] = value.split("T");
  return londonLocalToInstant(d, t.slice(0, 5), { gap: "forward" }).toISOString();
}

export function DayForm({
  day,
  open,
  data,
  onOpenChange,
  onSaved,
}: {
  day: ProductionDay | null;
  open: boolean;
  data: CatalogueData;
  onOpenChange: (o: boolean) => void;
  onSaved: (id: string) => void;
}) {
  const [f, setF] = useState(() => initial(day, data));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof ReturnType<typeof initial>>(k: K, v: ReturnType<typeof initial>[K]) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (open) {
      setF(initial(day, data));
      setError(null);
    }
  }, [open, day, data]);

  // A new day's minimum bookings default from its packages' proposed targets
  const suggestedMinimum = (() => {
    const chosen = data.packages.filter((p) => f.packages.includes(p.id)).map((p) => (f.format === "full_day" ? p.current.minBookingsFullDay : p.current.minBookingsHalfDay));
    const known = chosen.filter((n): n is number => typeof n === "number");
    return known.length ? Math.max(...known) : null;
  })();

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    let json;
    try {
      json = {
        title: f.title,
        theme: f.theme || null,
        public_description: f.description || null,
        internal_notes: f.notes || null,
        location_id: f.locationId || null,
        when: { date: f.date, start: f.start, end: f.end },
        format: f.format,
        setup_minutes: toInt(f.setup, "Setup", { max: 600 }) ?? 0,
        changeover_minutes: toInt(f.changeover, "Changeover", { max: 600 }) ?? 0,
        pack_down_minutes: toInt(f.packDown, "Pack-down", { max: 600 }) ?? 0,
        package_ids: f.packages,
        methods: f.methods,
        casting_policy: f.casting,
        capacity: toInt(f.capacity, "Capacity", { min: 1, max: 100 }),
        min_bookings: toInt(f.minBookings, "Minimum bookings", { min: 1, max: 100 }),
        min_revenue_pence: toPence(f.minRevenue, "Minimum revenue"),
        min_margin_bp: toBp(f.minMargin, "Minimum margin"),
        auto_confirm: false,
        booking_deadline: londonToIso(f.bookingDeadline),
        // Sent only when set or being cleared
        public_booking_from: f.publicFrom ? londonToIso(f.publicFrom) : day?.publicBookingFrom ? null : undefined,
        payment_deadline: londonToIso(f.paymentDeadline),
        garment_deadline: londonToIso(f.garmentDeadline),
        brief_deadline: londonToIso(f.briefDeadline),
        deposit_bp: toBp(f.deposit, "Reservation payment"),
        photographer_rate_id: f.photographer || null,
        videographer_rate_id: f.videographer || null,
        studio_pence: toPence(f.studio, "Studio cost"),
        equipment_pence: toPence(f.equipment, "Equipment") ?? 0,
        management_pence: toPence(f.management, "Production management") ?? 0,
        shipping_pence: toPence(f.shipping, "Shipping") ?? 0,
        other_pence: toPence(f.other, "Other costs") ?? 0,
        margin_override_reason: day?.marginOverrideReason ?? null,
      };
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    setBusy(true);
    try {
      if (day) {
        await api(`/api/admin/creative/days/${day.id}`, { method: "PUT", json });
        onSaved(day.id);
      } else {
        const created = await api<{ id: string }>("/api/admin/creative/days", { method: "POST", json });
        onSaved(created.id);
      }
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const rates = (category: string) =>
    data.suppliers
      .filter((s) => s.category === category)
      .flatMap((s) => s.rates.filter((r) => r.status === "active" || r.id === f.photographer || r.id === f.videographer).map((r) => ({ id: r.id, label: `${s.name}: ${r.label}` })));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{day ? "Edit production day" : "New production day"}</DialogTitle>
          <DialogDescription>
            Times are London time. {day ? "Changing the date or times moves the sessions and every model on the day; it’s refused if a model isn’t free." : "New days are drafts: customers don’t see them until opened and published."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title"><Input value={f.title} onChange={(e) => set("title", e.target.value)} required /></Field>
            <Field label="Theme">
              <Input list="creative-themes" value={f.theme} onChange={(e) => set("theme", e.target.value)} />
              <datalist id="creative-themes">{THEMES.map((t) => <option key={t} value={t} />)}</datalist>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Date"><Input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} required /></Field>
            <Field label="Starts"><Input type="time" value={f.start} onChange={(e) => set("start", e.target.value)} required /></Field>
            <Field label="Ends"><Input type="time" value={f.end} onChange={(e) => set("end", e.target.value)} required /></Field>
            <Field label="Length">
              <select className={selectClass} value={f.format} onChange={(e) => set("format", e.target.value as "half_day" | "full_day")}>
                <option value="half_day">Half day</option>
                <option value="full_day">Full day</option>
              </select>
            </Field>
            <Field label="Setup (min)"><Input inputMode="numeric" value={f.setup} onChange={(e) => set("setup", e.target.value)} /></Field>
            <Field label="Changeover (min)"><Input inputMode="numeric" value={f.changeover} onChange={(e) => set("changeover", e.target.value)} /></Field>
            <Field label="Pack-down (min)"><Input inputMode="numeric" value={f.packDown} onChange={(e) => set("packDown", e.target.value)} /></Field>
            <Field label="Studio">
              <select className={selectClass} value={f.locationId} onChange={(e) => set("locationId", e.target.value)}>
                <option value="">Not set</option>
                {data.locations.map((l) => <option key={l.id} value={l.id}>{l.name}{l.city ? `, ${l.city}` : ""}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Public description"><Textarea rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>

          <fieldset className="space-y-4 rounded-lg border p-4">
            <legend className="px-1 text-sm font-semibold">Bookings</legend>
            <div>
              <p className="mb-2 text-sm font-medium">Packages bookable on the day</p>
              <ChoiceChips
                label="Packages"
                options={data.packages.filter((p) => p.status !== "archived" && !p.current.exclusive).map((p) => ({ value: p.id, label: p.current.name }))}
                value={f.packages}
                onChange={(v) => set("packages", v)}
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-medium">Methods</p>
              <ChoiceChips label="Methods" options={(["in_person", "remote"] as DayMethod[]).map((m) => ({ value: m, label: METHOD_LABELS[m] }))} value={f.methods} onChange={(v) => set("methods", v)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Model casting">
                <select className={selectClass} value={f.casting} onChange={(e) => set("casting", e.target.value as typeof f.casting)}>
                  <option value="admin_led">We cast; customers give preferences</option>
                  <option value="customer_choice">Customers choose from the day’s models</option>
                  <option value="fixed">Fixed models for every session</option>
                </select>
              </Field>
              <Field label="Maximum customers" hint="Empty: one per session"><Input inputMode="numeric" value={f.capacity} onChange={(e) => set("capacity", e.target.value)} /></Field>
              <Field label="Reservation payment (%)" hint="Empty: package or platform default"><Input inputMode="decimal" value={f.deposit} onChange={(e) => set("deposit", e.target.value)} /></Field>
            </div>
          </fieldset>

          <fieldset className="grid gap-4 rounded-lg border p-4 sm:grid-cols-3">
            <legend className="px-1 text-sm font-semibold">Confirmation rules</legend>
            <Field label="Minimum paid bookings" hint={suggestedMinimum ? `Packages suggest ${suggestedMinimum}` : undefined}>
              <Input inputMode="numeric" value={f.minBookings} onChange={(e) => set("minBookings", e.target.value)} />
            </Field>
            <Field label="Minimum revenue (£)"><Input inputMode="decimal" value={f.minRevenue} onChange={(e) => set("minRevenue", e.target.value)} /></Field>
            <Field label="Minimum margin (%)"><Input inputMode="decimal" value={f.minMargin} onChange={(e) => set("minMargin", e.target.value)} /></Field>
            <Field label="Booking deadline"><Input type="datetime-local" value={f.bookingDeadline} onChange={(e) => set("bookingDeadline", e.target.value)} /></Field>
            <Field label="Opens to everyone" hint="Optional. Brand partners can book earlier; leave empty to open at once"><Input type="datetime-local" value={f.publicFrom} onChange={(e) => set("publicFrom", e.target.value)} /></Field>
            <Field label="Payment deadline"><Input type="datetime-local" value={f.paymentDeadline} onChange={(e) => set("paymentDeadline", e.target.value)} /></Field>
            <Field label="Garments due (remote)"><Input type="datetime-local" value={f.garmentDeadline} onChange={(e) => set("garmentDeadline", e.target.value)} /></Field>
            <Field label="Creative briefs due" hint="Leave empty for 7 days before the day"><Input type="datetime-local" value={f.briefDeadline} onChange={(e) => set("briefDeadline", e.target.value)} /></Field>
            <p className="text-xs text-gray-500 sm:col-span-3">A day is never confirmed automatically: an admin confirms it after checking models, studio and suppliers.</p>
          </fieldset>

          <fieldset className="grid gap-4 rounded-lg border p-4 sm:grid-cols-3">
            <legend className="px-1 text-sm font-semibold">Costs (estimates)</legend>
            <Field label="Photographer">
              <select className={selectClass} value={f.photographer} onChange={(e) => set("photographer", e.target.value)}>
                <option value="">None</option>
                {rates("photographer").map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </Field>
            <Field label="Videographer">
              <select className={selectClass} value={f.videographer} onChange={(e) => set("videographer", e.target.value)}>
                <option value="">None</option>
                {rates("videographer").map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </Field>
            <Field label="Studio (£)" hint="Empty: from the studio’s rates"><Input inputMode="decimal" value={f.studio} onChange={(e) => set("studio", e.target.value)} /></Field>
            <Field label="Equipment (£)"><Input inputMode="decimal" value={f.equipment} onChange={(e) => set("equipment", e.target.value)} /></Field>
            <Field label="Production management (£)"><Input inputMode="decimal" value={f.management} onChange={(e) => set("management", e.target.value)} /></Field>
            <Field label="Shipping (£)"><Input inputMode="decimal" value={f.shipping} onChange={(e) => set("shipping", e.target.value)} /></Field>
            <Field label="Other (£)"><Input inputMode="decimal" value={f.other} onChange={(e) => set("other", e.target.value)} /></Field>
          </fieldset>

          <Field label="Internal notes"><Textarea rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{day ? "Save" : "Create day"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
