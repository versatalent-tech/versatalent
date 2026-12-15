"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2, Trash2, Upload } from "lucide-react";
import { buttonClass, FormError, inputClass } from "./AccountForms";
import { BRIEF_FIELDS, MAX_BRIEF_FILES, type BriefContent } from "@/lib/creative/brief";
import type { BriefView } from "@/lib/db/repositories/creative-briefs";

const outlineClass =
  "inline-flex items-center justify-center gap-2 border border-white/40 px-6 py-3 text-sm font-semibold uppercase tracking-wider hover:border-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-50";
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

async function send(url: string, init: RequestInit) {
  const res = await fetch(url, init).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(json?.error ?? "Something went wrong. Please try again.");
  return json?.data;
}

/** The brief form, the reference files, and (once locked) a change request */
export function BriefForm({ brief }: { brief: BriefView }) {
  const router = useRouter();
  const [content, setContent] = useState<BriefContent>(brief.content);
  const [busy, setBusy] = useState<"save" | "send" | "file" | "change" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [caption, setCaption] = useState("");
  const [change, setChange] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const base = `/api/creative/bookings/${brief.reference}/brief`;

  const act = async (kind: "save" | "send", fn: () => Promise<unknown>, ok: string) => {
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setDirty(false);
      setNotice(ok);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const json = (method: string) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content }) });

  const upload = async (file: File) => {
    setBusy("file");
    setError(null);
    setNotice(null);
    const form = new FormData();
    form.append("file", file);
    if (caption.trim()) form.append("caption", caption.trim());
    try {
      await send(`${base}/files`, { method: "POST", body: form });
      setCaption("");
      setNotice(`${file.name} added`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const remove = async (id: string, name: string) => {
    if (!window.confirm(`Remove ${name}?`)) return;
    setError(null);
    try {
      await send(`${base}/files/${id}`, { method: "DELETE" });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const files = (
    <section aria-labelledby="files-heading" className="space-y-4 border border-white/15 p-5">
      <h2 id="files-heading" className="font-creative-display text-3xl tracking-wide">Reference files</h2>
      <p className="text-sm text-gray-300">
        Mood boards, product shots, logos. JPEG, PNG, WebP or PDF, up to 5 MB each and {MAX_BRIEF_FILES} files. Only you and the VersaTalent team can see them.
      </p>
      {brief.files.length > 0 ? (
        <ul className="divide-y divide-white/10 border-y border-white/10" data-testid="brief-files">
          {brief.files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <a href={`/api/creative/brief-files/${f.id}`} className="inline-flex items-center gap-2 text-gold underline">
                <FileText className="h-4 w-4" aria-hidden />
                {f.filename}
              </a>
              <span className="flex items-center gap-3 text-gray-400">
                {f.caption && <span className="text-gray-300">{f.caption}</span>}
                {kb(f.sizeBytes)}
                {!f.byCustomer && <span>added by VersaTalent</span>}
                {brief.open && f.byCustomer && (
                  <button type="button" onClick={() => remove(f.id, f.filename)} className="text-gray-300 hover:text-white" aria-label={`Remove ${f.filename}`}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-400">No files yet.</p>
      )}
      {brief.open && brief.files.length < MAX_BRIEF_FILES && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="block min-w-[220px] flex-1 text-sm">
            What it shows (optional)
            <input className={inputClass} value={caption} maxLength={300} onChange={(e) => setCaption(e.target.value)} />
          </label>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="sr-only"
            id="brief-file"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
          <label htmlFor="brief-file" className={`${outlineClass} cursor-pointer`} aria-disabled={busy === "file"}>
            {busy === "file" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
            Add a file
          </label>
        </div>
      )}
    </section>
  );

  if (!brief.open) {
    return (
      <div className="space-y-8">
        <section aria-labelledby="brief-heading" className="space-y-5">
          <h2 id="brief-heading" className="font-creative-display text-3xl tracking-wide">Your brief</h2>
          <dl className="space-y-4">
            {BRIEF_FIELDS.map((f) => (
              <div key={f.key}>
                <dt className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">{f.label}</dt>
                <dd className="mt-1 whitespace-pre-line text-gray-200">{content[f.key] || <span className="text-gray-500">Not given</span>}</dd>
              </div>
            ))}
          </dl>
        </section>
        {files}
        {brief.available && (
          <section aria-labelledby="change-heading" className="space-y-3 border border-white/15 p-5">
            <h2 id="change-heading" className="font-creative-display text-3xl tracking-wide">Need to change something?</h2>
            {brief.changeRequest ? (
              <p role="status" className="text-sm text-gray-300">
                We’ve got your request and will be in touch: “{brief.changeRequest}”
              </p>
            ) : (
              <p className="text-sm text-gray-300">The deadline has passed, so tell us what you’d like to change and the team will get back to you.</p>
            )}
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy("change");
                setError(null);
                try {
                  await send(`${base}/change-request`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: change }) });
                  setChange("");
                  router.refresh();
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  setBusy(null);
                }
              }}
            >
              <label className="block text-sm">
                What would you like to change?
                <textarea className={inputClass} rows={3} required minLength={5} maxLength={2000} value={change} onChange={(e) => setChange(e.target.value)} />
              </label>
              <button type="submit" className={buttonClass} disabled={busy === "change"}>
                {busy === "change" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Send request
              </button>
            </form>
          </section>
        )}
        {error && <FormError>{error}</FormError>}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <form
        className="space-y-6"
        aria-labelledby="brief-heading"
        onSubmit={(e) => {
          e.preventDefault();
          act("send", () => send(`${base}/submit`, json("POST")), "Sent to the team. We’ll review it and let you know here.");
        }}
      >
        <h2 id="brief-heading" className="font-creative-display text-3xl tracking-wide">Your brief</h2>
        {BRIEF_FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className="font-semibold">
              {f.label}
              {(f.key === "objectives" || f.key === "shot_list") && <span className="text-gold"> (needed to send)</span>}
            </span>
            {f.hint && <span className="mt-0.5 block text-sm text-gray-400">{f.hint}</span>}
            <textarea
              className={inputClass}
              rows={f.rows}
              maxLength={f.max}
              value={content[f.key]}
              onChange={(e) => {
                setContent({ ...content, [f.key]: e.target.value });
                setDirty(true);
              }}
            />
          </label>
        ))}
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={buttonClass} disabled={!!busy}>
            {busy === "send" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Send to the team
          </button>
          <button type="button" className={outlineClass} disabled={!!busy} onClick={() => act("save", () => send(base, json("PUT")), "Saved. It isn’t sent until you press Send.")}>
            {busy === "save" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Save draft
          </button>
        </div>
        {dirty && <p className="text-sm text-gray-400">You have unsaved changes.</p>}
        {notice && (
          <p role="status" className="text-sm text-green-300">
            {notice}
          </p>
        )}
        {error && <FormError>{error}</FormError>}
      </form>
      {files}
    </div>
  );
}
