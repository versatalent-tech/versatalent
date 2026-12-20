"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Copy, KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, api, errorMessage } from "@/components/crm/shared";
import { CreativeShell, FeatureOff, Pill, londonDateTime } from "@/components/creative/admin/shared";
import type { CustomerListItem } from "@/lib/db/repositories/creative-customers";

function ResetLink({ customer }: { customer: CustomerListItem }) {
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const make = async () => {
    if (!window.confirm(`Create a new password link for ${customer.name}? Any earlier link stops working.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      setLink(await api<{ url: string; expiresAt: string }>(`/api/admin/creative/customers/${customer.id}/reset-link`, { method: "POST" }));
    } catch (err) {
      setMsg(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const subject = encodeURIComponent("VersaTalent Creative: set a new password");
  const body = link
    ? encodeURIComponent(`Hello ${customer.name},\n\nUse this link to set a new password for your VersaTalent Creative account. It works once and expires in 24 hours:\n\n${link.url}\n\nVersaTalent`)
    : "";
  return (
    <div className="space-y-2">
      <Button size="sm" variant="outline" onClick={make} disabled={busy}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
        Create password link
      </Button>
      {link && (
        <div className="rounded border bg-amber-50 p-3 text-sm" data-testid="reset-link">
          <p className="font-medium">Send this link to {customer.email} yourself. It works once, until {londonDateTime(link.expiresAt)}, and isn’t shown again.</p>
          <p className="mt-1 break-all font-mono text-xs">{link.url}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(link.url).then(() => setMsg("Copied"))}><Copy className="mr-2 h-4 w-4" />Copy</Button>
            <Button size="sm" asChild><a href={`mailto:${customer.email}?subject=${subject}&body=${body}`}>Email it</a></Button>
          </div>
        </div>
      )}
      {msg && <p role="status" className="text-sm text-gray-700">{msg}</p>}
    </div>
  );
}

export default function CreativeCustomersPage() {
  // ?q= opens a search, e.g. from a CRM client's "VersaTalent Creative" card
  const [q, setQ] = useState(useSearchParams().get("q") ?? "");
  const [list, setList] = useState<CustomerListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await api<CustomerListItem[]>(`/api/admin/creative/customers?q=${encodeURIComponent(q)}`));
      setError(null);
    } catch (err) {
      const message = errorMessage(err);
      if (/not switched on/.test(message)) setOff(true);
      else setError(message);
    }
  }, [q]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const linkCrm = async (c: CustomerListItem) => {
    try {
      await api(`/api/admin/creative/customers/${c.id}`, { method: "PATCH", json: { crm: "link" } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const setStatus = async (c: CustomerListItem, status: "active" | "disabled") => {
    if (status === "disabled" && !window.confirm(`Disable ${c.name}'s account? They are signed out and can't sign in until you enable it again. Their bookings are kept.`)) return;
    try {
      await api(`/api/admin/creative/customers/${c.id}`, { method: "PATCH", json: { status } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <CreativeShell title="Customers" subtitle="Accounts customers created to book online. Passwords are never shown; a forgotten one is reset with a one-time link you send.">
      {off && <FeatureOff />}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!off && (
        <div className="mb-4 rounded-lg border bg-white p-3">
          <Field label="Search"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email or brand" /></Field>
        </div>
      )}
      {!off && !list && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {list && (list.length === 0 ? (
        <p className="rounded-lg border bg-white p-6 text-gray-600">No customers yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-white" aria-label="Customers">
          {list.map((c) => (
            <li key={c.id} className="p-4" data-testid={`customer-${c.email}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">
                    {c.name}{c.brand ? `, ${c.brand}` : ""}{" "}
                    {c.status === "disabled" && <Pill className="bg-red-100 text-red-800">Disabled</Pill>}
                  </p>
                  <p className="text-sm text-gray-600">
                    <a className="underline" href={`mailto:${c.email}`}>{c.email}</a>{c.phone ? ` · ${c.phone}` : ""} · joined {londonDateTime(c.createdAt)}
                    {c.lastLoginAt ? ` · last signed in ${londonDateTime(c.lastLoginAt)}` : ""}
                  </p>
                  <p className="text-sm text-gray-600">
                    {c.bookings} booking{c.bookings === 1 ? "" : "s"}{c.liveBookings ? ` (${c.liveBookings} current)` : ""} ·{" "}
                    <Link className="underline" href={`/admin/creative/bookings?customer=${c.id}`}>See bookings</Link>
                    {c.marketingConsent ? " · agreed to news and offers" : ""}
                  </p>
                  <p className="text-sm text-gray-600" data-testid={`customer-crm-${c.id}`}>
                    {c.crm ? (
                      <>
                        In the CRM:{" "}
                        {c.crm.organisationId ? (
                          <Link className="underline" href={`/admin/crm/clients/${c.crm.organisationId}`}>{c.crm.organisationName}</Link>
                        ) : (
                          <Link className="underline" href={`/admin/crm/clients?tab=people&q=${encodeURIComponent(c.email)}`}>{c.name} (private individual)</Link>
                        )}
                      </>
                    ) : (
                      <>
                        Not in the CRM ·{" "}
                        <button type="button" className="underline" onClick={() => linkCrm(c)}>Add to the CRM</button>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setOpenId(openId === c.id ? null : c.id)}>{openId === c.id ? "Close" : "Account"}</Button>
                </div>
              </div>
              {openId === c.id && (
                <div className="mt-3 flex flex-wrap items-start gap-4 border-t pt-3">
                  <ResetLink customer={c} />
                  {c.status === "active" ? (
                    <Button size="sm" variant="outline" className="text-red-700" onClick={() => setStatus(c, "disabled")}>Disable account</Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setStatus(c, "active")}>Enable account</Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      ))}
    </CreativeShell>
  );
}
