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
