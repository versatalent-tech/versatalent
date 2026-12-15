"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { ArrowDown, ArrowUp, Check, ExternalLink, ImageIcon, Loader2, RotateCcw, Star, X } from "lucide-react";
import { SimpleMainLayout } from "@/components/layout/SimpleMainLayout";
import { AdminAuthGuard } from "@/components/auth/AdminAuthGuard";
import { AdminBackLink } from "@/components/admin/AdminBackLink";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HOME_PHOTO_LIMIT, type HomePhoto } from "@/lib/talents/home-photos";

interface TalentPhotos {
  id: string;
  name: string;
  featured: boolean;
  photos: HomePhoto[];
}

const keyOf = (p: { talentId: string; src: string }) => `${p.talentId} ${p.src}`;

/** Where a photo in the chosen order appears on the home page (mirrors src/app/page.tsx) */
function placesFor(index: number, count: number): string[] {
  const places = ["Hero strip"];
  const stack = count > 6 ? [3, 4, 5] : [0, 1, 2].filter((i) => i < count);
  if (stack.includes(index)) places.push("Photo stack");
  if (index === (count > 6 ? 6 : count - 1)) places.push("Join the roster");
  return places;
}

function Thumb({ photo, className = "" }: { photo: HomePhoto; className?: string }) {
  return (
    <span className={`relative block overflow-hidden rounded-md bg-gray-200 ${className}`}>
      {/* Portfolio photos on Google Drive refuse requests that say which page they're on */}
      <Image src={photo.src} alt={photo.alt} fill sizes="160px" className="object-cover" referrerPolicy="no-referrer" />
    </span>
  );
}

export default function HomePhotosAdminPage() {
  const [talents, setTalents] = useState<TalentPhotos[]>([]);
  const [chosen, setChosen] = useState<HomePhoto[]>([]);
  const [saved, setSaved] = useState<string[]>([]);
  const [missing, setMissing] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/home-photos", { cache: "no-store" });
      const body = await response.json();
      if (!body.success) throw new Error(body.error);
      setTalents(body.data.talents);
      setChosen(body.data.chosen);
      setSaved(body.data.chosen.map(keyOf));
      setMissing(body.data.missing);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't load the photos");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const chosenKeys = useMemo(() => chosen.map(keyOf), [chosen]);
  const dirty = chosenKeys.join("\n") !== saved.join("\n");
  const full = chosen.length >= HOME_PHOTO_LIMIT;

  const toggle = (photo: HomePhoto) => {
    setNotice(null);
    setChosen((current) => {
      const at = current.findIndex((p) => keyOf(p) === keyOf(photo));
      if (at >= 0) return current.filter((_, i) => i !== at);
      if (current.length >= HOME_PHOTO_LIMIT) return current;
      return [...current, photo];
    });
  };

  const move = (index: number, by: -1 | 1) => {
    setNotice(null);
    setChosen((current) => {
      const target = index + by;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const save = async (picks: HomePhoto[]) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/home-photos", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ picks: picks.map((p) => ({ talentId: p.talentId, url: p.src })) }),
      });
      const body = await response.json();
      if (!body.success) throw new Error(body.error);
      setChosen(body.data.chosen);
      setSaved(body.data.chosen.map(keyOf));
      setMissing(0);
      setNotice(body.message ?? "Saved");
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminAuthGuard>
      <SimpleMainLayout>
        <div className="bg-gray-50 min-h-screen py-8">
          <div className="container px-4 mx-auto max-w-5xl">
            <AdminBackLink tone="light" />
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-gold/10 rounded-lg">
                <ImageIcon className="h-6 w-6 text-gold" />
              </div>
              <h1 className="text-3xl font-bold text-gray-900">Home page photos</h1>
            </div>
            <p className="text-gray-600 mb-8">
              Choose up to {HOME_PHOTO_LIMIT} photos from the talents&apos; portfolios, and their order. The hero strip shows them all;
              photos 4–6 make the photo stack and photo 7 is the &ldquo;Join the roster&rdquo; image (with fewer photos, the first
              ones are used). With nothing chosen, the site picks them itself. To add a photo here, add it to the talent&apos;s
              portfolio first.{" "}
              <a href="/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-gold hover:underline">
                See the home page <ExternalLink className="h-3 w-3" />
              </a>
            </p>

            {error && (
              <p role="alert" className="mb-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="mb-6 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
                {notice}
              </p>
            )}

            {loading ? (
              <p className="flex items-center gap-2 text-gray-600">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading photos…
              </p>
            ) : (
              <>
                <Card className="mb-8">
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                    <CardTitle className="text-lg">
                      Your choice{" "}
                      <span className="font-normal text-gray-500">
                        ({chosen.length} of {HOME_PHOTO_LIMIT})
                      </span>
                    </CardTitle>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        onClick={() => save([])}
                        disabled={saving || (saved.length === 0 && chosen.length === 0)}
                      >
                        <RotateCcw className="mr-2 h-4 w-4" /> Let the site choose
                      </Button>
                      <Button onClick={() => save(chosen)} disabled={saving || !dirty || chosen.length === 0}>
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                        Save
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {missing > 0 && (
                      <p className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
                        {missing === 1 ? "1 chosen photo is" : `${missing} chosen photos are`} no longer in an active talent&apos;s portfolio
                        and {missing === 1 ? "isn't" : "aren't"} shown. Save to tidy the list.
                      </p>
                    )}
                    {chosen.length === 0 ? (
                      <p className="text-sm text-gray-600">
                        {saved.length === 0
                          ? "Nothing chosen: the site is picking the photos itself (featured talents first, taking turns). Click photos below to choose your own."
                          : "You've removed every photo. Save is off; use “Let the site choose” to hand the choice back."}
                      </p>
                    ) : (
                      <ol className="divide-y divide-gray-100">
                        {chosen.map((photo, i) => (
                          <li key={keyOf(photo)} className="flex items-center gap-4 py-3">
                            <span className="w-6 text-right font-mono text-sm text-gray-500">{i + 1}</span>
                            <Thumb photo={photo} className="h-16 w-12 shrink-0" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-gray-900">{photo.alt}</span>
                              <span className="mt-1 flex flex-wrap gap-1">
                                {placesFor(i, chosen.length).map((place) => (
                                  <Badge key={place} variant="outline" className="text-xs font-normal">
                                    {place}
                                  </Badge>
                                ))}
                              </span>
                            </span>
                            <span className="flex shrink-0 gap-1">
                              <Button variant="ghost" size="icon" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${photo.alt} up`}>
                                <ArrowUp className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => move(i, 1)}
                                disabled={i === chosen.length - 1}
                                aria-label={`Move ${photo.alt} down`}
                              >
                                <ArrowDown className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => toggle(photo)} aria-label={`Remove ${photo.alt}`}>
                                <X className="h-4 w-4" />
                              </Button>
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                    {dirty && chosen.length > 0 && <p className="mt-4 text-sm text-amber-700">Unsaved changes</p>}
                  </CardContent>
                </Card>

                <h2 className="mb-1 text-xl font-semibold text-gray-900">Portfolio photos</h2>
                <p className="mb-6 text-sm text-gray-600">
                  Click a photo to add it to the end of your choice, or click it again to remove it.
                  {full && " You've chosen the maximum; remove one to add another."}
                </p>
                {talents.length === 0 ? (
                  <p className="text-sm text-gray-600">No active talent has photos in their portfolio yet.</p>
                ) : (
                  <div className="space-y-8">
                    {talents.map((talent) => (
                      <section key={talent.id} aria-labelledby={`talent-${talent.id}`}>
                        <h3 id={`talent-${talent.id}`} className="mb-3 flex items-center gap-2 font-medium text-gray-900">
                          {talent.name}
                          {talent.featured && (
                            <Badge variant="secondary" className="gap-1 font-normal">
                              <Star className="h-3 w-3" /> Featured
                            </Badge>
                          )}
                        </h3>
                        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
                          {talent.photos.map((photo) => {
                            const position = chosenKeys.indexOf(keyOf(photo));
                            const picked = position >= 0;
                            return (
                              <li key={photo.src}>
                                <button
                                  type="button"
                                  onClick={() => toggle(photo)}
                                  disabled={!picked && full}
                                  aria-pressed={picked}
                                  aria-label={picked ? `${photo.alt}, chosen as photo ${position + 1}` : photo.alt}
                                  className={`group relative block w-full rounded-md outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-gold disabled:cursor-not-allowed disabled:opacity-40 ${
                                    picked ? "ring-2 ring-gold" : ""
                                  }`}
                                >
                                  <Thumb photo={photo} className="aspect-[3/4] w-full" />
                                  {picked && (
                                    <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-gold text-xs font-bold text-black">
                                      {position + 1}
                                    </span>
                                  )}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </SimpleMainLayout>
    </AdminAuthGuard>
  );
}
