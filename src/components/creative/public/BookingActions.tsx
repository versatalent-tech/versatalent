"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { buttonClass, FormError, SignInOrRegister } from "./AccountForms";

/** Send the customer to SumUp for what's due now (holds the session again first) */
export function PayButton({ reference, label }: { reference: string; label: string }) {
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
          const res = await fetch(`/api/creative/bookings/${reference}/pay`, { method: "POST" }).catch(() => null);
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

export function SignInToSee() {
  const router = useRouter();
  return <SignInOrRegister onDone={() => router.refresh()} intro={<p className="mb-6 text-gray-300">Sign in to see your booking.</p>} />;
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

const STAGES = ["Reservation submitted", "Awaiting confirmation", "Production confirmed", "Creative brief approved", "Production day", "Content delivered"];

/** Where the booking is. Stages are ticked as they're done (a brief can be approved before the day is confirmed). */
export function BookingProgress({ reservationStatus, dayStatus, briefApproved = false }: { reservationStatus: string; dayStatus: string; briefApproved?: boolean }) {
  if (reservationStatus !== "reserved") return null;
  const confirmed = dayStatus === "confirmed" || dayStatus === "completed";
  const done = [true, confirmed, confirmed, briefApproved, dayStatus === "completed", false];
  const current = done.findIndex((d) => !d);
  return (
    <nav aria-label="Booking progress">
      <ol className="grid grid-cols-2 gap-2 text-xs uppercase tracking-[0.15em] sm:grid-cols-6">
        {STAGES.map((label, i) => (
          <li
            key={label}
            aria-current={i === current ? "step" : undefined}
            className={`border-t-2 pt-2 ${done[i] ? "border-gold text-gray-300" : i === current ? "border-gold font-semibold text-gold" : "border-white/15 text-gray-500"}`}
          >
            <span className="sr-only">{done[i] ? "Done: " : i === current ? "Now: " : "Next: "}</span>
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
