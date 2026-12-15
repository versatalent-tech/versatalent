"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { CustomerPartnership } from "@/lib/db/repositories/creative-partnerships";
import { PERIOD_STATE_LABELS } from "@/lib/creative/partnerships";
import { buttonClass, FormError } from "./AccountForms";
import { gbp, longDate } from "./ui";

const day = (d: string) => longDate(`${d.slice(0, 10)}T12:00:00Z`);

/** The customer's brand partnership: accept an offer, see credits, pay what we've asked for (6c) */
export function PartnershipCard({ partnership: p }: { partnership: CustomerPartnership }) {
  const router = useRouter();
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function post(json: Record<string, unknown>, key: string) {
    setBusy(key);
    setError(null);
    const res = await fetch("/api/creative/partnership", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) {
      setBusy(null);
      setError(body?.error ?? "Something went wrong. Please try again.");
      return null;
    }
    return body?.data ?? {};
  }

  async function onAccept() {
    if (await post({ action: "accept", reference: p.reference, accept_terms: true }, "accept")) {
      setBusy(null);
      router.refresh();
    }
  }

  async function onPay(periodId: string) {
    const data = await post({ action: "pay", period_id: periodId }, periodId);
    if (data?.url) window.location.href = data.url;
  }

  const ended = p.status === "ended" || p.status === "cancelled";
  const toPay = p.periods.filter((x) => x.status === "requested");

  return (
    <section aria-labelledby="partnership-heading" className="border border-gold/60 p-5" data-testid="account-partnership">
      <p className="text-xs uppercase tracking-widest text-gold">Brand partnership · {p.reference}</p>
      <h2 id="partnership-heading" className="font-creative-display text-3xl tracking-wide">{p.plan.name}</h2>
      {p.plan.description && <p className="mt-1 text-gray-300">{p.plan.description}</p>}

      {p.status === "offered" && (
        <div className="mt-4 space-y-4">
          <p>We’d like to offer you this partnership. Read the terms, then accept to start.</p>
          <details className="border border-white/15 p-4" open>
            <summary className="cursor-pointer font-semibold text-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold">The partnership terms</summary>
            <div className="mt-3 space-y-3 whitespace-pre-line text-sm leading-relaxed text-gray-300">{p.termsText}</div>
          </details>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 h-5 w-5 accent-gold" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
            <span>I accept the partnership terms on behalf of {p.customer.brand || "my business"}.</span>
          </label>
          <button className={buttonClass} disabled={!accept || !!busy} onClick={onAccept}>
            {busy === "accept" && <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />}Accept the partnership
          </button>
        </div>
      )}

      {(p.status === "active" || ended) && (
        <>
          {ended && <p className="mt-3 text-gray-300">This partnership has ended{p.credits.available > 0 ? ". You can still use your remaining credits until they expire." : "."}</p>}
          <dl className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-sm text-gray-400">Credits to use</dt>
              <dd className="font-creative-display text-4xl" data-testid="credits-available">{p.credits.available}</dd>
            </div>
            <div>
              <dt className="text-sm text-gray-400">Next credit expires</dt>
              <dd>{p.credits.nextExpiry ? day(p.credits.nextExpiry) : "—"}</dd>
            </div>
            <div>
              <dt className="text-sm text-gray-400">A credit pays for</dt>
              <dd>{p.plan.packageNames.join(", ")}</dd>
            </div>
          </dl>
          {p.plan.earlyBookingDays > 0 && !ended && <p className="mt-3 text-sm text-gray-300">You can book new production days {p.plan.earlyBookingDays} days before everyone else.</p>}

          {toPay.length > 0 && !ended && (
            <div className="mt-5 space-y-2">
              <h3 className="font-semibold">To pay</h3>
              {toPay.map((x) => (
                <div key={x.id} className="flex flex-wrap items-center justify-between gap-3 border border-white/15 p-4">
                  <span>
                    Payment {x.number}: {gbp(x.amountPence)}, due {day(x.dueOn)}
                  </span>
                  <button className={buttonClass} disabled={!!busy} onClick={() => onPay(x.id)}>
                    {busy === x.id && <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />}Pay {gbp(x.amountPence)}
                  </button>
                </div>
              ))}
            </div>
          )}

          <details className="mt-5 text-sm">
            <summary className="cursor-pointer text-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold">Payments and terms</summary>
            <ul className="mt-3 space-y-1 text-gray-300">
              {p.periods.map((x) => (
                <li key={x.id}>
                  Payment {x.number}: {gbp(x.amountPence)}, due {day(x.dueOn)} · {x.status === "scheduled" ? "We’ll ask for it nearer the time" : PERIOD_STATE_LABELS[x.state]}
                </li>
              ))}
            </ul>
            <div className="mt-4 whitespace-pre-line leading-relaxed text-gray-300">{p.termsText}</div>
          </details>
        </>
      )}
      {error && (
        <div className="mt-3">
          <FormError>{error}</FormError>
        </div>
      )}
    </section>
  );
}
