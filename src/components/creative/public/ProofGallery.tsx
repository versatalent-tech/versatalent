"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Heart, Loader2, MessageSquare, Play, X } from "lucide-react";
import { FormError, buttonClass, inputClass } from "./AccountForms";
import type { CustomerGallery, Proof } from "@/lib/db/repositories/creative-galleries";

async function send(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init }).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(json?.error ?? "Something went wrong. Please try again.");
  return json?.data;
}

/** View links last 15 minutes: fetch fresh ones well before then */
const REFRESH_MS = 10 * 60 * 1000;

/**
 * The customer's proofs: a grid, a large view, a favourite per proof and a
 * comment. Proofs are watermarked previews; the edited files come later.
 */
export function ProofGallery({ initial }: { initial: CustomerGallery }) {
  const [g, setG] = useState(initial);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [onlyFavourites, setOnlyFavourites] = useState(false);
  const base = `/api/creative/bookings/${g.reference}/gallery`;

  const refresh = useCallback(() => {
    send(base).then(setG).catch((e) => setError(e.message));
  }, [base]);
  useEffect(() => {
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

  const update = async (p: Proof, change: { favourite?: boolean; comment?: string | null }) => {
    setBusy(p.id);
    setError(null);
    try {
      setG(await send(`${base}/proofs/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) }));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const shown = onlyFavourites ? g.proofs.filter((p) => p.favourite) : g.proofs;
  const favourites = g.proofs.filter((p) => p.favourite).length;

  return (
    <div className="space-y-6">
      {error && <FormError>{error}</FormError>}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-gray-300">
        <p>
          {g.proofs.length} proof{g.proofs.length === 1 ? "" : "s"} · {favourites} favourite{favourites === 1 ? "" : "s"}
        </p>
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={onlyFavourites} onChange={(e) => setOnlyFavourites(e.target.checked)} className="accent-[#c9a55c]" />
          Show favourites only
        </label>
      </div>

      {shown.length === 0 ? (
        <p className="border border-white/15 p-5 text-gray-300">{onlyFavourites ? "No favourites yet: tap the heart on a proof you like." : "No proofs to show yet."}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="proof-grid">
          {shown.map((p) => (
            <li key={p.id} className="group relative border border-white/10 bg-white/5" data-testid="proof">
              <button type="button" onClick={() => setOpen(g.proofs.indexOf(p))} className="block w-full" aria-label={`Open proof ${p.reference}`}>
                {p.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.thumbUrl ?? p.url} alt={`Proof ${p.reference}`} loading="lazy" className="aspect-[4/5] w-full object-cover" draggable={false} onContextMenu={(e) => e.preventDefault()} />
                ) : (
                  <span className="flex aspect-[4/5] w-full items-center justify-center bg-black text-gold">
                    <Play className="h-10 w-10" aria-hidden />
                    <span className="sr-only">Video</span>
                  </span>
                )}
              </button>
              <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs text-gray-300">
                <span>{p.reference.slice(-3)}{p.comment ? <MessageSquare className="ml-1 inline h-3 w-3 text-gold" aria-label="Commented" /> : null}</span>
                <FavouriteButton proof={p} busy={busy === p.id} onToggle={() => update(p, { favourite: !p.favourite })} />
              </div>
            </li>
          ))}
        </ul>
      )}

      {open !== null && g.proofs[open] && (
        <Lightbox
          proofs={g.proofs}
          index={open}
          busy={busy}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
          onUpdate={update}
        />
      )}
    </div>
  );
}

function FavouriteButton({ proof, busy, onToggle, large = false }: { proof: Proof; busy: boolean; onToggle: () => void; large?: boolean }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={busy}
      aria-pressed={proof.favourite}
      aria-label={proof.favourite ? `Remove ${proof.reference} from favourites` : `Add ${proof.reference} to favourites`}
      className={`inline-flex items-center gap-1 ${large ? "border border-white/25 px-3 py-2 text-sm" : "p-1"} ${proof.favourite ? "text-gold" : "text-gray-300 hover:text-white"}`}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Heart className="h-4 w-4" fill={proof.favourite ? "currentColor" : "none"} aria-hidden />}
      {large && (proof.favourite ? "Favourite" : "Add to favourites")}
    </button>
  );
}

function Lightbox({
  proofs,
  index,
  busy,
  onIndex,
  onClose,
  onUpdate,
}: {
  proofs: Proof[];
  index: number;
  busy: string | null;
  onIndex: (i: number) => void;
  onClose: () => void;
  onUpdate: (p: Proof, change: { favourite?: boolean; comment?: string | null }) => Promise<boolean>;
}) {
  const p = proofs[index];
  const [comment, setComment] = useState(p.comment ?? "");
  const [saved, setSaved] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  // A different proof: its own comment; saving keeps the confirmation showing
  useEffect(() => {
    setComment(p.comment ?? "");
    setSaved(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id]);
  useEffect(() => {
    dialog.current?.focus();
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "TEXTAREA") return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      if (e.key === "ArrowRight" && index < proofs.length - 1) onIndex(index + 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [index, proofs.length, onClose, onIndex]);

  return (
    <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Proof ${p.reference}`} className="fixed inset-0 z-50 flex flex-col bg-black/95 p-3 outline-none md:p-6" data-testid="proof-viewer">
      <div className="flex items-center justify-between gap-3 text-sm text-gray-300">
        <span>
          {p.reference} · {index + 1} of {proofs.length}
        </span>
        <button type="button" onClick={onClose} className="p-2 text-gray-300 hover:text-white" aria-label="Close">
          <X className="h-6 w-6" />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        {index > 0 && (
          <button type="button" onClick={() => onIndex(index - 1)} className="absolute left-0 z-10 bg-black/60 p-2 text-white" aria-label="Previous proof">
            <ChevronLeft className="h-7 w-7" />
          </button>
        )}
        {p.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.url} alt={`Proof ${p.reference}`} className="max-h-full max-w-full object-contain" draggable={false} onContextMenu={(e) => e.preventDefault()} />
        ) : (
          <video key={p.id} src={p.url} controls controlsList="nodownload" disablePictureInPicture playsInline className="max-h-full max-w-full" onContextMenu={(e) => e.preventDefault()}>
            Your browser can’t play this video.
          </video>
        )}
        {index < proofs.length - 1 && (
          <button type="button" onClick={() => onIndex(index + 1)} className="absolute right-0 z-10 bg-black/60 p-2 text-white" aria-label="Next proof">
            <ChevronRight className="h-7 w-7" />
          </button>
        )}
      </div>
      <div className="mx-auto mt-3 w-full max-w-2xl space-y-2">
        <div className="flex items-center justify-between gap-3">
          <FavouriteButton proof={p} busy={busy === p.id} onToggle={() => onUpdate(p, { favourite: !p.favourite })} large />
          {p.kind === "video" && <span className="text-xs uppercase tracking-wider text-gray-400">Preview</span>}
        </div>
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-start"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaved(await onUpdate(p, { comment: comment.trim() || null }));
          }}
        >
          <label className="flex-1 text-sm text-gray-300">
            <span className="sr-only">Your comment on {p.reference}</span>
            <textarea
              value={comment}
              onChange={(e) => (setComment(e.target.value), setSaved(false))}
              maxLength={1000}
              rows={2}
              placeholder="A comment for our team (optional)"
              className={`${inputClass} mt-0`}
            />
          </label>
          <button type="submit" className={buttonClass} disabled={busy === p.id || comment.trim() === (p.comment ?? "")}>
            Save comment
          </button>
        </form>
        {saved && <p role="status" className="text-sm text-gold">Comment saved. Our team will see it.</p>}
      </div>
    </div>
  );
}
