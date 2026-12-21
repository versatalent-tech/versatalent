"use client";

import { useEffect, useState } from "react";
import { Download, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Source {
  name: string;
  subtitle: string | null;
  measurements: Record<string, string>;
  photos: string[];
}

const MAX_BACK = 4;

/**
 * Make a talent's comp card from their own photos and measurements: pick the
 * cover and up to four more, then download the PDF or save it to the
 * talent's documents (where it can be shared to the portal or made the
 * public press kit, like any comp card).
 */
export function CompCardMaker({ talentId, onSaved }: { talentId: string; onSaved: () => void }) {
  const [source, setSource] = useState<Source | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cover, setCover] = useState<string | null>(null);
  const [back, setBack] = useState<string[]>([]);
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState<"download" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/talents/${talentId}/comp-card`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.error ?? "Couldn't load the talent's photos");
        return body.data as Source;
      })
      .then((data) => {
        if (!live) return;
        setSource(data);
        setCover(data.photos[0] ?? null);
        setBack(data.photos.slice(1, 1 + MAX_BACK));
      })
      .catch((e: Error) => live && setLoadError(e.message));
    return () => {
      live = false;
    };
  }, [talentId]);

  /** First click makes a photo the cover; after that, clicks add or remove it from the back */
  function toggle(url: string) {
    setNotice(null);
    if (url === cover) {
      setCover(null);
      return;
    }
    if (!cover) {
      setCover(url);
      setBack((b) => b.filter((u) => u !== url));
      return;
    }
    setBack((b) => (b.includes(url) ? b.filter((u) => u !== url) : b.length < MAX_BACK ? [...b, url] : b));
  }

  async function make(): Promise<{ blob: Blob; filename: string } | null> {
    setError(null);
    const res = await fetch(`/api/talents/${talentId}/comp-card`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cover, photos: back }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      setError(body?.error ?? "Couldn't make the comp card");
      return null;
    }
    const match = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get("Content-Disposition") ?? "");
    const filename = match ? decodeURIComponent(match[1]) : "comp card.pdf";
    return { blob: await res.blob(), filename };
  }

  async function download() {
    setBusy("download");
    try {
      const card = await make();
      if (!card) return;
      const url = URL.createObjectURL(card.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = card.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setError("Couldn't make the comp card");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    try {
      const card = await make();
      if (!card) return;
      const form = new FormData();
      form.set("file", new File([card.blob], card.filename, { type: "application/pdf" }));
      form.set("kind", "comp_card");
      form.set("talentId", talentId);
      form.set("visible_to_talent", share ? "true" : "false");
      const res = await fetch("/api/documents", { method: "POST", body: form });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? "Couldn't save the comp card");
        return;
      }
      setNotice("Saved to the documents below. Use its menu there to make it the public press kit.");
      onSaved();
    } catch {
      setError("Couldn't save the comp card");
    } finally {
      setBusy(null);
    }
  }

  if (loadError) return <p className="text-sm text-red-700">{loadError}</p>;
  if (!source) return <p className="text-sm text-gray-500">Loading photos…</p>;

  const measurements = Object.entries(source.measurements);

  return (
    <div className="space-y-4" data-testid="comp-card-maker">
      <p className="text-sm text-gray-600">
        An A5 card, two sides: the cover photo with the name, then up to four photos, the measurements and our contact details.
        Click a photo to make it the cover, then pick up to {MAX_BACK} for the back.
      </p>

      {source.photos.length === 0 ? (
        <p className="rounded border border-dashed p-4 text-sm text-gray-500">
          This talent has no photos yet. Add some to their profile (Admin, Talents, Edit) first.
        </p>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6" aria-label="Photos">
          {source.photos.map((url) => {
            const isCover = url === cover;
            const backIndex = back.indexOf(url);
            const label = isCover ? "Cover" : backIndex >= 0 ? `Back ${backIndex + 1}` : null;
            return (
              <li key={url}>
                <button
                  type="button"
                  onClick={() => toggle(url)}
                  aria-pressed={label !== null}
                  aria-label={label ? `Photo, ${label}` : "Photo, not used"}
                  className={`relative block aspect-[3/4] w-full overflow-hidden rounded border-2 ${
                    isCover ? "border-gold" : backIndex >= 0 ? "border-white" : "border-transparent opacity-70 hover:opacity-100"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
                  {label && (
                    <span className={`absolute left-1 top-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${isCover ? "bg-gold text-black" : "bg-white text-black"}`}>
                      {label}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-xs text-gray-500">
        {measurements.length > 0
          ? `Measurements: ${measurements.map(([k, v]) => `${k} ${v}`).join(", ")}.`
          : "No measurements on the profile yet; the card will leave them out."}{" "}
        Photos must be JPEG or PNG.
      </p>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
        Share with the talent in their portal when saved
      </label>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-green-700">{notice}</p>}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={download} disabled={!cover || busy !== null}>
          {busy === "download" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
          Download PDF
        </Button>
        <Button type="button" onClick={save} disabled={!cover || busy !== null}>
          {busy === "save" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          Save to documents
        </Button>
      </div>
    </div>
  );
}

