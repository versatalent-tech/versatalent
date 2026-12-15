"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImageIcon, Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, api, errorMessage } from "@/components/crm/shared";
import { Pill, gbp, londonDateTime } from "./shared";
import { CONDITION_LABELS, GARMENT_STATUS_LABELS, ISSUE_KIND_LABELS, OUTCOME_LABELS } from "@/lib/creative/garments";
import type { GarmentIssue, GarmentView } from "@/lib/db/repositories/creative-garments";

const STATUS_STYLES: Record<string, string> = {
  not_registered: "bg-gray-100 text-gray-700",
  awaiting_shipment: "bg-gray-100 text-gray-800",
  in_transit: "bg-blue-100 text-blue-800",
  received: "bg-green-100 text-green-800",
  issue: "bg-red-100 text-red-800",
  returning: "bg-blue-100 text-blue-800",
  returned: "bg-green-100 text-green-800",
};
const select = "h-9 rounded-md border border-input bg-background px-2 text-sm";

type Row = { received: string; condition: string; notes: string; location: string };

/** Mailto texts for each stage: staff send them from their own mailbox */
function mailto(email: string, name: string, v: GarmentView, kind: "instructions" | "received" | "issue" | "returned") {
  const link = `${window.location.origin}/creative/bookings/${v.reference}/garments`;
  const hi = `Hi ${name.split(" ")[0]},`;
  const bodies = {
    instructions: [
      hi,
      `Thanks for booking a remote production with VersaTalent Creative (${v.reference}).`,
      `Please add the items you're sending on your booking page, then post them to:\n${v.settings.address}`,
      v.dueAt ? `They need to reach us by ${londonDateTime(v.dueAt)}.` : "",
      v.settings.instructions,
      `Your booking page: ${link}`,
    ],
    received: [
      hi,
      `Your items for ${v.reference} have arrived and we've checked them in:`,
      v.items.map((i) => `- ${i.name}: ${i.receivedQuantity ?? 0} of ${i.quantity}, ${i.condition ? CONDITION_LABELS[i.condition].toLowerCase() : "not checked"}`).join("\n"),
      `Details on your booking page: ${link}`,
    ],
    issue: [
      hi,
      `When we checked in your items for ${v.reference}, we found a problem:`,
      v.issues
        .filter((i) => i.status !== "closed")
        .map((i) => `- ${ISSUE_KIND_LABELS[i.kind]}${i.garmentName ? ` (${i.garmentName})` : ""}: ${i.description}`)
        .join("\n"),
      `We'll be in touch about what happens next. Details on your booking page: ${link}`,
    ],
    returned: [
      hi,
      `We've sent your items for ${v.reference} back to you${v.shipment?.returnCourier ? ` with ${v.shipment.returnCourier}` : ""}. Tracking: ${v.shipment?.returnTracking ?? ""}.`,
      `Thank you for working with VersaTalent Creative.`,
    ],
  };
  const subjects = {
    instructions: `Sending your items for ${v.reference}`,
    received: `We've received your items (${v.reference})`,
    issue: `About your items (${v.reference})`,
    returned: `Your items are on their way back (${v.reference})`,
  };
  return `mailto:${email}?subject=${encodeURIComponent(subjects[kind])}&body=${encodeURIComponent(bodies[kind].filter(Boolean).join("\n\n"))}`;
}

function IssueEditor({ issue, base, onDone }: { issue: GarmentIssue; base: string; onDone: (msg: string, ok: boolean) => void }) {
  const [d, setD] = useState({
    outcome: issue.outcome,
    agreed: issue.agreedPence === null ? "" : (issue.agreedPence / 100).toFixed(2),
    reason: issue.overValueReason ?? "",
    notes: issue.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const save = async (status?: string) => {
    setBusy(true);
    try {
      await api(`${base}/issues/${issue.id}`, {
        method: "PATCH",
        json: {
          outcome: d.outcome,
          agreed_pence: d.agreed === "" ? null : Math.round(Number(d.agreed) * 100),
          over_value_reason: d.reason || null,
          notes: d.notes || null,
          ...(status ? { status } : {}),
        },
      });
      onDone(status === "closed" ? "Issue closed" : status === "agreed" ? "Outcome agreed" : "Issue saved", true);
    } catch (e) {
      onDone(errorMessage(e), false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 rounded border p-3 text-sm" data-testid="garment-issue">
      <div className="flex flex-wrap items-center gap-2">
        <strong>{ISSUE_KIND_LABELS[issue.kind]}</strong>
        {issue.garmentName && <span>{issue.garmentName}</span>}
        <Pill className={issue.status === "closed" ? "bg-gray-100 text-gray-700" : issue.status === "agreed" ? "bg-blue-100 text-blue-800" : "bg-red-100 text-red-800"}>{issue.status}</Pill>
        <span className="text-gray-500">
          found {londonDateTime(issue.foundAt)}
          {issue.createdBy ? ` by ${issue.createdBy}` : ""}
          {issue.declaredValuePence !== null ? ` · declared ${gbp(issue.declaredValuePence)}` : ""}
        </span>
      </div>
      <p className="whitespace-pre-line">{issue.description}</p>
      {issue.status !== "closed" ? (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Outcome">
              <select className={select} value={d.outcome} onChange={(e) => setD({ ...d, outcome: e.target.value })}>
                {Object.entries(OUTCOME_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </Field>
            <Field label="Amount agreed (£)">
              <Input type="number" min={0} step="0.01" value={d.agreed} onChange={(e) => setD({ ...d, agreed: e.target.value })} />
            </Field>
            <Field label="Why more than declared" hint="Only if above the declared value">
              <Input value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} />
            </Field>
          </div>
          <Field label="Notes (staff only)">
            <Textarea rows={2} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => save()}>Save</Button>
            {issue.status === "open" && <Button size="sm" variant="outline" disabled={busy} onClick={() => save("agreed")}>Mark agreed</Button>}
            <Button size="sm" disabled={busy} onClick={() => save("closed")}>Close the issue</Button>
          </div>
        </>
      ) : (
        <p className="text-gray-600">
          {OUTCOME_LABELS[issue.outcome]}
          {issue.agreedPence !== null ? `, ${gbp(issue.agreedPence)}` : ""} · closed {issue.closedAt && londonDateTime(issue.closedAt)}
          {issue.notes ? ` · ${issue.notes}` : ""}
        </p>
      )}
    </div>
  );
}

/** Garments for a remote booking: receive, condition, issues, return */
/**
 * Staff garment handling for one booking. In crew mode (road managers on the day, step 4e)
 * there are no customer emails and no outcomes or amounts on issues: those stay with managers.
 */
export function GarmentPanel({ bookingId, email = "", name = "", crew = false }: { bookingId: string; email?: string; name?: string; crew?: boolean }) {
  const [v, setV] = useState<GarmentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [expected, setExpected] = useState("");
  const [ret, setRet] = useState({ packaging: "", courier: "", tracking: "" });
  const [issue, setIssue] = useState({ garment: "", kind: "damaged", description: "" });
  const photoTarget = useRef<{ garmentId?: string; issueId?: string; kind: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const base = `/api/admin/creative/bookings/${bookingId}/garments`;

  const load = useCallback(() => {
    api<GarmentView>(base)
      .then((g) => {
        setV(g);
        setRows(
          Object.fromEntries(
            g.items.map((i) => [
              i.id,
              { received: String(i.receivedQuantity ?? i.quantity), condition: i.condition ?? "good", notes: i.conditionNotes ?? "", location: i.storageLocation ?? "" },
            ])
          )
        );
        setExpected(g.shipment?.expectedOn ?? "");
        setRet({ packaging: g.shipment?.returnPackaging ?? "", courier: g.shipment?.returnCourier ?? "", tracking: g.shipment?.returnTracking ?? "" });
      })
      .catch((e) => setError(errorMessage(e)));
  }, [base]);
  useEffect(load, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      load();
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const photo = (target: { garmentId?: string; issueId?: string; kind: string }) => {
    photoTarget.current = target;
    fileInput.current?.click();
  };

  if (error) return <p role="alert" className="mt-5 text-sm text-red-700">{error}</p>;
  if (!v) return <Loader2 className="mt-5 h-5 w-5 animate-spin text-gray-400" />;
  if (!v.applies) return null;
  const s = v.shipment;
  const received = !!s?.receivedAt;
  const open = v.issues.filter((i) => i.status !== "closed");

  return (
    <section aria-labelledby={`garments-admin-heading-${bookingId}`} className="mt-5 space-y-3" data-testid="garment-panel">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`garments-admin-heading-${bookingId}`} className="font-semibold">Garments</h3>
        <Pill className={STATUS_STYLES[v.status]}>{GARMENT_STATUS_LABELS[v.status].replace("Waiting for you to send them", "Waiting for the customer")}</Pill>
        <span className="text-sm text-gray-600">
          {v.dueAt && `due ${londonDateTime(v.dueAt)} · `}declared {gbp(v.declaredTotalPence)} (cover {gbp(v.settings.liabilityCapPence)})
        </span>
      </div>
      {v.uncoveredPence > 0 && (
        <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">{gbp(v.uncoveredPence)} is above the cover: the customer insures it.</p>
      )}
      <ul className="space-y-0.5 text-sm text-gray-700">
        {s?.sentAt && <li>Sent {londonDateTime(s.sentAt)} · {s.inboundCourier ? `${s.inboundCourier} ` : ""}{s.inboundTracking} · terms accepted {s.termsAcceptedAt && londonDateTime(s.termsAcceptedAt)}</li>}
        {received && <li>Received {londonDateTime(s!.receivedAt!)}{s?.receivedBy ? ` by ${s.receivedBy}` : ""}</li>}
        {s?.returnedAt && <li>Returned {londonDateTime(s.returnedAt)} · {s.returnPackaging ? `${s.returnPackaging} · ` : ""}{s.returnCourier ? `${s.returnCourier} ` : ""}{s.returnTracking}{s.returnConfirmedAt ? ` · arrived ${londonDateTime(s.returnConfirmedAt)}` : ""}</li>}
      </ul>

      {!crew && <div className="flex flex-wrap gap-2">
        {(
          [
            ["instructions", "Email: how to send"],
            ...(received ? [["received", "Email: received"]] : []),
            ...(open.length ? [["issue", "Email: issue found"]] : []),
            ...(s?.returnedAt ? [["returned", "Email: returned"]] : []),
          ] as ["instructions" | "received" | "issue" | "returned", string][]
        ).map(([k, label]) => (
          <Button key={k} asChild size="sm" variant="outline">
            <a href={mailto(email, name, v, k)}>
              <Mail className="mr-1 h-4 w-4" />
              {label}
            </a>
          </Button>
        ))}
      </div>}

      {!received && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Expected delivery">
            <Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
          </Field>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api(base, { method: "PATCH", json: { expected_on: expected || null } }), "Saved")}>
            Save date
          </Button>
        </div>
      )}

      {v.items.length === 0 ? (
        <p className="text-sm text-gray-600">No items registered yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-gray-500">
                <th className="py-1 pr-2 font-medium">Item</th>
                <th className="py-1 pr-2 font-medium">Received</th>
                <th className="py-1 pr-2 font-medium">Condition</th>
                <th className="py-1 pr-2 font-medium">Notes</th>
                <th className="py-1 pr-2 font-medium">Stored at</th>
                {received && <th className="py-1 font-medium">Used</th>}
              </tr>
            </thead>
            <tbody>
              {v.items.map((i) => {
                const r = rows[i.id];
                if (!r) return null;
                const set = (p: Partial<Row>) => setRows({ ...rows, [i.id]: { ...r, ...p } });
                const photos = v.photos.filter((p) => p.garmentId === i.id);
                return (
                  <tr key={i.id} className="border-t align-top" data-testid="garment-row">
                    <td className="py-2 pr-2">
                      <p className="font-medium">{i.quantity} × {i.name}</p>
                      <p className="text-xs text-gray-500">
                        {[i.sku, i.size, i.colour, `${gbp(i.declaredValuePence)} each`].filter(Boolean).join(" · ")}
                      </p>
                      {i.handlingNotes && <p className="text-xs text-gray-600">Handling: {i.handlingNotes}</p>}
                      <p className="mt-1 flex flex-wrap gap-2 text-xs">
                        {photos.map((p) => (
                          <a key={p.id} href={`/api/creative/garment-photos/${p.id}`} className="inline-flex items-center gap-1 underline">
                            <ImageIcon className="h-3 w-3" aria-hidden />
                            {p.kind}
                          </a>
                        ))}
                        <button type="button" className="text-blue-700 underline" onClick={() => photo({ garmentId: i.id, kind: "condition" })}>
                          + condition photo
                        </button>
                      </p>
                    </td>
                    <td className="py-2 pr-2">
                      <Input aria-label={`Received of ${i.name}`} className="w-16" type="number" min={0} max={100} value={r.received} onChange={(e) => set({ received: e.target.value })} />
                    </td>
                    <td className="py-2 pr-2">
                      <select aria-label={`Condition of ${i.name}`} className={select} value={r.condition} onChange={(e) => set({ condition: e.target.value })}>
                        {Object.entries(CONDITION_LABELS).map(([k, l]) => (
                          <option key={k} value={k}>{l}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-2">
                      <Input aria-label={`Condition notes for ${i.name}`} value={r.notes} onChange={(e) => set({ notes: e.target.value })} />
                    </td>
                    <td className="py-2 pr-2">
                      <Input aria-label={`Storage for ${i.name}`} className="w-28" value={r.location} onChange={(e) => set({ location: e.target.value })} />
                    </td>
                    {received && (
                      <td className="py-2">
                        <input
                          type="checkbox"
                          aria-label={`${i.name} used in production`}
                          checked={i.usedInProduction}
                          onChange={(e) => run(() => api(base, { method: "PATCH", json: { used: [{ id: i.id, used: e.target.checked }] } }), "Saved")}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Button
            size="sm"
            className="mt-2"
            disabled={busy}
            onClick={() =>
              run(
                () =>
                  api(`${base}/receive`, {
                    method: "POST",
                    json: {
                      items: v.items.map((i) => ({
                        id: i.id,
                        received_quantity: Math.max(0, Math.round(Number(rows[i.id].received)) || 0),
                        condition: rows[i.id].condition,
                        condition_notes: rows[i.id].notes || null,
                        storage_location: rows[i.id].location || null,
                      })),
                    },
                  }),
                received ? "Check-in updated" : "Marked as received"
              )
            }
          >
            {received ? "Update the check-in" : "Mark as received"}
          </Button>
        </div>
      )}

      {(received || v.issues.length > 0) && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Issues</h4>
          {v.issues.length > 0 && (
            <ul className="space-y-2">
              {v.issues.map((i) => (
                <li key={i.id}>
                  {crew ? (
                    <p className="rounded border p-2 text-sm">
                      <strong>{ISSUE_KIND_LABELS[i.kind as keyof typeof ISSUE_KIND_LABELS] ?? i.kind}</strong>
                      {i.garmentName && ` · ${i.garmentName}`}: {i.description} <span className="text-gray-500">({i.status})</span>
                    </p>
                  ) : (
                    <IssueEditor key={`${i.id}:${i.status}:${i.outcome}`} issue={i} base={base} onDone={(text, ok) => (setMsg({ ok, text }), ok && load())} />
                  )}
                  <p className="mt-1 flex flex-wrap gap-2 text-xs">
                    {v.photos.filter((p) => p.issueId === i.id).map((p) => (
                      <a key={p.id} href={`/api/creative/garment-photos/${p.id}`} className="inline-flex items-center gap-1 underline">
                        <ImageIcon className="h-3 w-3" aria-hidden />
                        {p.filename}
                      </a>
                    ))}
                    <button type="button" className="text-blue-700 underline" onClick={() => photo({ issueId: i.id, garmentId: i.garmentId ?? undefined, kind: "issue" })}>
                      + photo
                    </button>
                  </p>
                </li>
              ))}
            </ul>
          )}
          <details className="rounded border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Record an issue</summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Field label="Item">
                <select className={select} value={issue.garment} onChange={(e) => setIssue({ ...issue, garment: e.target.value })}>
                  <option value="">Not one item</option>
                  {v.items.map((i) => (
                    <option key={i.id} value={i.id}>{i.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="What">
                <select className={select} value={issue.kind} onChange={(e) => setIssue({ ...issue, kind: e.target.value })}>
                  {Object.entries(ISSUE_KIND_LABELS).map(([k, l]) => (
                    <option key={k} value={k}>{l}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="What happened">
              <Textarea rows={2} value={issue.description} onChange={(e) => setIssue({ ...issue, description: e.target.value })} />
            </Field>
            <Button
              size="sm"
              className="mt-2"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api(`${base}/issues`, { method: "POST", json: { garment_id: issue.garment || null, kind: issue.kind, description: issue.description } });
                  setIssue({ garment: "", kind: "damaged", description: "" });
                }, "Issue recorded")
              }
            >
              Record the issue
            </Button>
          </details>
        </div>
      )}

      {received && (
        <div className="space-y-2 rounded border p-3">
          <h4 className="text-sm font-semibold">Return</h4>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Packaging">
              <Input value={ret.packaging} onChange={(e) => setRet({ ...ret, packaging: e.target.value })} />
            </Field>
            <Field label="Courier">
              <Input value={ret.courier} onChange={(e) => setRet({ ...ret, courier: e.target.value })} />
            </Field>
            <Field label="Tracking">
              <Input value={ret.tracking} onChange={(e) => setRet({ ...ret, tracking: e.target.value })} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => run(() => api(base, { method: "PATCH", json: { return: { packaging: ret.packaging || null, courier: ret.courier || null, tracking: ret.tracking } } }), "Return recorded")}
            >
              {s?.returnedAt ? "Update the return" : "Record the return"}
            </Button>
            {s?.returnedAt && !s.returnConfirmedAt && (
              <Button size="sm" disabled={busy} onClick={() => run(() => api(base, { method: "PATCH", json: { return_confirmed: true } }), "Return confirmed")}>
                Confirm they arrived
              </Button>
            )}
          </div>
        </div>
      )}

      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label="Garment photo"
        data-testid="admin-garment-photo-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const t = photoTarget.current;
          if (!file || !t) return;
          const form = new FormData();
          form.append("file", file);
          form.append("kind", t.kind);
          if (t.garmentId) form.append("garment_id", t.garmentId);
          if (t.issueId) form.append("issue_id", t.issueId);
          run(async () => {
            const res = await fetch(`${base}/photos`, { method: "POST", body: form });
            const json = await res.json().catch(() => null);
            if (!res.ok) throw new Error(json?.error ?? "Upload failed");
          }, "Photo added").finally(() => {
            if (fileInput.current) fileInput.current.value = "";
          });
        }}
      />
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>
          {msg.text}
        </p>
      )}
    </section>
  );
}
