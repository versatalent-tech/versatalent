"use client";

import { ImageUpload } from "@/components/admin/ImageUpload";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, api, errorMessage, selectClass } from "@/components/crm/shared";
import type { CreativeAddon, CreativePackage } from "@/lib/db/repositories/creative-catalogue";
import { CheckboxRow, ChoiceChips, METHOD_LABELS, percentText, poundsText, toBp, toInt, toPence } from "./shared";

type Method = "in_person" | "remote" | "private";

const blank = {
  slug: "",
  name: "",
  summary: "",
  description: "",
  pricing: "fixed" as "fixed" | "from",
  price: "",
  promoPrice: "",
  promoStarts: "",
  promoEnds: "",
  models: "1",
  minutes: "",
  outfits: "",
  photos: "0",
  videos: "0",
  film: false,
  direction: false,
  consultation: false,
  studio: true,
  exclusive: false,
  licence: "",
  deliveryDays: "",
  methods: ["in_person", "remote"] as Method[],
  deposit: "",
  vat: "not_registered" as "not_registered" | "standard",
  minMargin: "",
  minHalf: "",
  minFull: "",
  inclusions: "",
  addonIds: [] as string[],
  image: "",
  visibility: "public" as "public" | "unlisted",
};

/** An instant as a datetime-local value, in the browser's own time zone (what the input shows and returns) */
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

/** Create a package, or save an edit as a new version */
export function PackageEditor({
  pkg,
  open,
  addons,
  onOpenChange,
  onSaved,
}: {
  pkg: CreativePackage | null;
  open: boolean;
  addons: CreativeAddon[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setF((prev) => ({ ...prev, [k]: v }));

  useEffect(() => {
    setError(null);
    if (!pkg) {
      setF(blank);
      return;
    }
    const c = pkg.current;
    setF({
      slug: pkg.slug,
      name: c.name,
      summary: c.summary ?? "",
      description: c.description ?? "",
      pricing: c.pricing,
      price: poundsText(c.pricePence),
      promoPrice: poundsText(c.promoPricePence),
      promoStarts: toLocalInput(c.promoStartsAt),
      promoEnds: toLocalInput(c.promoEndsAt),
      models: String(c.modelCount),
      minutes: c.sessionMinutes ? String(c.sessionMinutes) : "",
      outfits: c.outfits !== null ? String(c.outfits) : "",
      photos: String(c.photos),
      videos: String(c.videos),
      film: c.campaignFilm,
      direction: c.creativeDirection,
      consultation: c.consultation,
      studio: c.studioIncluded,
      exclusive: c.exclusive,
      licence: c.licence ?? "",
      deliveryDays: c.deliveryDays ? String(c.deliveryDays) : "",
      methods: c.methods as Method[],
      deposit: percentText(c.depositBp),
      vat: c.vatTreatment,
      minMargin: percentText(c.minMarginBp),
      minHalf: c.minBookingsHalfDay ? String(c.minBookingsHalfDay) : "",
      minFull: c.minBookingsFullDay ? String(c.minBookingsFullDay) : "",
      inclusions: c.inclusions.join("\n"),
      addonIds: c.addonIds,
      image: c.imageUrl ?? "",
      visibility: c.visibility,
    });
  }, [pkg, open]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    let version;
    try {
      const price = toPence(f.price, "Price");
      if (price === null) throw new Error("Price: enter the price (for quoted packages, the starting price)");
      version = {
        name: f.name,
        summary: f.summary || null,
        description: f.description || null,
        pricing: f.pricing,
        price_pence: price,
        promo_price_pence: toPence(f.promoPrice, "Promotional price"),
        promo_starts_at: f.promoStarts ? new Date(f.promoStarts).toISOString() : null,
        promo_ends_at: f.promoEnds ? new Date(f.promoEnds).toISOString() : null,
        model_count: toInt(f.models, "Models", { max: 20 }) ?? 0,
        session_minutes: toInt(f.minutes, "Session length", { min: 10, max: 1440 }),
        outfits: toInt(f.outfits, "Outfits", { max: 100 }),
        photos: toInt(f.photos, "Photos") ?? 0,
        videos: toInt(f.videos, "Videos") ?? 0,
        campaign_film: f.film,
        creative_direction: f.direction,
        consultation: f.consultation,
        studio_included: f.studio,
        exclusive: f.exclusive,
        licence: f.licence || null,
        delivery_days: toInt(f.deliveryDays, "Delivery", { min: 1, max: 365 }),
        methods: f.methods,
        deposit_bp: toBp(f.deposit, "Reservation payment"),
        vat_treatment: f.vat,
        min_margin_bp: toBp(f.minMargin, "Minimum margin"),
        min_bookings_half_day: toInt(f.minHalf, "Half-day minimum", { min: 1, max: 100 }),
        min_bookings_full_day: toInt(f.minFull, "Full-day minimum", { min: 1, max: 100 }),
        inclusions: f.inclusions.split("\n").map((l) => l.trim()).filter(Boolean),
        addon_ids: f.addonIds,
        image_url: f.image || null,
        visibility: f.visibility,
      };
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    setBusy(true);
    try {
      if (pkg) await api(`/api/admin/creative/packages/${pkg.id}`, { method: "PUT", json: version });
      else await api("/api/admin/creative/packages", { method: "POST", json: { slug: f.slug, version } });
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
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{pkg ? `Edit ${pkg.current.name}` : "New package"}</DialogTitle>
          <DialogDescription>
            {pkg
              ? `Saving creates version ${pkg.versionCount + 1}. Bookings already made keep the version they were made with.`
              : "New packages start as drafts. Publish them from the list when ready."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name">
              <Input value={f.name} onChange={(e) => set("name", e.target.value)} required />
            </Field>
            {!pkg && (
              <Field label="Web address" hint="Lower-case, e.g. vt-social">
                <Input value={f.slug} onChange={(e) => set("slug", e.target.value)} required />
              </Field>
            )}
          </div>
          <Field label="Short summary">
            <Input value={f.summary} onChange={(e) => set("summary", e.target.value)} />
          </Field>
          <Field label="Description">
            <Textarea value={f.description} onChange={(e) => set("description", e.target.value)} rows={3} />
          </Field>

          <fieldset className="grid gap-4 rounded-lg border p-4 sm:grid-cols-3">
            <legend className="px-1 text-sm font-semibold">Price</legend>
            <Field label="Pricing">
              <select className={selectClass} value={f.pricing} onChange={(e) => set("pricing", e.target.value as "fixed" | "from")}>
                <option value="fixed">Fixed price</option>
                <option value="from">From (quoted individually)</option>
              </select>
            </Field>
            <Field label="Price (£)">
              <Input inputMode="decimal" value={f.price} onChange={(e) => set("price", e.target.value)} required />
            </Field>
            <Field label="Reservation payment (%)" hint="Empty: platform default">
              <Input inputMode="decimal" value={f.deposit} onChange={(e) => set("deposit", e.target.value)} />
            </Field>
            <Field label="Promotional price (£)">
              <Input inputMode="decimal" value={f.promoPrice} onChange={(e) => set("promoPrice", e.target.value)} />
            </Field>
            <Field label="Promotion starts">
              <Input type="datetime-local" value={f.promoStarts} onChange={(e) => set("promoStarts", e.target.value)} />
            </Field>
            <Field label="Promotion ends">
              <Input type="datetime-local" value={f.promoEnds} onChange={(e) => set("promoEnds", e.target.value)} />
            </Field>
            <Field label="VAT">
              <select className={selectClass} value={f.vat} onChange={(e) => set("vat", e.target.value as "not_registered" | "standard")}>
                <option value="not_registered">Not VAT registered (no VAT)</option>
                <option value="standard">Standard rate, once registered</option>
              </select>
            </Field>
            <Field label="Minimum margin (%)" hint="Empty: platform target">
              <Input inputMode="decimal" value={f.minMargin} onChange={(e) => set("minMargin", e.target.value)} />
            </Field>
          </fieldset>

          <fieldset className="grid gap-4 rounded-lg border p-4 sm:grid-cols-4">
            <legend className="px-1 text-sm font-semibold">What’s included</legend>
            <Field label="Models">
              <Input inputMode="numeric" value={f.models} onChange={(e) => set("models", e.target.value)} />
            </Field>
            <Field label="Session (minutes)">
              <Input inputMode="numeric" value={f.minutes} onChange={(e) => set("minutes", e.target.value)} />
            </Field>
            <Field label="Outfits">
              <Input inputMode="numeric" value={f.outfits} onChange={(e) => set("outfits", e.target.value)} />
            </Field>
            <Field label="Delivery (days)">
              <Input inputMode="numeric" value={f.deliveryDays} onChange={(e) => set("deliveryDays", e.target.value)} />
            </Field>
            <Field label="Edited photos">
              <Input inputMode="numeric" value={f.photos} onChange={(e) => set("photos", e.target.value)} />
            </Field>
            <Field label="Edited videos">
              <Input inputMode="numeric" value={f.videos} onChange={(e) => set("videos", e.target.value)} />
            </Field>
            <div className="space-y-2 sm:col-span-2">
              <CheckboxRow checked={f.studio} onChange={(v) => set("studio", v)} label="Studio included" />
              <CheckboxRow checked={f.direction} onChange={(v) => set("direction", v)} label="Creative direction" />
              <CheckboxRow checked={f.consultation} onChange={(v) => set("consultation", v)} label="Pre-production consultation" />
              <CheckboxRow checked={f.film} onChange={(v) => set("film", v)} label="Campaign film" />
              <CheckboxRow checked={f.exclusive} onChange={(v) => set("exclusive", v)} label="Exclusive (private) production" />
            </div>
            <div className="sm:col-span-4">
              <Field label="Listed inclusions" hint="One per line, shown to customers">
                <Textarea value={f.inclusions} onChange={(e) => set("inclusions", e.target.value)} rows={5} />
              </Field>
            </div>
            <div className="sm:col-span-4">
              <Field label="Usage licence">
                <Input value={f.licence} onChange={(e) => set("licence", e.target.value)} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="space-y-4 rounded-lg border p-4">
            <legend className="px-1 text-sm font-semibold">Booking</legend>
            <div>
              <p className="mb-2 text-sm font-medium">Production methods</p>
              <ChoiceChips
                label="Production methods"
                options={(["in_person", "remote", "private"] as Method[]).map((m) => ({ value: m, label: METHOD_LABELS[m] }))}
                value={f.methods}
                onChange={(v) => set("methods", v)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Minimum paid bookings, half day" hint="Proposed default for new days">
                <Input inputMode="numeric" value={f.minHalf} onChange={(e) => set("minHalf", e.target.value)} />
              </Field>
              <Field label="Minimum paid bookings, full day">
                <Input inputMode="numeric" value={f.minFull} onChange={(e) => set("minFull", e.target.value)} />
              </Field>
              <Field label="Visibility">
                <select className={selectClass} value={f.visibility} onChange={(e) => set("visibility", e.target.value as "public" | "unlisted")}>
                  <option value="public">Listed on the site</option>
                  <option value="unlisted">Unlisted (link only)</option>
                </select>
              </Field>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium">Add-ons offered</p>
              <p className="mb-2 text-xs text-gray-500">None selected: every add-on that allows this package.</p>
              <ChoiceChips
                label="Add-ons offered"
                options={addons.filter((a) => a.status !== "archived").map((a) => ({ value: a.id, label: a.name }))}
                value={f.addonIds}
                onChange={(v) => set("addonIds", v)}
              />
            </div>
            <Field label="Image">
              <ImageUpload type="portfolio" value={f.image} onChange={(url) => set("image", url)} />
            </Field>
          </fieldset>

          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {pkg ? "Save as new version" : "Create package"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
