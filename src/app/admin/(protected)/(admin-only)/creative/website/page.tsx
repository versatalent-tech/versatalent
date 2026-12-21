"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ImageUpload } from "@/components/admin/ImageUpload";
import { Field, api, errorMessage } from "@/components/crm/shared";
import { CheckboxRow, CreativeShell, FeatureOff, Pill } from "@/components/creative/admin/shared";
import type { SiteContent } from "@/lib/creative/public-schemas";
import type { Faq, PortfolioItem, Testimonial } from "@/lib/db/repositories/creative-public";
import type { PortfolioTalent, TalentPhotoOption } from "@/lib/db/repositories/portfolio";

interface WebsiteData {
  content: Partial<SiteContent>;
  faqs: Faq[];
  testimonials: Testimonial[];
  portfolio: PortfolioItem[];
  /** Active models, for "Models in this" (Creative is for models only) */
  talents: PortfolioTalent[];
  /** Talents' own photos not on the Creative portfolio yet */
  talentPhotos: TalentPhotoOption[];
}

function useWebsite() {
  const [data, setData] = useState<WebsiteData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState(false);
  const load = useCallback(async () => {
    try {
      setData(await api<WebsiteData>("/api/admin/creative/content"));
      setError(null);
    } catch (err) {
      const message = errorMessage(err);
      if (/not switched on/.test(message)) setOff(true);
      else setError(message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, off, reload: load };
}

/** One content block: edit a copy, save it as a whole */
function Block<K extends keyof SiteContent>({
  title,
  contentKey,
  value,
  onSaved,
  children,
}: {
  title: string;
  contentKey: K;
  value: SiteContent[K];
  onSaved: () => void;
  children: (draft: SiteContent[K], set: (v: SiteContent[K]) => void) => React.ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setDraft(value), [value]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(value);
  return (
    <section className="rounded-lg border bg-white p-5" aria-labelledby={`block-${contentKey}`} data-testid={`block-${contentKey}`}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id={`block-${contentKey}`} className="text-lg font-semibold">{title}</h2>
        <Button
          size="sm"
          disabled={!dirty || busy}
          onClick={async () => {
            setBusy(true);
            setMsg(null);
            try {
              await api("/api/admin/creative/content", { method: "PUT", json: { key: contentKey, value: draft } });
              setMsg({ ok: true, text: "Saved" });
              onSaved();
            } catch (err) {
              setMsg({ ok: false, text: errorMessage(err) });
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
        </Button>
      </div>
      <div className="space-y-4">{children(draft, setDraft)}</div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-3 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}

type Kind = "faqs" | "testimonials" | "portfolio";
type ItemOf<K extends Kind> = K extends "faqs" ? Faq : K extends "testimonials" ? Testimonial : PortfolioItem;

const EMPTY: { [K in Kind]: Omit<ItemOf<K>, "id"> } = {
  faqs: { question: "", answer: "", published: false, display_order: 0 },
  testimonials: { quote: "", name: "", brand: null, role: null, image_url: null, consent_confirmed: false, published: false, display_order: 0 },
  portfolio: { title: "", brand: null, description: null, image_url: "", image_alt: null, video_url: null, consent_confirmed: false, published: false, display_order: 0, source: "creative", talents: [] },
};

/** Ticks for the talents in a portfolio item */
function TalentPicker({ talents, value, onChange }: { talents: PortfolioTalent[]; value: PortfolioTalent[]; onChange: (v: PortfolioTalent[]) => void }) {
  const chosen = new Set(value.map((t) => t.id));
  // Keep anyone already chosen who is no longer active
  const all = [...talents, ...value.filter((t) => !talents.some((a) => a.id === t.id))];
  return (
    <fieldset className="rounded-md border p-3" data-testid="portfolio-talents">
      <legend className="px-1 text-sm font-medium">Models in this</legend>
      <p className="mb-2 text-xs text-gray-600">Their talent pages show it once it’s published, and it links to them.</p>
      {all.length === 0 ? (
        <p className="text-sm text-gray-600">No active models.</p>
      ) : (
        <div className="grid max-h-40 gap-1 overflow-y-auto sm:grid-cols-2">
          {all.map((t) => (
            <label key={t.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={chosen.has(t.id)}
                onChange={(e) => onChange(e.target.checked ? [...value, t] : value.filter((x) => x.id !== t.id))}
              />
              {t.name}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function ItemDialog<K extends Kind>({ kind, item, talents = [], onClose, onSaved }: { kind: K; item: ItemOf<K> | "new" | null; talents?: PortfolioTalent[]; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    if (item === "new") setV({ ...EMPTY[kind] });
    else if (item) setV({ ...item });
  }, [item, kind]);
  const set = (k: string, val: unknown) => setV((p) => ({ ...p, [k]: val }));
  const str = (k: string) => (v[k] ?? "") as string;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { id, talents: inIt, source: _source, ...body } = v;
    try {
      await api(item === "new" ? `/api/admin/creative/content/${kind}` : `/api/admin/creative/content/${kind}/${id}`, {
        method: item === "new" ? "POST" : "PUT",
        json: {
          ...body,
          display_order: Number(body.display_order) || 0,
          ...(kind === "portfolio" ? { talent_ids: ((inIt ?? []) as PortfolioTalent[]).map((t) => t.id) } : {}),
        },
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const titles = { faqs: "question", testimonials: "testimonial", portfolio: "portfolio item" };
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{item === "new" ? `New ${titles[kind]}` : `Edit ${titles[kind]}`}</DialogTitle>
          {kind !== "faqs" && (
            <DialogDescription>
              Only real {kind === "testimonials" ? "customer quotes" : "productions"} with the {kind === "testimonials" ? "customer’s" : "brand’s"} agreement. They can’t be published until that consent is recorded.
            </DialogDescription>
          )}
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          {kind === "faqs" && (
            <>
              <Field label="Question"><Input value={str("question")} onChange={(e) => set("question", e.target.value)} required /></Field>
              <Field label="Answer"><Textarea rows={5} value={str("answer")} onChange={(e) => set("answer", e.target.value)} required /></Field>
            </>
          )}
          {kind === "testimonials" && (
            <>
              <Field label="Quote"><Textarea rows={4} value={str("quote")} onChange={(e) => set("quote", e.target.value)} required /></Field>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Name"><Input value={str("name")} onChange={(e) => set("name", e.target.value)} required /></Field>
                <Field label="Role"><Input value={str("role")} onChange={(e) => set("role", e.target.value || null)} /></Field>
                <Field label="Brand"><Input value={str("brand")} onChange={(e) => set("brand", e.target.value || null)} /></Field>
              </div>
              <Field label="Photo (optional)"><ImageUpload type="portfolio" value={str("image_url")} onChange={(url) => set("image_url", url || null)} /></Field>
            </>
          )}
          {kind === "portfolio" && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Title"><Input value={str("title")} onChange={(e) => set("title", e.target.value)} required /></Field>
                <Field label="Brand"><Input value={str("brand")} onChange={(e) => set("brand", e.target.value || null)} /></Field>
              </div>
              <Field label="Description"><Textarea rows={2} value={str("description")} onChange={(e) => set("description", e.target.value || null)} /></Field>
              <Field label="Image"><ImageUpload type="portfolio" value={str("image_url")} onChange={(url) => set("image_url", url)} /></Field>
              <Field label="Image description (for screen readers)"><Input value={str("image_alt")} onChange={(e) => set("image_alt", e.target.value || null)} /></Field>
              <Field label="Video link (optional)" hint="An https:// link to an MP4 file"><Input value={str("video_url")} onChange={(e) => set("video_url", e.target.value || null)} /></Field>
              <TalentPicker talents={talents} value={(v.talents ?? []) as PortfolioTalent[]} onChange={(t) => set("talents", t)} />
              {v.source === "talent" && (
                <p className="text-xs text-gray-600">This photo is from a talent’s own portfolio: changes to it show there too.</p>
              )}
            </>
          )}
          <Field label="Order" hint="Lower numbers show first"><Input className="w-24" inputMode="numeric" value={String(v.display_order ?? 0)} onChange={(e) => set("display_order", e.target.value)} /></Field>
          {kind !== "faqs" && <CheckboxRow checked={!!v.consent_confirmed} onChange={(x) => set("consent_confirmed", x)} label={kind === "testimonials" ? "The customer agreed to be quoted on the website" : "The brand (and models) agreed to this being shown"} />}
          <CheckboxRow checked={!!v.published} onChange={(x) => set("published", x)} label="Show on the website" />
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

function ItemList<K extends Kind>({
  kind,
  title,
  items,
  describe,
  reload,
  talents,
  talentPhotos,
}: {
  kind: K;
  title: string;
  items: ItemOf<K>[];
  describe: (i: ItemOf<K>) => string;
  reload: () => void;
  talents?: PortfolioTalent[];
  talentPhotos?: TalentPhotoOption[];
}) {
  const [editing, setEditing] = useState<ItemOf<K> | "new" | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fromTalent = (i: ItemOf<K>) => "source" in i && i.source === "talent";
  return (
    <section className="rounded-lg border bg-white p-5" aria-labelledby={`list-${kind}`} data-testid={`list-${kind}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={`list-${kind}`} className="text-lg font-semibold">{title}</h2>
        <span className="flex gap-1">
          {talentPhotos && (
            <Button size="sm" variant="outline" onClick={() => setPicking(true)} data-testid="portfolio-from-talents">
              From talent portfolios
            </Button>
          )}
          <Button size="sm" onClick={() => setEditing("new")}><Plus className="mr-1 h-4 w-4" />Add</Button>
        </span>
      </div>
      {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
      {items.length === 0 ? (
        <p className="text-sm text-gray-600">None yet. The section stays hidden on the website until one is published.</p>
      ) : (
        <ul className="divide-y text-sm">
          {items.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2 py-2">
              <span className="min-w-0 truncate">
                {describe(i)}{" "}
                {i.published ? <Pill className="bg-green-100 text-green-800">On the website</Pill> : <Pill className="bg-gray-100 text-gray-700">Hidden</Pill>}
                {"consent_confirmed" in i && !i.consent_confirmed && <Pill className="ml-1 bg-amber-100 text-amber-900">No consent recorded</Pill>}
                {fromTalent(i) && <Pill className="ml-1 bg-gray-100 text-gray-700">From a talent’s portfolio</Pill>}
              </span>
              <span className="flex flex-shrink-0 gap-1">
                <Button size="sm" variant="ghost" aria-label={`Edit ${describe(i)}`} onClick={() => setEditing(i)}><Pencil className="h-3.5 w-3.5" /></Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-700"
                  aria-label={`Delete ${describe(i)}`}
                  onClick={async () => {
                    if (
                      !window.confirm(
                        fromTalent(i)
                          ? `Take “${describe(i)}” off the Creative portfolio? It stays in the talent’s portfolio.`
                          : kind === "portfolio"
                            ? `Delete “${describe(i)}”? It also leaves the talents’ pages. This can’t be undone.`
                            : `Delete “${describe(i)}”? This can’t be undone.`
                      )
                    )
                      return;
                    try {
                      await api(`/api/admin/creative/content/${kind}/${i.id}`, { method: "DELETE" });
                      reload();
                    } catch (err) {
                      setError(errorMessage(err));
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <ItemDialog kind={kind} item={editing} talents={talents} onClose={() => setEditing(null)} onSaved={reload} />
      {talentPhotos && <TalentPhotoDialog open={picking} photos={talentPhotos} onClose={() => setPicking(false)} onAdded={reload} />}
    </section>
  );
}

/** Puts a photo already in a talent's portfolio on the Creative portfolio, without uploading it again */
function TalentPhotoDialog({ open, photos, onClose, onAdded }: { open: boolean; photos: TalentPhotoOption[]; onClose: () => void; onAdded: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add from talent portfolios</DialogTitle>
          <DialogDescription>
            Photos from active models’ portfolios. The photo is shared, not copied: it stays in the model’s portfolio. It’s added hidden, until you record the brand’s consent and publish it.
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {photos.length === 0 ? (
          <p className="text-sm text-gray-600">Every model’s photo is already on the Creative portfolio, or no active model has photos yet.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="talent-photo-options">
            {photos.map((p) => (
              <li key={p.id} className="text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.image_url} alt={p.title || "Portfolio photo"} loading="lazy" className="aspect-[4/5] w-full rounded object-cover" />
                <span className="mt-1 block truncate font-medium">{p.title || "Untitled"}</span>
                <span className="block truncate text-gray-600">{p.talents.map((t) => t.name).join(", ")}</span>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-1 w-full"
                  disabled={busy !== null}
                  aria-label={`Add ${p.title || "this photo"} to the Creative portfolio`}
                  onClick={async () => {
                    setBusy(p.id);
                    setError(null);
                    try {
                      await api("/api/admin/creative/portfolio/from-talent", { method: "POST", json: { item_id: p.id } });
                      onAdded();
                    } catch (err) {
                      setError(errorMessage(err));
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {busy === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add"}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function CreativeWebsitePage() {
  const { data, error, off, reload } = useWebsite();
  const c = data?.content;
  return (
    <CreativeShell
      title="Website"
      subtitle="Text, images, FAQs, testimonials and portfolio on the /creative pages. Sections with nothing published stay hidden."
      actions={<Button variant="outline" asChild><Link href="/creative" target="_blank"><ExternalLink className="mr-2 h-4 w-4" />View the pages</Link></Button>}
    >
      {off && <FeatureOff />}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!data && !off && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {data && c && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            {c.hero && (
              <Block title="Hero" contentKey="hero" value={c.hero} onSaved={reload}>
                {(d, set) => (
                  <>
                    <Field label="Headline"><Input value={d.headline} onChange={(e) => set({ ...d, headline: e.target.value })} /></Field>
                    <Field label="Supporting text"><Textarea rows={3} value={d.text} onChange={(e) => set({ ...d, text: e.target.value })} /></Field>
                    <Field label="Background image"><ImageUpload type="portfolio" value={d.image_url ?? ""} onChange={(url) => set({ ...d, image_url: url || null })} /></Field>
                    <Field label="Image description (for screen readers)"><Input value={d.image_alt ?? ""} onChange={(e) => set({ ...d, image_alt: e.target.value || null })} /></Field>
                    <Field label="Background video (optional)" hint="An https:// link to an MP4 file; plays muted. The image shows while it loads."><Input value={d.video_url ?? ""} onChange={(e) => set({ ...d, video_url: e.target.value || null })} /></Field>
                  </>
                )}
              </Block>
            )}
            {c.intro && (
              <Block title="Introduction" contentKey="intro" value={c.intro} onSaved={reload}>
                {(d, set) => (
                  <>
                    <Field label="Heading"><Input value={d.heading} onChange={(e) => set({ ...d, heading: e.target.value })} /></Field>
                    <Field label="Text"><Textarea rows={4} value={d.text} onChange={(e) => set({ ...d, text: e.target.value })} /></Field>
                  </>
                )}
              </Block>
            )}
            {c.methods && (
              <Block title="Production methods" contentKey="methods" value={c.methods} onSaved={reload}>
                {(d, set) =>
                  d.items.map((m, i) => (
                    <div key={m.key} className="space-y-2 border-l-2 border-gold pl-3">
                      <Field label={`Method ${i + 1} title`}><Input value={m.title} onChange={(e) => set({ items: d.items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} /></Field>
                      <Field label="Text"><Textarea rows={3} value={m.text} onChange={(e) => set({ items: d.items.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} /></Field>
                    </div>
                  ))
                }
              </Block>
            )}
            {c.how_it_works && (
              <Block title="How it works" contentKey="how_it_works" value={c.how_it_works} onSaved={reload}>
                {(d, set) => (
                  <>
                    {d.steps.map((s, i) => (
                      <div key={i} className="flex gap-2">
                        <div className="flex-1 space-y-2 border-l-2 border-gold pl-3">
                          <Field label={`Step ${i + 1}`}><Input value={s.title} onChange={(e) => set({ steps: d.steps.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} /></Field>
                          <Textarea aria-label={`Step ${i + 1} text`} rows={2} value={s.text} onChange={(e) => set({ steps: d.steps.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
                        </div>
                        <Button type="button" variant="ghost" size="sm" aria-label={`Remove step ${i + 1}`} disabled={d.steps.length <= 1} onClick={() => set({ steps: d.steps.filter((_, j) => j !== i) })}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    {d.steps.length < 10 && <Button type="button" variant="outline" size="sm" onClick={() => set({ steps: [...d.steps, { title: "", text: "" }] })}><Plus className="mr-1 h-4 w-4" />Add a step</Button>}
                  </>
                )}
              </Block>
            )}
            {c.private_production && (
              <Block title="Private production" contentKey="private_production" value={c.private_production} onSaved={reload}>
                {(d, set) => (
                  <>
                    <Field label="Heading"><Input value={d.heading} onChange={(e) => set({ ...d, heading: e.target.value })} /></Field>
                    <Field label="Text"><Textarea rows={4} value={d.text} onChange={(e) => set({ ...d, text: e.target.value })} /></Field>
                  </>
                )}
              </Block>
            )}
            {c.contact && (
              <Block title="Contact" contentKey="contact" value={c.contact} onSaved={reload}>
                {(d, set) => (
                  <>
                    <Field label="Heading"><Input value={d.heading} onChange={(e) => set({ ...d, heading: e.target.value })} /></Field>
                    <Field label="Text"><Textarea rows={2} value={d.text} onChange={(e) => set({ ...d, text: e.target.value })} /></Field>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Email"><Input type="email" value={d.email ?? ""} onChange={(e) => set({ ...d, email: e.target.value || null })} /></Field>
                      <Field label="Phone"><Input value={d.phone ?? ""} onChange={(e) => set({ ...d, phone: e.target.value || null })} /></Field>
                    </div>
                  </>
                )}
              </Block>
            )}
            {c.booking_terms && (
              <Block title="Booking terms" contentKey="booking_terms" value={c.booking_terms} onSaved={reload}>
                {(d, set) => (
                  <>
                    <p className="text-xs text-gray-500">
                      Shown before payment; customers tick to accept them. Each booking keeps a copy of the text the customer accepted, so changes apply to new bookings only. Leave a blank line between paragraphs.
                    </p>
                    <Field label="Terms"><Textarea rows={16} value={d.text} onChange={(e) => set({ ...d, text: e.target.value })} /></Field>
                  </>
                )}
              </Block>
            )}
            {c.garment_terms && (
              <Block title="Garments (remote productions)" contentKey="garment_terms" value={c.garment_terms} onSaved={reload}>
                {(d, set) => (
                  <>
                    <p className="text-xs text-gray-500">
                      Shown only to customers with a remote booking. Use VersaTalent’s business address, never a model’s or staff member’s home. Customers accept the terms when they send their items, and each booking keeps a copy.
                    </p>
                    <Field label="Send items to"><Textarea rows={3} value={d.address} onChange={(e) => set({ ...d, address: e.target.value })} /></Field>
                    <Field label="Shipping instructions"><Textarea rows={4} value={d.instructions} onChange={(e) => set({ ...d, instructions: e.target.value })} /></Field>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <Field label="Due (days before the day)" hint="Unless the day sets its own date">
                        <Input type="number" min={0} max={60} value={d.deadline_days} onChange={(e) => set({ ...d, deadline_days: Math.max(0, Math.round(Number(e.target.value))) || 0 })} />
                      </Field>
                      <Field label="Return charge (£)">
                        <Input type="number" min={0} step="0.01" value={d.return_charge_pence / 100} onChange={(e) => set({ ...d, return_charge_pence: Math.round(Number(e.target.value) * 100) || 0 })} />
                      </Field>
                      <Field label="Cover per booking (£)">
                        <Input type="number" min={0} step="0.01" value={d.liability_cap_pence / 100} onChange={(e) => set({ ...d, liability_cap_pence: Math.round(Number(e.target.value) * 100) || 0 })} />
                      </Field>
                    </div>
                    <Field label="Garment terms"><Textarea rows={10} value={d.terms} onChange={(e) => set({ ...d, terms: e.target.value })} /></Field>
                  </>
                )}
              </Block>
            )}
          </div>
          <div className="space-y-6">
            <ItemList kind="faqs" title="FAQs" items={data.faqs} describe={(f) => f.question} reload={reload} />
            <ItemList kind="testimonials" title="Testimonials" items={data.testimonials} describe={(t) => `${t.name}${t.brand ? `, ${t.brand}` : ""}`} reload={reload} />
            <ItemList
              kind="portfolio"
              title="Portfolio"
              items={data.portfolio}
              describe={(p) => (p.talents.length ? `${p.title} (${p.talents.map((t) => t.name).join(", ")})` : p.title)}
              reload={reload}
              talents={data.talents}
              talentPhotos={data.talentPhotos}
            />
            <p className="text-xs text-gray-500">
              Packages, production dates and models come from their own tabs: only published packages, published days and models set up for Creative appear on the website.
            </p>
          </div>
        </div>
      )}
    </CreativeShell>
  );
}
