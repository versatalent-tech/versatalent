"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { buttonClass, FormError, SignInOrRegister } from "./AccountForms";

/** Send the customer to SumUp for what's due now (holds the session again first) */
export function PayButton({ reference, label, path }: { reference: string; label: string; path?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <button
        type="button"
        className={buttonClass}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await fetch(path ?? `/api/creative/bookings/${reference}/pay`, { method: "POST" }).catch(() => null);
          const json = await res?.json().catch(() => null);
          if (res?.ok && json?.data?.url) {
            window.location.href = json.data.url;
            return;
          }
          setBusy(false);
          setError(json?.error ?? "We couldn’t open the payment page. Please try again.");
        }}
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {label}
      </button>
      {error && <FormError>{error}</FormError>}
    </div>
  );
}

/** Back from SumUp but not confirmed yet: check again every few seconds for a while */
export function PaymentCheck({ reference }: { reference: string }) {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries >= 10) return;
    const t = setTimeout(async () => {
      await fetch(`/api/creative/bookings/${reference}?check=1`, { cache: "no-store" }).catch(() => null);
      setTries((n) => n + 1);
      router.refresh();
    }, 3000);
    return () => clearTimeout(t);
  }, [tries, reference, router]);
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-gray-300">
      {tries < 10 ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {tries < 10
        ? "We’re checking your payment with SumUp…"
        : "We haven’t had confirmation from SumUp yet. If you paid, it will show here shortly; refresh this page in a minute."}
    </p>
  );
}

export function SignInToSee({ what = "your booking" }: { what?: string }) {
  const router = useRouter();
  return <SignInOrRegister onDone={() => router.refresh()} intro={<p className="mb-6 text-gray-300">Sign in to see {what}.</p>} />;
}

/** Accept (with the terms) or decline a quotation */
export function QuoteAnswer({ reference, amendment }: { reference: string; amendment: boolean }) {
  const router = useRouter();
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = async (accept: boolean) => {
    let reason: string | null = null;
    if (!accept) {
      const r = window.prompt("Decline this quotation? You can tell us why (optional):");
      if (r === null) return;
      reason = r.trim() || null;
    }
    setBusy(accept ? "accept" : "decline");
    setError(null);
    const res = await fetch(`/api/creative/quotes/${reference}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(accept ? { accept: true, accept_terms: terms } : { accept: false, reason }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null);
    setBusy(null);
    if (res?.ok && accept && json?.data?.bookingReference && !amendment) router.push(`/creative/bookings/${json.data.bookingReference}`);
    else if (res?.ok) router.refresh();
    else setError(json?.error ?? "We couldn’t save your answer. Please try again.");
  };
  return (
    <div className="space-y-4 print:hidden">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-[#c9a24b]" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
        <span>I accept this quotation and its terms{amendment ? " (this updates my booking)" : ""}.</span>
      </label>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={buttonClass} disabled={!!busy || !terms} onClick={() => answer(true)}>
          {busy === "accept" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {amendment ? "Accept the changes" : "Accept the quotation"}
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-2 border border-white/40 px-6 py-3 text-sm font-semibold uppercase tracking-[0.15em] hover:border-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-50"
          disabled={!!busy}
          onClick={() => answer(false)}
        >
          {busy === "decline" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Decline
        </button>
      </div>
      {error && <FormError>{error}</FormError>}
    </div>
  );
}

/** Accept or decline the offer of another session */
export function OfferAnswer({ reference, refund }: { reference: string; refund: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = async (accept: boolean) => {
    if (!accept && !window.confirm(`Decline the new session? Your booking will be cancelled and ${refund} refunded.`)) return;
    setBusy(accept ? "accept" : "decline");
    setError(null);
    const res = await fetch(`/api/creative/bookings/${reference}/offer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accept }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null);
    setBusy(null);
    if (res?.ok) router.refresh();
    else setError(json?.error ?? "We couldn’t save your answer. Please try again.");
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">
        <button type="button" className={buttonClass} disabled={!!busy} onClick={() => answer(true)}>
          {busy === "accept" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Accept the new session
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-2 border border-white/40 px-6 py-3 text-sm font-semibold uppercase tracking-[0.15em] hover:border-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-50"
          disabled={!!busy}
          onClick={() => answer(false)}
        >
          {busy === "decline" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Decline and get a refund
        </button>
      </div>
      {error && <FormError>{error}</FormError>}
    </div>
  );
}

/** A replacement model for one the customer chose by name: nothing changes until they say yes */
export function SwapAnswer({ reference, id, replacement }: { reference: string; id: string; replacement: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = async (accept: boolean) => {
    setBusy(accept ? "accept" : "decline");
    setError(null);
    const res = await fetch(`/api/creative/bookings/${reference}/swaps/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accept }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null);
    setBusy(null);
    if (res?.ok) router.refresh();
    else setError(json?.error ?? "We couldn’t save your answer. Please try again.");
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">
        <button type="button" className={buttonClass} disabled={!!busy} onClick={() => answer(true)}>
          {busy === "accept" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Yes, work with {replacement}
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-2 border border-white/40 px-6 py-3 text-sm font-semibold uppercase tracking-[0.15em] hover:border-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-50"
          disabled={!!busy}
          onClick={() => answer(false)}
        >
          {busy === "decline" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          No, contact me
        </button>
      </div>
      {error && <FormError>{error}</FormError>}
    </div>
  );
}

const STAGES = ["Reservation submitted", "Awaiting confirmation", "Production confirmed", "Creative brief approved", "Ready for production", "Production completed", "Editing in progress", "Proof gallery available", "Final quality review", "Content delivered"];
const EDITED = ["proofs_ready", "selection_submitted", "final_review", "delivered"];
const CHOSEN = ["selection_submitted", "final_review", "delivered"];

/**
 * Where the booking is. Stages are ticked as they're done (a brief can be approved before the day is confirmed).
 * Remote bookings also show when their garments arrived and, at the end, when they were returned.
 * Ready for production: the day is confirmed, the brief approved, the balance paid and (remote) the garments in.
 * After the day: editing until the proofs are ready, the gallery until the customer has chosen, then the
 * final files' quality review until they're delivered (Phase 5).
 */
export function BookingProgress({
  reservationStatus,
  dayStatus,
  briefApproved = false,
  balancePaid = false,
  garments,
  editingStatus = "not_started",
  bookingCompleted = false,
}: {
  reservationStatus: string;
  dayStatus: string;
  briefApproved?: boolean;
  balancePaid?: boolean;
  garments?: { received: boolean; returned: boolean };
  editingStatus?: string;
  bookingCompleted?: boolean;
}) {
  if (reservationStatus !== "reserved") return null;
  const confirmed = dayStatus === "confirmed" || dayStatus === "completed";
  const completed = dayStatus === "completed";
  const ready = completed || (confirmed && briefApproved && balancePaid && (!garments || garments.received));
  const stages: [string, boolean][] = [
    [STAGES[0], true],
    [STAGES[1], confirmed],
    [STAGES[2], confirmed],
    [STAGES[3], briefApproved],
    ...(garments ? ([["Garments received", garments.received]] as [string, boolean][]) : []),
    [STAGES[4], ready],
    [STAGES[5], completed],
    [STAGES[6], EDITED.includes(editingStatus)],
    [STAGES[7], CHOSEN.includes(editingStatus)],
    [STAGES[8], editingStatus === "delivered"],
    [STAGES[9], editingStatus === "delivered"],
    ...(garments ? ([["Garments returned", garments.returned]] as [string, boolean][]) : []),
    ["Booking completed", bookingCompleted],
  ];
  const current = stages.findIndex(([, d]) => !d);
  return (
    <nav aria-label="Booking progress">
      <ol className={`grid grid-cols-2 gap-2 text-xs uppercase tracking-[0.15em] ${stages.length > 12 ? "sm:grid-cols-4 lg:grid-cols-7" : "sm:grid-cols-4 lg:grid-cols-6"}`}>
        {stages.map(([label, done], i) => (
          <li
            key={label}
            aria-current={i === current ? "step" : undefined}
            className={`border-t-2 pt-2 ${done ? "border-gold text-gray-300" : i === current ? "border-gold font-semibold text-gold" : "border-white/15 text-gray-500"}`}
          >
            <span className="sr-only">{done ? "Done: " : i === current ? "Now: " : "Next: "}</span>
            {label}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function PrintButton() {
  return (
    <button type="button" className={buttonClass} onClick={() => window.print()}>
      Print or save as PDF
    </button>
  );
}
