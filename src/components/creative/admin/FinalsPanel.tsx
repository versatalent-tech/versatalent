"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, Mail, RefreshCw, Send, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, api, errorMessage } from "@/components/crm/shared";
import { Pill, londonDateTime } from "./shared";
import { put } from "./GalleryPanel";
import { FINAL_IMAGE_MAX_BYTES, FINAL_IMAGE_TYPES, FINAL_VIDEO_MAX_BYTES, FINAL_VIDEO_TYPES } from "@/lib/creative/delivery";
import type { RegisteredFinal, StaffDelivery, StaffFinal } from "@/lib/db/repositories/creative-finals";

type Job = { name: string; state: "waiting" | "uploading" | "checking" | "done" | "failed"; progress: number; error?: string };

const ACCEPTED = [...FINAL_IMAGE_TYPES, ...FINAL_VIDEO_TYPES] as readonly string[];

export function fileSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** Some systems don't give a type for TIFF or MOV files; go by the name */
function typeOf(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.toLowerCase().split(".").pop();
  return ({ tif: "image/tiff", tiff: "image/tiff", mov: "video/quicktime", mp4: "video/mp4", webm: "video/webm", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as Record<string, string>)[ext ?? ""] ?? "";
}

function readyMailto(d: StaffDelivery) {
  const link = `${window.location.origin}/creative/bookings/${d.reference}/content`;
  const body = [
    `Hello ${d.customer.name},`,
    "",
    "Your edited content from your VersaTalent Creative production is ready to download.",
    "",
    `Download it here (sign in with your account): ${link}`,
    "",
    "You can download files one at a time or all together. If anything needs changing, you can ask us from the same page.",
    "",
    "Best wishes,",
    "VersaTalent Creative",
  ].join("\n");
  return `mailto:${encodeURIComponent(d.customer.email)}?subject=${encodeURIComponent(`Your content is ready – ${d.reference}`)}&body=${encodeURIComponent(body)}`;
}

function finalState(f: StaffFinal): { label: string; className: string } {
  if (f.status === "uploading") return { label: "Uploading", className: "bg-gray-100 text-gray-700" };
  if (!f.approvedAt) return { label: f.replacesId ? "Replacement: awaiting approval" : "Awaiting approval", className: "bg-amber-100 text-amber-900" };
  return { label: f.firstDownloadedAt ? "Delivered · downloaded" : "Delivered", className: "bg-green-100 text-green-800" };
}

/**
 * Final files for one booking (step 5c). Admins and managers upload the
 * full-resolution edits straight to storage, send them for review, and an
 * approver releases them to the customer.
 */
export function FinalsPanel({ bookingId }: { bookingId: string }) {
  const [d, setD] = useState<StaffDelivery | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const input = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState<StaffFinal | null>(null);
  const base = `/api/admin/creative/bookings/${bookingId}/finals`;

  const load = useCallback(() => {
    api<StaffDelivery>(base).then(setD).catch((e) => setError(errorMessage(e)));
  }, [base]);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<StaffDelivery>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      setD(await fn());
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const upload = async (files: File[], replaces: StaffFinal | null = null) => {
    if (!d || files.length === 0) return;
    const set = (i: number, j: Partial<Job>) => setJobs((all) => all.map((x, k) => (k === i ? { ...x, ...j } : x)));
    const offset = jobs.length;
    setJobs((all) => [...all, ...files.map((f) => ({ name: f.name, state: "waiting" as const, progress: 0 }))]);
    setMsg(null);
    for (const [n, file] of files.entries()) {
      const i = offset + n;
      try {
        const type = typeOf(file);
        if (!ACCEPTED.includes(type)) throw new Error("Photos must be JPEG, PNG, TIFF or WebP; videos MP4, MOV or WebM");
        if (file.size > (type.startsWith("image/") ? FINAL_IMAGE_MAX_BYTES : FINAL_VIDEO_MAX_BYTES)) throw new Error("Photos can be up to 200 MB and videos up to 5 GB");
        const reg = await api<RegisteredFinal>(base, {
          method: "POST",
          json: { filename: file.name, content_type: type, size: file.size, replaces_id: replaces?.id ?? null },
        });
        set(i, { state: "uploading" });
        await put(reg.upload.url, file, type, (p) => set(i, { progress: p }));
        set(i, { state: "checking", progress: 1 });
        setD(await api<StaffDelivery>(`${base}/${reg.id}/confirm`, { method: "POST" }));
        set(i, { state: "done" });
      } catch (e) {
        set(i, { state: "failed", error: errorMessage(e) });
      }
    }
    load();
  };

  if (error) return <p role="alert" className="mt-5 text-sm text-red-700">{error}</p>;
  if (!d) return <Loader2 className="mt-5 h-5 w-5 animate-spin text-gray-400" />;
  const active = jobs.some((j) => ["waiting", "uploading", "checking"].includes(j.state));
  const waiting = d.finals.filter((f) => f.status === "ready" && !f.approvedAt).length;
  const open = d.revisions.filter((r) => r.status === "open");

  return (
    <section aria-labelledby={`finals-heading-${bookingId}`} className="mt-5 space-y-3" data-testid="finals-panel">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`finals-heading-${bookingId}`} className="font-semibold">Final files</h3>
        <Pill className={d.deliveredAt ? "bg-green-100 text-green-800" : d.reviewRequestedAt ? "bg-amber-100 text-amber-900" : "bg-gray-100 text-gray-800"}>
          {d.deliveredAt ? `Delivered ${londonDateTime(d.deliveredAt)}` : d.reviewRequestedAt ? "In quality review" : "Not delivered"}
        </Pill>
        {open.length > 0 && <Pill className="bg-red-100 text-red-800">Change requested</Pill>}
      </div>

      {!d.storageReady ? (
        <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">Media storage isn’t set up yet, so final files can’t be added.</p>
      ) : (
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
            Drop the finished files here, or{" "}
            <button type="button" className="font-medium text-blue-700 underline" onClick={() => input.current?.click()}>
              choose files
            </button>
            .
          </p>
          <p className="mt-1 text-xs text-gray-500">
            Full resolution, no watermark: JPEG, PNG, TIFF or WebP up to 200 MB, MP4, MOV or WebM up to 5 GB. Name a file after its proof (for example {d.reference}-003.tif) to link it.
          </p>
          <input
            ref={input}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/tiff,image/webp,video/mp4,video/quicktime,video/webm,.tif,.tiff,.mov"
            className="sr-only"
            data-testid="final-files"
            onChange={(e) => {
              upload([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <input
            ref={replaceInput}
            type="file"
            accept="image/jpeg,image/png,image/tiff,image/webp,video/mp4,video/quicktime,video/webm,.tif,.tiff,.mov"
            className="sr-only"
            aria-label="Replacement file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f && replacing) upload([f], replacing);
              setReplacing(null);
            }}
          />
        </div>
      )}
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

      {d.missing.length > 0 && (
        <p className="rounded bg-amber-50 p-2 text-sm text-amber-900" role="note">
          Chosen proofs with no final yet: {d.missing.join(", ")}
        </p>
      )}

      {d.finals.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="finals-table">
            <thead className="text-xs uppercase text-gray-500">
              <tr>
                <th className="py-1 pr-2">#</th>
                <th className="py-1 pr-2">File</th>
                <th className="py-1 pr-2">From proof</th>
                <th className="py-1 pr-2">Status</th>
                <th className="py-1">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {d.finals.map((f) => {
                const st = finalState(f);
                return (
                  <tr key={f.id} className="border-t align-top" data-testid="staff-final">
                    <td className="py-1.5 pr-2">{f.number}</td>
                    <td className="py-1.5 pr-2">
                      <span className="block max-w-[14rem] truncate font-medium">{f.filename}</span>
                      <span className="text-xs text-gray-500">
                        {fileSize(f.sizeBytes)}
                        {f.approvedBy ? ` · approved by ${f.approvedBy}` : f.uploadedBy ? ` · added by ${f.uploadedBy}` : ""}
                      </span>
                    </td>
                    <td className="py-1.5 pr-2">
                      <select
                        aria-label={`Proof for ${f.filename}`}
                        className="rounded border px-1 py-0.5 text-xs"
                        value={f.proofId ?? ""}
                        disabled={busy}
                        onChange={(e) => act(() => api(`${base}/${f.id}`, { method: "PATCH", json: { proof_id: e.target.value || null } }), "Linked")}
                      >
                        <option value="">None</option>
                        {d.proofs.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.reference.slice(-3)}
                            {p.selected ? " (chosen)" : ""}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 pr-2">
                      <Pill className={st.className}>{st.label}</Pill>
                    </td>
                    <td className="py-1.5">
                      <span className="flex items-center gap-1">
                        {f.viewUrl && (
                          <a href={f.viewUrl} target="_blank" rel="noreferrer" className="rounded p-1 hover:bg-gray-100" aria-label={`Open ${f.filename}`}>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {f.approvedAt && d.storageReady && (
                          <button
                            type="button"
                            className="rounded p-1 hover:bg-gray-100"
                            aria-label={`Replace ${f.filename}`}
                            title="Upload a replacement: the customer keeps this one until it’s approved"
                            disabled={busy || active}
                            onClick={() => {
                              setReplacing(f);
                              replaceInput.current?.click();
                            }}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="rounded p-1 text-red-700 hover:bg-red-50"
                          aria-label={`Remove ${f.filename}`}
                          disabled={busy}
                          onClick={() =>
                            window.confirm(f.approvedAt ? `Remove ${f.filename}? The customer will no longer be able to download it.` : `Remove ${f.filename}?`) &&
                            act(() => api(`${base}/${f.id}`, { method: "DELETE" }), "File removed")
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded border p-3 text-sm">
        <Button size="sm" variant="outline" disabled={busy || active || waiting === 0} onClick={() => act(() => api(base, { method: "PATCH", json: { action: "request_review" } }), "Sent for review")}>
          <Send className="mr-1 h-4 w-4" />
          Send for review{waiting ? ` (${waiting})` : ""}
        </Button>
        <Button
          size="sm"
          disabled={busy || active || !!d.blocked}
          onClick={() =>
            window.confirm(`Approve ${waiting} ${waiting === 1 ? "file" : "files"} and make them available to ${d.customer.name}?`) &&
            act(() => api(base, { method: "PATCH", json: { action: "approve" } }), "Delivered to the customer")
          }
        >
          <CheckCircle2 className="mr-1 h-4 w-4" />
          Approve and deliver
        </Button>
        {d.deliveredAt && (
          <Button asChild size="sm" variant="outline">
            <a href={readyMailto(d)}>
              <Mail className="mr-1 h-4 w-4" />
              Email: your content is ready
            </a>
          </Button>
        )}
        <span className="text-gray-600">
          {[
            d.reviewRequestedAt ? `Sent for review by ${d.reviewRequestedBy ?? "staff"}, ${londonDateTime(d.reviewRequestedAt)}.` : "",
            d.blocked && waiting > 0 ? `Can’t deliver yet: ${d.blocked.charAt(0).toLowerCase()}${d.blocked.slice(1)}.` : "",
          ]
            .filter(Boolean)
            .join(" ")}
        </span>
      </div>

      {d.revisions.length > 0 && (
        <div className="space-y-2 rounded border p-3 text-sm" data-testid="revisions">
          <h4 className="font-semibold">Change requests</h4>
          {d.revisions.map((r) => (
            <div key={r.id} className="border-t pt-2 first:border-t-0 first:pt-0">
              <p>
                <span className="font-medium">{r.about}</span> · {londonDateTime(r.createdAt)}
              </p>
              <p className="whitespace-pre-wrap text-gray-800">{r.comment}</p>
              {r.status === "answered" ? (
                <p className="mt-1 text-gray-600">
                  Reply from {r.answeredBy}: <span className="whitespace-pre-wrap">{r.answer}</span>
                </p>
              ) : (
                <div className="mt-1 flex flex-wrap items-end gap-2">
                  <Field label="Reply to the customer">
                    <textarea
                      className="w-full min-w-[16rem] rounded border px-2 py-1"
                      rows={2}
                      maxLength={2000}
                      value={answers[r.id] ?? ""}
                      onChange={(e) => setAnswers((a) => ({ ...a, [r.id]: e.target.value }))}
                    />
                  </Field>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !(answers[r.id] ?? "").trim()}
                    onClick={() => act(() => api(`${base}/revisions/${r.id}`, { method: "PATCH", json: { answer: answers[r.id] } }), "Reply saved")}
                  >
                    Reply
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>
          {msg.text}
        </p>
      )}
    </section>
  );
}
