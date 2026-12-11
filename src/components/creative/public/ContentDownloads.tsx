"use client";

import { useState } from "react";
import { Download, FileImage, FileVideo, Loader2 } from "lucide-react";
import { FormError, buttonClass, inputClass } from "./AccountForms";
import { zipStream, uniqueNames, type ZipEntry } from "@/lib/creative/zip-writer";
import type { CustomerDelivery, FinalFile } from "@/lib/db/repositories/creative-finals";

async function send(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init }).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(json?.error ?? "Something went wrong. Please try again.");
  return json?.data;
}

/** Browsers without a save-to-disk stream build the ZIP in memory: keep that sensible */
const IN_MEMORY_LIMIT = 2 * 1024 ** 3;

function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

async function* chunks(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

type SavePicker = (o: { suggestedName: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<{
  createWritable(): Promise<{ write(d: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>;
}>;

/**
 * The customer's finished files (step 5c): one at a time through 15-minute
 * links, or all together as a ZIP made in this browser, and a way to ask
 * for a change.
 */
export function ContentDownloads({ initial }: { initial: CustomerDelivery }) {
  const [d, setD] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [comment, setComment] = useState("");
  const [about, setAbout] = useState("");
  const [sent, setSent] = useState(false);
  const base = `/api/creative/bookings/${d.reference}/content`;

  const link = (f: FinalFile) => send(`${base}/${f.id}/link`, { method: "POST" }) as Promise<{ url: string }>;

  const one = async (f: FinalFile) => {
    setBusy(f.id);
    setError(null);
    try {
      const { url } = await link(f);
      window.location.assign(url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const all = async () => {
    setError(null);
    const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
    if (!picker && d.totalBytes > IN_MEMORY_LIMIT) {
      setError("These files are too large to put together in this browser. Download them one at a time, or use Chrome or Edge.");
      return;
    }
    let out: Awaited<ReturnType<Awaited<ReturnType<SavePicker>>["createWritable"]>> | null = null;
    if (picker) {
      try {
        out = await (await picker({ suggestedName: `${d.reference}.zip`, types: [{ description: "ZIP archive", accept: { "application/zip": [".zip"] } }] })).createWritable();
      } catch {
        return; // They closed the save dialog
      }
    }
    setBusy("all");
    let done = 0;
    setProgress({ done, total: d.totalBytes });
    const names = uniqueNames(d.files.map((f) => f.filename));
    async function* entries(): AsyncGenerator<ZipEntry> {
      for (const [i, f] of d.files.entries()) {
        // A fresh link for each file, so a long download never outlives its links
        const { url } = await link(f);
        const res = await fetch(url);
        if (!res.ok || !res.body) throw new Error(`${f.filename} couldn’t be downloaded. Please try again.`);
        yield { name: names[i], data: chunks(res.body) };
      }
    }
    const parts: Uint8Array[] = [];
    try {
      for await (const part of zipStream(entries())) {
        if (out) await out.write(part);
        else parts.push(part);
        done += part.length;
        setProgress({ done: Math.min(done, d.totalBytes), total: d.totalBytes });
      }
      if (out) await out.close();
      else {
        const url = URL.createObjectURL(new Blob(parts as BlobPart[], { type: "application/zip" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `${d.reference}.zip`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (e) {
      await out?.abort().catch(() => undefined);
      setError((e as Error).message);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("revision");
    setError(null);
    try {
      setD(await send(`${base}/revisions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ comment, final_id: about || null }) }));
      setComment("");
      setAbout("");
      setSent(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-8">
      {error && <FormError>{error}</FormError>}
      {d.warning && d.keepUntil && (
        <p className="border border-gold/60 p-4 text-sm font-semibold text-gold" role="note" data-testid="retention-warning">
          Download your files before {new Date(d.keepUntil).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" })}: they’ll be
          removed after that.
        </p>
      )}
      <section aria-labelledby="files-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="files-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">
            {d.files.length} {d.files.length === 1 ? "file" : "files"} · {size(d.totalBytes)}
          </h2>
          <button type="button" onClick={all} disabled={busy !== null} className={buttonClass} data-testid="download-all">
            {busy === "all" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
            Download all
          </button>
        </div>
        {progress && (
          <div role="progressbar" aria-label="Preparing your download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress.done / Math.max(1, progress.total)) * 100)} className="h-1 bg-white/10">
            <div className="h-1 bg-gold transition-all" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
          </div>
        )}
        <ul className="divide-y divide-white/10 border border-white/15" data-testid="final-list">
          {d.files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-3" data-testid="final">
              <span className="flex min-w-0 items-center gap-3">
                {f.contentType.startsWith("video/") ? <FileVideo className="h-5 w-5 shrink-0 text-gold" aria-hidden /> : <FileImage className="h-5 w-5 shrink-0 text-gold" aria-hidden />}
                <span className="min-w-0">
                  <span className="block truncate text-white">{f.filename}</span>
                  <span className="text-xs text-gray-400">
                    {size(f.sizeBytes)}
                    {f.proofReference ? ` · from proof ${f.proofReference.slice(-3)}` : ""}
                  </span>
                </span>
              </span>
              <button
                type="button"
                onClick={() => one(f)}
                disabled={busy !== null}
                aria-label={`Download ${f.filename}`}
                className="inline-flex items-center gap-2 border border-white/25 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-white hover:border-gold"
              >
                {busy === f.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
                Download
              </button>
            </li>
          ))}
        </ul>
        <p className="text-sm text-gray-400">
          Download links are made for you when you click and last 15 minutes. “Download all” puts the files together in your browser, which can take a while for videos.
        </p>
      </section>

      <section aria-labelledby="changes-heading" className="space-y-3">
        <h2 id="changes-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">
          Need something changed?
        </h2>
        {d.canAskRevision ? (
          <form onSubmit={ask} className="space-y-3" data-testid="revision-form">
            <label className="block text-sm text-gray-300">
              Which file
              <select className={inputClass} value={about} onChange={(e) => setAbout(e.target.value)}>
                <option value="">All files, or more than one</option>
                {d.files.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.filename}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm text-gray-300">
              What you’d like changed
              <textarea className={inputClass} rows={3} maxLength={2000} value={comment} onChange={(e) => (setComment(e.target.value), setSent(false))} />
            </label>
            <button type="submit" className={buttonClass} disabled={busy !== null || comment.trim().length < 3}>
              {busy === "revision" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Send request
            </button>
          </form>
        ) : (
          <p className="text-sm text-gray-300">We have your request and we’ll reply here. You can send another once we have.</p>
        )}
        {sent && (
          <p role="status" className="text-sm text-green-400">
            Request sent. We’ll reply here.
          </p>
        )}
        {d.revisions.length > 0 && (
          <ul className="space-y-3" data-testid="revision-list">
            {d.revisions.map((r) => (
              <li key={r.id} className="border border-white/15 p-4 text-sm">
                <p className="text-gray-400">
                  {r.about} · {new Date(r.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" })}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-white">{r.comment}</p>
                <p className="mt-2 text-gray-300">{r.status === "answered" ? <>Our reply: <span className="whitespace-pre-wrap">{r.answer}</span></> : "Waiting for our reply"}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
