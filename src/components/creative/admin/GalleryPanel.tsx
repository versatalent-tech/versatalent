"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Copy, Eye, EyeOff, Gift, Heart, Loader2, Mail, MessageSquare, Play, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, api, errorMessage } from "@/components/crm/shared";
import { Pill, gbp, londonDateTime } from "./shared";
import { EDITING_STATUS_LABELS, IMAGE_MAX_BYTES, PREVIEW_LONG_EDGE, THUMB_LONG_EDGE, VIDEO_MAX_BYTES, VIDEO_TYPES } from "@/lib/creative/gallery";
import type { RegisteredProof, StaffGallery } from "@/lib/db/repositories/creative-galleries";

type Job = { name: string; state: "waiting" | "preparing" | "uploading" | "checking" | "done" | "failed"; progress: number; error?: string };

/** Draw the file onto a canvas no larger than `edge`, as a JPEG */
async function jpeg(source: CanvasImageSource & { width: number; height: number }, edge: number, watermark: string | null, quality: number): Promise<{ blob: Blob; width: number; height: number }> {
  const scale = Math.min(1, edge / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(source, 0, 0, width, height);
  if (watermark) {
    // Tiled diagonally across the whole image, so it can't simply be cropped off
    const size = Math.max(14, Math.round(Math.max(width, height) / 34));
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-Math.PI / 6);
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = Math.max(1, size / 14);
    ctx.strokeStyle = "rgba(0,0,0,0.22)";
    ctx.fillStyle = "rgba(255,255,255,0.38)";
    const reach = Math.hypot(width, height);
    const stepY = size * 4;
    const stepX = ctx.measureText(watermark).width + size * 3;
    for (let y = -reach / 2, row = 0; y <= reach / 2; y += stepY, row++) {
      for (let x = -reach / 2 - (row % 2) * (stepX / 2); x <= reach / 2; x += stepX) {
        ctx.strokeText(watermark, x, y);
        ctx.fillText(watermark, x, y);
      }
    }
    ctx.restore();
  }
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn’t prepare the image"))), "image/jpeg", quality));
  return { blob, width, height };
}

/** The watermarked 2,000 px preview and 600 px thumbnail; the original stays on this computer */
async function previews(file: File, watermark: string) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("This browser can’t read that image. Export it as JPEG first.");
  });
  try {
    let preview = await jpeg(bitmap, PREVIEW_LONG_EDGE, watermark, 0.86);
    if (preview.blob.size > IMAGE_MAX_BYTES) preview = await jpeg(bitmap, PREVIEW_LONG_EDGE, watermark, 0.7);
    if (preview.blob.size > IMAGE_MAX_BYTES) throw new Error("The preview is still over 3 MB");
    const thumb = await jpeg(bitmap, THUMB_LONG_EDGE, watermark, 0.8);
    return { preview, thumb };
  } finally {
    bitmap.close();
  }
}

/** PUT a file to a presigned link, with progress */
export function put(url: string, blob: Blob, type: string, onProgress: (n: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`The upload was refused (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("The upload didn’t get through. Check your connection and try again."));
    xhr.send(blob);
  });
}

const jpgName = (name: string) => `${name.replace(/\.[^.]+$/, "") || "proof"}.jpg`;
const inWeek = () => {
  const d = new Date(Date.now() + 7 * 86_400_000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

const SELECTION_LABELS: Record<StaffGallery["selection"]["state"], string> = {
  choosing: "Customer choosing",
  sent: "Selection received",
  awaiting_payment: "Waiting for payment for extra edits",
  price_to_confirm: "Over the allowance: price to confirm",
  paid: "Extra edits paid",
};

function paymentMailto(g: StaffGallery) {
  const s = g.selection;
  const link = `${window.location.origin}/creative/bookings/${g.reference}`;
  const body = [
    `Hello ${g.customer.name},`,
    "",
    `Thank you for choosing your photographs. You chose ${s.extraPhotos} more than your package includes, so the extra edits come to ${gbp(s.extraPence)}.`,
    "",
    `You can pay by card on your booking page: ${link}`,
    "We’ll edit the extra photographs as soon as it’s paid. If you’d rather change your choice, you can do that from your proofs page until your deadline.",
    "",
    "Best wishes,",
    "VersaTalent Creative",
  ].join("\n");
  return `mailto:${encodeURIComponent(g.customer.email)}?subject=${encodeURIComponent(`Your extra edits – ${g.reference}`)}&body=${encodeURIComponent(body)}`;
}

function mailto(g: StaffGallery) {
  const link = `${window.location.origin}/creative/bookings/${g.reference}/proofs`;
  const subject = `Your proofs are ready – ${g.reference}`;
  const body = [
    `Hello ${g.customer.name},`,
    "",
    "Your proofs from your VersaTalent Creative production are ready to view.",
    "",
    `See them here (sign in with your account): ${link}`,
    "",
    g.selectionDueAt ? `Please mark your favourites and send us any comments by ${londonDateTime(g.selectionDueAt)}.` : "Please mark your favourites and send us any comments.",
    "The proofs are watermarked previews; your edited files come without watermarks once they’re finished.",
    "",
    "Best wishes,",
    "VersaTalent Creative",
  ].join("\n");
  return `mailto:${encodeURIComponent(g.customer.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Proofs for one booking (step 5a). Admins and managers add watermarked
 * previews, which go straight from this browser to storage, then open the
 * gallery to the customer with a deadline.
 */
export function GalleryPanel({ bookingId }: { bookingId: string }) {
  const [g, setG] = useState<StaffGallery | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [due, setDue] = useState(inWeek);
  const [dragging, setDragging] = useState(false);
  const [included, setIncluded] = useState("");
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const base = `/api/admin/creative/bookings/${bookingId}/gallery`;

  const load = useCallback(() => {
    api<StaffGallery>(base).then(setG).catch((e) => setError(errorMessage(e)));
  }, [base]);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<StaffGallery>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      setG(await fn());
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const upload = async (files: File[]) => {
    if (!g || files.length === 0) return;
    const set = (i: number, j: Partial<Job>) => setJobs((all) => all.map((x, k) => (k === i ? { ...x, ...j } : x)));
    const offset = jobs.length;
    setJobs((all) => [...all, ...files.map((f) => ({ name: f.name, state: "waiting" as const, progress: 0 }))]);
    setMsg(null);
    for (const [n, file] of files.entries()) {
      const i = offset + n;
      try {
        let reg: RegisteredProof;
        if (file.type.startsWith("video/")) {
          if (!(VIDEO_TYPES as readonly string[]).includes(file.type)) throw new Error("Videos must be MP4, MOV or WebM");
          if (file.size > VIDEO_MAX_BYTES) throw new Error("Video previews can be up to 500 MB: export a smaller preview");
          reg = await api<RegisteredProof>(`${base}/proofs`, { method: "POST", json: { kind: "video", filename: file.name, content_type: file.type, size: file.size } });
          set(i, { state: "uploading" });
          await put(reg.upload.url, file, file.type, (p) => set(i, { progress: p }));
        } else {
          set(i, { state: "preparing" });
          const { preview, thumb } = await previews(file, `VERSATALENT · PROOF · ${g.reference}`);
          reg = await api<RegisteredProof>(`${base}/proofs`, {
            method: "POST",
            json: { kind: "image", filename: jpgName(file.name), content_type: "image/jpeg", size: preview.blob.size, width: preview.width, height: preview.height, thumb_size: thumb.blob.size },
          });
          set(i, { state: "uploading" });
          await put(reg.upload.url, preview.blob, "image/jpeg", (p) => set(i, { progress: p * 0.9 }));
          await put(reg.thumbUpload!.url, thumb.blob, "image/jpeg", () => set(i, { progress: 0.95 }));
        }
        set(i, { state: "checking", progress: 1 });
        setG(await api<StaffGallery>(`${base}/proofs/${reg.id}/confirm`, { method: "POST" }));
        set(i, { state: "done" });
      } catch (e) {
        set(i, { state: "failed", error: errorMessage(e) });
      }
    }
    load();
  };

  if (error) return <p role="alert" className="mt-5 text-sm text-red-700">{error}</p>;
  if (!g) return <Loader2 className="mt-5 h-5 w-5 animate-spin text-gray-400" />;
  if (g.reservationStatus !== "reserved" && g.proofs.length === 0) return null;
  const active = jobs.some((j) => ["waiting", "preparing", "uploading", "checking"].includes(j.state));

  return (
    <section aria-labelledby={`proofs-heading-${bookingId}`} className="mt-5 space-y-3" data-testid="gallery-panel">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`proofs-heading-${bookingId}`} className="font-semibold">Proofs</h3>
        <Pill className={g.status === "open" ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-800"}>
          {g.status === "open" ? "Open to the customer" : g.status === "closed" ? "Closed" : "Not open yet"}
        </Pill>
        <span className="text-sm text-gray-600">{EDITING_STATUS_LABELS[g.editingStatus]}</span>
      </div>

      {!g.storageReady ? (
        <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">Media storage isn’t set up yet, so proofs can’t be added.</p>
      ) : (
        <>
          <div
            onDragOver={(e) => (e.preventDefault(), setDragging(true))}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              upload([...e.dataTransfer.files]);
            }}
            className={`rounded border-2 border-dashed p-4 text-center text-sm ${dragging ? "border-gold bg-amber-50" : "border-gray-300"}`}
          >
            <p className="text-gray-600">
              Drop photos or video previews here, or{" "}
              <button type="button" className="font-medium text-blue-700 underline" onClick={() => input.current?.click()} disabled={g.reservationStatus !== "reserved"}>
                choose files
              </button>
              .
            </p>
            <p className="mt-1 text-xs text-gray-500">
              Photos are scaled to 2,000 px and watermarked in this browser before upload; the originals stay on your computer. Videos: MP4, MOV or WebM up to 500 MB.
            </p>
            <input
              ref={input}
              type="file"
              multiple
              accept="image/*,video/mp4,video/quicktime,video/webm"
              className="sr-only"
              data-testid="proof-files"
              onChange={(e) => {
                upload([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </div>
          {jobs.length > 0 && (
            <ul className="space-y-1 text-sm" aria-live="polite">
              {jobs.map((j, k) => (
                <li key={k} className="flex flex-wrap items-center gap-2">
                  <Upload className="h-3.5 w-3.5 text-gray-400" aria-hidden />
                  <span className="max-w-[16rem] truncate">{j.name}</span>
                  <span className={j.state === "failed" ? "text-red-700" : j.state === "done" ? "text-green-700" : "text-gray-500"}>
                    {j.state === "uploading" ? `uploading ${Math.round(j.progress * 100)}%` : j.state === "failed" ? j.error : j.state}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {g.proofs.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="staff-proofs">
          {g.proofs.map((p, i) => (
            <li key={p.id} className={`rounded border bg-white ${p.hidden ? "opacity-60" : ""}`} data-testid="staff-proof">
              <a href={p.url} target="_blank" rel="noreferrer" className="block">
                {p.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.thumbUrl ?? p.url} alt={`Proof ${p.reference}`} loading="lazy" className="aspect-[4/5] w-full rounded-t object-cover" />
                ) : (
                  <span className="flex aspect-[4/5] w-full items-center justify-center rounded-t bg-gray-900 text-white">
                    <Play className="h-8 w-8" aria-hidden />
                    <span className="sr-only">Video</span>
                  </span>
                )}
              </a>
              <div className="space-y-1 p-2 text-xs">
                <p className="flex items-center justify-between gap-1">
                  <span className="font-medium">{p.reference}</span>
                  <span className="flex items-center gap-1">
                    {p.selected && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-gold px-1 text-[10px] font-semibold uppercase text-black">
                        <Check className="h-3 w-3" aria-hidden />
                        Chosen
                      </span>
                    )}
                    {p.complimentary && <span className="rounded bg-green-100 px-1 text-[10px] font-semibold uppercase text-green-800">Free</span>}
                    {p.favourite && <Heart className="h-3.5 w-3.5 text-gold" fill="currentColor" aria-label="Customer favourite" />}
                  </span>
                </p>
                {p.status === "uploading" && <p className="text-amber-700">Upload not finished</p>}
                {p.comment && (
                  <p className="rounded bg-amber-50 p-1 text-amber-900">
                    <MessageSquare className="mr-1 inline h-3 w-3" aria-hidden />
                    {p.comment}
                  </p>
                )}
                <div className="flex items-center gap-1">
                  <button type="button" className="rounded p-1 hover:bg-gray-100 disabled:opacity-30" disabled={busy || i === 0} aria-label={`Move ${p.reference} earlier`} onClick={() => act(() => api(`${base}/proofs/${p.id}`, { method: "PATCH", json: { move: "earlier" } }), "Moved")}>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className="rounded p-1 hover:bg-gray-100 disabled:opacity-30" disabled={busy || i === g.proofs.length - 1} aria-label={`Move ${p.reference} later`} onClick={() => act(() => api(`${base}/proofs/${p.id}`, { method: "PATCH", json: { move: "later" } }), "Moved")}>
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className="rounded p-1 hover:bg-gray-100" disabled={busy} aria-label={p.hidden ? `Show ${p.reference} to the customer` : `Hide ${p.reference} from the customer`} onClick={() => act(() => api(`${base}/proofs/${p.id}`, { method: "PATCH", json: { hidden: !p.hidden } }), p.hidden ? "Shown to the customer" : "Hidden from the customer")}>
                    {p.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  {p.kind === "image" && (
                    <button
                      type="button"
                      className={`rounded p-1 hover:bg-gray-100 ${p.complimentary ? "text-green-700" : ""}`}
                      disabled={busy}
                      aria-pressed={p.complimentary}
                      aria-label={p.complimentary ? `${p.reference} counts towards the allowance again` : `Give ${p.reference} free of charge`}
                      title="Complimentary: doesn’t count towards the allowance"
                      onClick={() => act(() => api(`${base}/proofs/${p.id}`, { method: "PATCH", json: { complimentary: !p.complimentary } }), p.complimentary ? "Counts again" : "Marked complimentary")}
                    >
                      <Gift className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="ml-auto rounded p-1 text-red-700 hover:bg-red-50"
                    disabled={busy}
                    aria-label={`Remove ${p.reference}`}
                    onClick={() => window.confirm(`Remove proof ${p.reference}? Its file is deleted.`) && act(() => api(`${base}/proofs/${p.id}`, { method: "DELETE" }), "Proof removed")}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {(() => {
        const s = g.selection;
        const chosen = g.proofs.filter((p) => p.selected && p.kind === "image" && !p.hidden).map((p) => p.reference);
        return (
          <div className="space-y-2 rounded border p-3 text-sm" data-testid="selection-panel">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-semibold">Selection</h4>
              <Pill className={s.state === "choosing" ? "bg-gray-100 text-gray-800" : s.state === "awaiting_payment" || s.state === "price_to_confirm" ? "bg-amber-100 text-amber-900" : "bg-green-100 text-green-800"}>
                {SELECTION_LABELS[s.state]}
              </Pill>
            </div>
            <p>
              Included <strong>{s.allowance.included}</strong>
              {s.overridden ? ` (set by ${g.allowanceSetBy}${g.allowanceSetAt ? `, ${londonDateTime(g.allowanceSetAt)}` : ""}; the package and add-ons give ${s.fromBooking})` : " (package and add-ons)"}
              {s.allowance.paidExtras > 0 ? ` + ${s.allowance.paidExtras} paid extra` : ""} · chosen <strong>{s.selected}</strong>
              {s.complimentary > 0 ? ` + ${s.complimentary} free` : ""}
              {s.over > 0 ? ` · ${s.over} over${s.estimate ? ` (${gbp(s.estimate.pence)})` : ""}` : ""}
              {s.submittedAt ? ` · sent ${londonDateTime(s.submittedAt)}` : ""}
              {s.request ? ` · extra payment ${gbp(s.request.amountPence)} ${s.request.status}` : ""}
            </p>
            {!s.overridden && s.fromBooking === 0 && (
              <p className="rounded bg-amber-50 p-2 text-amber-900" role="note">
                Nothing included from the package. For a private production, set how many photographs the quote includes before opening the gallery.
              </p>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Included photographs">
                <Input type="number" min={0} max={9999} className="w-28" placeholder={String(s.allowance.included)} value={included} onChange={(e) => setIncluded(e.target.value)} />
              </Field>
              <Button size="sm" variant="outline" disabled={busy || included === ""} onClick={() => act(() => api(base, { method: "PATCH", json: { action: "allowance", included: Number(included) } }), "Included photographs updated").then(() => setIncluded(""))}>
                Set
              </Button>
              {s.overridden && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => api(base, { method: "PATCH", json: { action: "allowance", included: null } }), "Back to the package and add-ons")}>
                  Use the package’s
                </Button>
              )}
              {s.submittedAt && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => window.confirm("Let the customer choose again? An unpaid extra payment is cancelled.") && act(() => api(base, { method: "PATCH", json: { action: "reopen_selection" } }), "The customer can choose again")}>
                  Reopen the selection
                </Button>
              )}
              {s.state === "awaiting_payment" && (
                <Button asChild size="sm" variant="outline">
                  <a href={paymentMailto(g)}>
                    <Mail className="mr-1 h-4 w-4" />
                    Email: payment for extra edits
                  </a>
                </Button>
              )}
            </div>
            {chosen.length > 0 && (
              <p className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                <span>Chosen: {chosen.join(", ")}</span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-blue-700 underline"
                  onClick={() => navigator.clipboard.writeText(chosen.join("\n")).then(() => setCopied(true))}
                >
                  <Copy className="h-3 w-3" aria-hidden />
                  {copied ? "Copied" : "Copy the list for the editor"}
                </button>
              </p>
            )}
          </div>
        );
      })()}

      <div className="flex flex-wrap items-end gap-2 rounded border p-3">
        {g.status === "open" ? (
          <>
            <p className="text-sm">
              Open since {londonDateTime(g.openedAt!)} · customer’s deadline {londonDateTime(g.selectionDueAt!)}
            </p>
            <Button asChild size="sm" variant="outline">
              <a href={mailto(g)}>
                <Mail className="mr-1 h-4 w-4" />
                Email: proofs ready
              </a>
            </Button>
            <Button size="sm" variant="outline" disabled={busy || active} onClick={() => act(() => api(base, { method: "PATCH", json: { action: "close" } }), "Gallery closed")}>
              Close the gallery
            </Button>
            <Field label="New deadline">
              <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !due}
              onClick={() => act(() => api(base, { method: "PATCH", json: { action: "open", selection_due_at: new Date(due).toISOString() } }), "Deadline changed")}
            >
              Change the deadline
            </Button>
          </>
        ) : (
          <>
            <Field label="Customer’s deadline">
              <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
            <Button
              size="sm"
              disabled={busy || active || !!g.cannotOpen}
              onClick={() => act(() => api(base, { method: "PATCH", json: { action: "open", selection_due_at: due ? new Date(due).toISOString() : undefined } }), "Proofs opened to the customer")}
            >
              Open to the customer
            </Button>
            {g.cannotOpen && <p className="w-full text-xs text-gray-600">{g.cannotOpen}</p>}
          </>
        )}
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}
