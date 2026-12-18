"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Pencil } from "lucide-react";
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
  Pill,
  type CatalogueData,
  gbp,
  pct,
  percentText,
  poundsText,
  toBp,
  toPence,
  useCatalogue,
} from "@/components/creative/admin/shared";
import { CREATIVE_MEASUREMENTS } from "@/lib/creative/talent-profile";

type Model = CatalogueData["models"][number];

function ProfileDialog({ model, data, onClose, onSaved }: { model: Model | null; data: CatalogueData; onClose: () => void; onSaved: () => void }) {
  const p = model?.profile;
  // The talent profile's values, shown greyed in blank fields and used when they stay blank
  const inherit = model?.fromTalent;
  const [eligible, setEligible] = useState(false);
  const [featured, setFeatured] = useState(false);
  const [categories, setCategories] = useState("");
  const [measure, setMeasure] = useState<Record<string, string>>({});
  const [experience, setExperience] = useState("");
  const [bio, setBio] = useState("");
  const [portfolio, setPortfolio] = useState("");
  const [hourly, setHourly] = useState("");
  const [half, setHalf] = useState("");
  const [full, setFull] = useState("");
  const [overtime, setOvertime] = useState("");
  const [commission, setCommission] = useState("");
  const [usagePolicy, setUsagePolicy] = useState("uncommissioned");
  const [usage, setUsage] = useState("");
  const [direct, setDirect] = useState(false);
  const [location, setLocation] = useState("");
  const [travel, setTravel] = useState("");
  const [packages, setPackages] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setEligible(p?.eligible ?? false);
    setFeatured(p?.featured ?? false);
    setCategories((p?.categories ?? []).join(", "));
    setMeasure((p?.measurements as Record<string, string>) ?? {});
    setExperience(p?.experience ?? "");
    setBio(p?.public_bio ?? "");
    setPortfolio((p?.portfolio_urls ?? []).join("\n"));
    setHourly(poundsText(p?.hourly_pence));
    setHalf(poundsText(p?.half_day_pence));
    setFull(poundsText(p?.full_day_pence));
    setOvertime(poundsText(p?.overtime_hourly_pence));
    setCommission(percentText(p?.commission_bp));
    setUsagePolicy(p?.usage_policy ?? "uncommissioned");
    setUsage(poundsText(p?.usage_pence));
    setDirect(p?.direct_engagement ?? false);
    setLocation(p?.base_location ?? "");
    setTravel(p?.travel_notes ?? "");
    setPackages(p?.package_ids ?? []);
    setNotes(p?.internal_notes ?? "");
  }, [model, p]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!model) return;
    setError(null);
    let json;
    try {
      json = {
        eligible,
        categories: categories.split(",").map((c) => c.trim()).filter(Boolean),
        measurements: Object.fromEntries(Object.entries(measure).filter(([, v]) => v.trim() !== "")),
        experience: experience || null,
        public_bio: bio || null,
        portfolio_urls: portfolio.split("\n").map((l) => l.trim()).filter(Boolean),
        hourly_pence: toPence(hourly, "Hourly rate"),
        half_day_pence: toPence(half, "Half-day rate"),
        full_day_pence: toPence(full, "Full-day rate"),
        overtime_hourly_pence: toPence(overtime, "Overtime rate"),
        commission_bp: toBp(commission, "Commission"),
        usage_policy: usagePolicy,
        usage_pence: toPence(usage, "Usage payment"),
        direct_engagement: direct,
        base_location: location || null,
        travel_notes: travel || null,
        package_ids: packages,
        internal_notes: notes || null,
        featured: eligible && featured,
        display_order: p?.display_order ?? 0,
      };
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    setBusy(true);
    try {
      await api(`/api/admin/creative/models/${model.talentId}`, { method: "PUT", json });
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!model} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{model?.name}: Creative profile</DialogTitle>
          <DialogDescription>
            Customers see the name, photo, categories, measurements and public bio. Rates, commission, notes and contact details are never shown to them.
            Rate changes apply to days they’re added to from now on. Greyed values come from the talent profile and stay in step with it; type over one to use a different value in Creative only.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          {model && !model.isModel && (
            <p role="note" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {model.name} isn’t a model, so customers don’t see them in Creative. Switch this off and save; to use them as a model, change their industry to Modelling first.
            </p>
          )}
          <CheckboxRow checked={eligible} onChange={setEligible} label="Available for Creative productions" />
          {eligible && <CheckboxRow checked={featured} onChange={setFeatured} label="Feature on the Creative landing page" />}
          <Field label="Modelling categories" hint="Comma separated, e.g. Womenswear, Streetwear, Beauty">
            <Input value={categories} onChange={(e) => setCategories(e.target.value)} />
          </Field>
          <fieldset className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
            <legend className="px-1 text-sm font-semibold">Measurements</legend>
            {CREATIVE_MEASUREMENTS.map((m) => (
              <Field key={m} label={m}>
                <Input
                  value={measure[m] ?? ""}
                  placeholder={inherit?.measurements[m] ?? ""}
                  onChange={(e) => setMeasure((prev) => ({ ...prev, [m]: e.target.value }))}
                />
              </Field>
            ))}
          </fieldset>
          <Field label="Public bio" hint={inherit?.bio ? "Empty: the talent profile’s bio (shown greyed)." : undefined}>
            <Textarea rows={3} value={bio} placeholder={inherit?.bio ?? ""} onChange={(e) => setBio(e.target.value)} />
          </Field>
          <Field label="Relevant experience"><Textarea rows={2} value={experience} onChange={(e) => setExperience(e.target.value)} /></Field>
          <Field
            label="Portfolio images"
            hint={`One https:// link or site path per line. Empty: the talent profile’s photos (${inherit?.portfolio.length ?? 0}).`}
          >
            <Textarea rows={3} value={portfolio} placeholder={inherit?.portfolio.join("\n") ?? ""} onChange={(e) => setPortfolio(e.target.value)} />
          </Field>
          <fieldset className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
            <legend className="px-1 text-sm font-semibold">Pay (internal)</legend>
            <Field label="Hourly (£)" hint={`Empty: ${gbp(data.defaults.hourlyPence)}`}><Input inputMode="decimal" value={hourly} onChange={(e) => setHourly(e.target.value)} /></Field>
            <Field label="Half day (£)"><Input inputMode="decimal" value={half} onChange={(e) => setHalf(e.target.value)} /></Field>
            <Field label="Full day (£)"><Input inputMode="decimal" value={full} onChange={(e) => setFull(e.target.value)} /></Field>
            <Field label="Overtime hourly (£)"><Input inputMode="decimal" value={overtime} onChange={(e) => setOvertime(e.target.value)} /></Field>
            <Field label="Agency commission (%)" hint={`Empty: ${pct(data.defaults.commissionBp)}`}><Input inputMode="decimal" value={commission} onChange={(e) => setCommission(e.target.value)} /></Field>
            <Field label="Usage payment (£)" hint={`Empty: ${gbp(data.defaults.usagePence)} per brand`}><Input inputMode="decimal" value={usage} onChange={(e) => setUsage(e.target.value)} /></Field>
            <Field label="Usage payment">
              <select className={selectClass} value={usagePolicy} onChange={(e) => setUsagePolicy(e.target.value)}>
                <option value="uncommissioned">Per brand, no commission</option>
                <option value="commissioned">Per brand, commission taken</option>
                <option value="negotiated">Agreed amount per day</option>
              </select>
            </Field>
            <div className="sm:col-span-2 flex items-end pb-2"><CheckboxRow checked={direct} onChange={setDirect} label="Direct engagement (no agency commission)" /></div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Based in"><Input value={location} placeholder={inherit?.location ?? ""} onChange={(e) => setLocation(e.target.value)} /></Field>
            <Field label="Travel"><Input value={travel} onChange={(e) => setTravel(e.target.value)} /></Field>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Packages</p>
            <p className="mb-2 text-xs text-gray-500">None selected: every package.</p>
            <ChoiceChips label="Packages" options={data.packages.map((p) => ({ value: p.id, label: p.current.name }))} value={packages} onChange={setPackages} />
          </div>
          <Field label="Internal notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function CreativeModelsPage() {
  const { data, error, off, reload } = useCatalogue();
  const [editing, setEditing] = useState<Model | null>(null);
  const [query, setQuery] = useState("");
  const models = useMemo(
    () => (data?.models ?? []).filter((m) => m.name.toLowerCase().includes(query.toLowerCase())),
    [data, query]
  );

  return (
    <CreativeShell title="Models" subtitle="Creative details for VersaTalent's models (talents whose industry is Modelling). Only active models show to customers. Availability comes from the central schedule.">
      {off && <FeatureOff />}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!data && !off && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {data && (
        <>
          <Input className="mb-4 max-w-xs bg-white" placeholder="Search talents" aria-label="Search talents" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {models.map((m) => (
              <div key={m.talentId} className="flex items-center gap-3 rounded-lg border bg-white p-3" data-testid={`model-${m.talentId}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {m.imageSrc ? <img src={m.imageSrc} alt="" className="h-12 w-12 rounded object-cover" /> : <div className="h-12 w-12 rounded bg-gray-100" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{m.name}</div>
                  <div className="text-xs text-gray-500">
                    {!m.isModel ? (
                      // Left over from before Creative was models-only: hidden from customers, switch it off
                      <Pill className="bg-amber-100 text-amber-900">Not a model · hidden</Pill>
                    ) : m.profile?.eligible ? (
                      <Pill className="bg-green-100 text-green-800">Creative</Pill>
                    ) : (
                      "Not set up"
                    )}
                    {m.profile?.eligible && m.profile.featured && <Pill className="ml-1 bg-amber-100 text-amber-900">Featured</Pill>}
                    {m.profile?.eligible && ` · ${gbp(m.profile.hourly_pence ?? data.defaults.hourlyPence)}/h`}
                    {!m.isActive && " · inactive"}
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => setEditing(m)} aria-label={`Edit ${m.name}`}><Pencil className="h-3.5 w-3.5" /></Button>
              </div>
            ))}
          </div>
          <ProfileDialog model={editing} data={data} onClose={() => setEditing(null)} onSaved={reload} />
        </>
      )}
    </CreativeShell>
  );
}
