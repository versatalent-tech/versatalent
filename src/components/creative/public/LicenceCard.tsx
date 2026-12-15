"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { FormError, buttonClass, inputClass } from "./AccountForms";
import { USAGE_KINDS, USAGE_LABELS, type UsageKind } from "@/lib/creative/licence";
import type { Licence } from "@/lib/db/repositories/creative-licences";

const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
const gbp = (pence: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: pence % 100 ? 2 : 0 }).format(pence / 100);

async function send(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init }).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(json?.error ?? "Something went wrong. Please try again.");
  return json?.data;
}

const STATUS: Record<string, string> = {
  open: "With our team",
  quoted: "Priced: pay below to add it to your licence",
  granted: "Added to your licence",
  declined: "Not available",
  withdrawn: "Withdrawn",
};

/** The booking's content licence, and asking to use the content more widely (step 5d) */
export function LicenceCard({ initial }: { initial: Licence }) {
  const [l, setL] = useState(initial);
  const [kinds, setKinds] = useState<UsageKind[]>([]);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const base = `/api/creative/bookings/${l.reference}/licence/requests`;

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("ask");
    setError(null);
    try {
      setL(await send(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kinds, details }) }));
      setKinds([]);
      setDetails("");
      setAsking(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const withdraw = async (id: string) => {
    if (!window.confirm("Withdraw this request?")) return;
    setBusy(id);
    setError(null);
    try {
      setL(await send(`${base}/${id}`, { method: "DELETE" }));
      // A withdrawn price leaves the payments list: reload so it updates
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="licence-heading" className="space-y-4 border border-white/15 p-5" data-testid="licence-card">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="licence-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">
            Content licence
          </h2>
          <p className="mt-2 font-creative-display text-3xl tracking-wide" data-testid="licence-status">
            {l.active ? `Active until ${longDay(l.endsOn)}` : `Ended ${longDay(l.endsOn)}`}
          </p>
          <p className="mt-1 max-w-2xl text-sm text-gray-300">{l.coverage}</p>
          {l.extensions.map((x, i) => (
            <p key={i} className="mt-1 max-w-2xl text-sm text-gray-300">
              Added: {x.text}
              {x.endsOn ? ` (until ${longDay(x.endsOn)})` : ""}
            </p>
          ))}
        </div>
        <Link href={`/creative/bookings/${l.reference}/licence`} className="border border-white/25 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white hover:border-gold">
          View or print your licence
        </Link>
      </div>

      {error && <FormError>{error}</FormError>}

      {l.requests.length > 0 && (
        <ul className="space-y-2 text-sm" data-testid="usage-requests">
          {l.requests.map((r) => (
            <li key={r.id} className="border-t border-white/10 pt-2">
              <p className="text-white">
                {r.kindLabels.join(", ")} · <span className="text-gray-300">{STATUS[r.status]}</span>
              </p>
              <p className="text-gray-400">{r.details}</p>
              {r.status === "quoted" && r.pricePence && (
                <p className="text-gray-300">
                  {gbp(r.pricePence)} for: {r.grantText}
                  {r.grantEndsOn ? ` (until ${longDay(r.grantEndsOn)})` : ""}
                </p>
              )}
              {r.status === "declined" && r.staffNote && <p className="text-gray-300">Our reply: {r.staffNote}</p>}
              {(r.status === "open" || r.status === "quoted") && (
                <button type="button" onClick={() => withdraw(r.id)} disabled={busy !== null} className="mt-1 text-xs text-gold underline">
                  Withdraw this request
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {l.canAsk &&
        (asking ? (
          <form onSubmit={ask} className="space-y-3" data-testid="usage-form">
            <fieldset>
              <legend className="text-sm text-gray-300">What would you like to add?</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {USAGE_KINDS.map((k) => (
                  <label key={k} className="flex items-center gap-2 text-sm text-white">
                    <input
                      type="checkbox"
                      checked={kinds.includes(k)}
                      onChange={(e) => setKinds((all) => (e.target.checked ? [...all, k] : all.filter((x) => x !== k)))}
                      className="h-4 w-4 accent-gold"
                    />
                    {USAGE_LABELS[k]}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block text-sm text-gray-300">
              Where, how long, and anything else we should know
              <textarea className={inputClass} rows={3} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-3">
              <button type="submit" className={buttonClass} disabled={busy !== null || kinds.length === 0 || details.trim().length < 3}>
                {busy === "ask" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                Send request
              </button>
              <button type="button" className="text-sm text-gray-300 underline" onClick={() => setAsking(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className="text-sm text-gold underline">
            Need to use your content more widely? Ask us for extended usage
          </button>
        ))}
    </section>
  );
}
