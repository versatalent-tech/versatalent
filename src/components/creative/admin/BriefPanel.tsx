"use client";

import { useCallback, useEffect, useState } from "react";
import { FileText, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, api, errorMessage } from "@/components/crm/shared";
import { Pill, londonDate, londonDateTime } from "./shared";
import { BRIEF_FIELDS, BRIEF_STATUS_LABELS } from "@/lib/creative/brief";
import type { BriefView } from "@/lib/db/repositories/creative-briefs";

const STATUS_STYLES: Record<string, string> = {
  missing: "bg-gray-100 text-gray-700",
  draft: "bg-gray-100 text-gray-800",
  submitted: "bg-blue-100 text-blue-800",
  changes_requested: "bg-amber-100 text-amber-900",
  approved: "bg-green-100 text-green-800",
};
const LABEL = Object.fromEntries(BRIEF_FIELDS.map((f) => [f.key, f.label]));

/** The booking's creative brief: review, approve or send back, reopen, files */
export function BriefPanel({ bookingId }: { bookingId: string }) {
  const [brief, setBrief] = useState<BriefView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState("");
  const [until, setUntil] = useState({ date: londonDate(new Date(Date.now() + 2 * 86_400_000).toISOString()), time: "18:00" });
  const base = `/api/admin/creative/bookings/${bookingId}/brief`;

  const load = useCallback(() => {
    api<BriefView>(base).then(setBrief).catch((e) => setError(errorMessage(e)));
  }, [base]);
  useEffect(load, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      setComment("");
      load();
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p role="alert" className="mt-5 text-sm text-red-700">{error}</p>;
  if (!brief) return <Loader2 className="mt-5 h-5 w-5 animate-spin text-gray-400" />;
  if (!brief.available && brief.versions.length === 0) return null;

  const waiting = brief.versions[0] && brief.versions[0].decision === null;
  const shown = brief.versions[0]?.content ?? brief.content;
  const locked = !brief.open;

  return (
    <section aria-labelledby="brief-admin-heading" className="mt-5 space-y-3" data-testid="brief-panel">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="brief-admin-heading" className="font-semibold">Creative brief</h3>
        <Pill className={STATUS_STYLES[brief.status]}>{BRIEF_STATUS_LABELS[brief.status]}</Pill>
        <span className="text-sm text-gray-600">
          due {londonDateTime(brief.dueAt)}
          {locked ? " · locked" : brief.unlockedUntil && new Date(brief.unlockedUntil) > new Date(brief.dueAt) ? ` · reopened until ${londonDateTime(brief.unlockedUntil)}` : ""}
        </span>
      </div>

      {brief.changeRequest && (
        <p role="status" className="rounded bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Change requested</strong> {brief.changeRequestedAt && `(${londonDateTime(brief.changeRequestedAt)})`}: {brief.changeRequest}
        </p>
      )}

      {brief.versions.length === 0 ? (
        <p className="text-sm text-gray-600">Not sent yet.{brief.status === "draft" ? " The customer has saved a draft." : ""}</p>
      ) : (
        <details className="rounded border p-3" open={waiting}>
          <summary className="cursor-pointer text-sm font-medium">
            Version {brief.versions[0].version}, sent {londonDateTime(brief.versions[0].submittedAt)}
            {brief.approved && brief.approved.version !== brief.versions[0].version && ` · approved version is ${brief.approved.version}`}
          </summary>
          <dl className="mt-3 space-y-3 text-sm">
            {BRIEF_FIELDS.map((f) =>
              shown[f.key] ? (
                <div key={f.key}>
                  <dt className="font-medium text-gray-600">
                    {f.label}
                    {brief.approved && brief.approved.version !== brief.versions[0].version && brief.approved.content[f.key].trim() !== shown[f.key].trim() && (
                      <span className="ml-2 rounded bg-blue-100 px-1.5 text-xs text-blue-800">changed</span>
                    )}
                  </dt>
                  <dd className="whitespace-pre-line">{shown[f.key]}</dd>
                </div>
              ) : null
            )}
          </dl>
        </details>
      )}
      {brief.status === "draft" && brief.versions.length > 0 && (
        <p className="text-sm text-gray-600">
          The customer is changing it{brief.changedSinceApproved.length ? ` (${brief.changedSinceApproved.map((k) => LABEL[k].toLowerCase()).join(", ")})` : ""}; not sent yet.
        </p>
      )}

      {brief.files.length > 0 && (
        <ul className="space-y-1 text-sm">
          {brief.files.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-2">
              <a href={`/api/creative/brief-files/${f.id}`} className="inline-flex items-center gap-1.5 underline">
                <FileText className="h-4 w-4" aria-hidden />
                {f.filename}
              </a>
              <span className="flex items-center gap-2 text-gray-500">
                {f.caption}
                <button
                  type="button"
                  aria-label={`Remove ${f.filename}`}
                  className="text-red-700"
                  onClick={() => window.confirm(`Remove ${f.filename}?`) && run(() => api(`${base}/files/${f.id}`, { method: "DELETE" }), "File removed")}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {waiting && (
        <div className="space-y-2 rounded border border-blue-200 bg-blue-50 p-3">
          <Field label="Comment for the customer" hint="Needed when asking for changes">
            <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => run(() => api(`${base}/decision`, { method: "POST", json: { approve: true, comment: comment.trim() || null } }), "Brief approved")}>
              Approve version {brief.versions[0].version}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api(`${base}/decision`, { method: "POST", json: { approve: false, comment: comment.trim() } }), "Changes asked for")}>
              Ask for changes
            </Button>
          </div>
        </div>
      )}

      {brief.available && (
        <div className="flex flex-wrap items-end gap-2">
          {locked || brief.unlockedUntil ? (
            <>
              <Field label="Reopen until (date)">
                <Input type="date" value={until.date} onChange={(e) => setUntil({ ...until, date: e.target.value })} />
              </Field>
              <Field label="Time (UK)">
                <Input type="time" value={until.time} onChange={(e) => setUntil({ ...until, time: e.target.value })} />
              </Field>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api(`${base}/unlock`, { method: "POST", json: { until_date: until.date, until_time: until.time } }), "Brief reopened for the customer")}>
                Reopen for the customer
              </Button>
              {brief.unlockedUntil && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api(`${base}/unlock`, { method: "POST", json: { lock: true } }), "Brief locked")}>
                  Lock now
                </Button>
              )}
            </>
          ) : (
            <p className="text-xs text-gray-500">The customer can edit until the deadline; after it you can reopen it here.</p>
          )}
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
