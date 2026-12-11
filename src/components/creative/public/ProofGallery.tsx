"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, Heart, Loader2, MessageSquare, Play, X } from "lucide-react";
import { FormError, buttonClass, inputClass } from "./AccountForms";
import type { CustomerGallery, Proof, Selection } from "@/lib/db/repositories/creative-galleries";

const gbp = (pence: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: pence % 100 ? 2 : 0 }).format(pence / 100);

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
  // Proofs with a change on its way; and a counter so only the latest reply is shown
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef(0);
  const base = `/api/creative/bookings/${g.reference}/gallery`;

  const refresh = useCallback(() => {
    const n = ++latest.current;
    send(base)
      .then((data) => n === latest.current && setG(data))
      .catch((e) => setError(e.message));
  }, [base]);
  useEffect(() => {
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

  const selection = async (action: "send" | "change") => {
    setBusy(action);
    setError(null);
    try {
      const n = ++latest.current;
      const data = await send(`${base}/selection`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      if (n === latest.current) setG(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const update = async (p: Proof, change: { favourite?: boolean; comment?: string | null; selected?: boolean }) => {
    setPending((s) => new Set(s).add(p.id));
    setError(null);
    // Show a tick or heart at once; the reply brings the counts
    if (change.selected !== undefined || change.favourite !== undefined) {
      const { comment: _comment, ...flags } = change;
      setG((cur) => ({ ...cur, proofs: cur.proofs.map((x) => (x.id === p.id ? { ...x, ...flags } : x)) }));
    }
    const n = ++latest.current;
    try {
      const data = await send(`${base}/proofs/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) });
      if (n === latest.current) setG(data);
      return true;
    } catch (e) {
      setError((e as Error).message);
      refresh();
      return false;
    } finally {
      setPending((s) => {
        const next = new Set(s);
        next.delete(p.id);
        return next;
      });
    }
  };

  const shown = onlyFavourites ? g.proofs.filter((p) => p.favourite) : g.proofs;
  const favourites = g.proofs.filter((p) => p.favourite).length;

  return (
    <div className="space-y-6">
      {error && <FormError>{error}</FormError>}
      <SelectionBar s={g.selection} reference={g.reference} busy={busy} onSend={() => selection("send")} saving={pending.size > 0} onChange={() => selection("change")} />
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
              {p.selected && (
                <span className="absolute left-2 top-2 inline-flex items-center gap-1 bg-gold px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-black">
                  <Check className="h-3 w-3" aria-hidden />
                  {p.complimentary ? "Chosen · free" : "Chosen"}
                </span>
              )}
              <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs text-gray-300">
                <span>{p.reference.slice(-3)}{p.comment ? <MessageSquare className="ml-1 inline h-3 w-3 text-gold" aria-label="Commented" /> : null}</span>
                <span className="flex items-center gap-1">
                  {p.kind === "image" && g.selection.canChoose && <ChooseButton proof={p} busy={pending.has(p.id)} onToggle={() => update(p, { selected: !p.selected })} />}
                  <FavouriteButton proof={p} busy={pending.has(p.id)} onToggle={() => update(p, { favourite: !p.favourite })} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {open !== null && g.proofs[open] && (
        <Lightbox
          proofs={g.proofs}
          index={open}
          pending={pending}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
          onUpdate={update}
          canChoose={g.selection.canChoose}
        />
      )}
    </div>
  );
}

/** Where the choice stands, what going over costs, and sending it */
function SelectionBar({
  s,
  reference,
  busy,
  saving,
  onSend,
  onChange,
}: {
  s: Selection;
  reference: string;
  busy: string | null;
  saving: boolean;
  onSend: () => void;
  onChange: () => void;
}) {
  const total = s.selected + s.complimentary;
  return (
    <section aria-labelledby="selection-heading" className="sticky top-[120px] z-30 border border-gold/60 bg-black/95 p-4 backdrop-blur" data-testid="selection-bar">
      <h2 id="selection-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">
        Your photographs to edit
      </h2>
      {s.state === "choosing" ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-200" aria-live="polite">
            <strong className="text-white">{s.selected}</strong> of {s.allowance.total} included chosen
            {s.complimentary > 0 ? ` · ${s.complimentary} free` : ""}
            {s.over > 0
              ? s.estimate
                ? ` · ${s.over} extra: ${gbp(s.estimate.pence)}${s.estimate.photos > s.over ? ` (covers ${s.estimate.photos}, so you can choose ${s.estimate.photos - s.over} more)` : ""}`
                : ` · ${s.over} extra: we’ll send you a price`
              : s.selected < s.allowance.total
                ? ` · ${s.allowance.total - s.selected} more to choose`
                : ""}
          </p>
          {s.canChoose && (
            <button type="button" onClick={onSend} disabled={busy !== null || saving || total === 0} className={buttonClass}>
              {busy === "send" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {s.over > 0 && s.estimate ? `Send, and pay ${gbp(s.estimate.pence)}` : "Send my selection"}
            </button>
          )}
          {!s.canChoose && <p className="w-full text-sm text-gray-400">The deadline has passed. Contact us if you still need to choose.</p>}
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-200" aria-live="polite">
          <p>
            {s.state === "awaiting_payment" && (
              <>
                Selection sent: {total} photographs. Pay {gbp(s.extraPence)} for the {s.extraPhotos} extra and we’ll edit them with the rest.{" "}
                <Link href={`/creative/bookings/${reference}`} className="text-gold underline">Pay on your booking page</Link>
              </>
            )}
            {s.state === "price_to_confirm" && <>Selection sent: {total} photographs. We’ll send you a price for the {s.over} beyond what’s included.</>}
            {s.state === "paid" && <>Selection sent and the extra edits paid. We’re editing your {total} photographs.</>}
            {s.state === "sent" && <>Selection sent: {total} photographs. We’re editing them now.</>}
          </p>
          {s.canReopen && (
            <button type="button" onClick={onChange} disabled={busy !== null} className="border border-white/30 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white hover:border-gold">
              Change my selection
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function ChooseButton({ proof, busy, onToggle, large = false }: { proof: Proof; busy: boolean; onToggle: () => void; large?: boolean }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={busy}
      aria-pressed={proof.selected}
      aria-label={proof.selected ? `Unchoose ${proof.reference}` : `Choose ${proof.reference} to edit`}
      className={`inline-flex items-center gap-1 ${large ? "border border-white/25 px-3 py-2 text-sm" : "border border-white/20 px-1.5 py-0.5"} ${proof.selected ? "border-gold bg-gold text-black" : "text-gray-200 hover:text-white"}`}
    >
      <Check className="h-4 w-4" aria-hidden />
      {large ? (proof.selected ? "Chosen to edit" : "Choose to edit") : <span className="sr-only">{proof.selected ? "Chosen" : "Choose"}</span>}
    </button>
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
  pending,
  onIndex,
  onClose,
  onUpdate,
  canChoose,
}: {
  proofs: Proof[];
  index: number;
  pending: ReadonlySet<string>;
  onIndex: (i: number) => void;
  onClose: () => void;
  onUpdate: (p: Proof, change: { favourite?: boolean; comment?: string | null; selected?: boolean }) => Promise<boolean>;
  canChoose: boolean;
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
          <span className="flex flex-wrap items-center gap-2">
            {p.kind === "image" && canChoose && <ChooseButton proof={p} busy={pending.has(p.id)} onToggle={() => onUpdate(p, { selected: !p.selected })} large />}
            <FavouriteButton proof={p} busy={pending.has(p.id)} onToggle={() => onUpdate(p, { favourite: !p.favourite })} large />
          </span>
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
          <button type="submit" className={buttonClass} disabled={pending.has(p.id) || comment.trim() === (p.comment ?? "")}>
            Save comment
          </button>
        </form>
        {saved && <p role="status" className="text-sm text-gold">Comment saved. Our team will see it.</p>}
      </div>
    </div>
  );
}
