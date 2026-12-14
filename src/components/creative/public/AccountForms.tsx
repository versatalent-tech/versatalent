"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { ACQUISITION_LABELS, ACQUISITION_SOURCES } from "@/lib/creative/analytics";

/** Creative customer accounts: sign in, create an account, set a new password */

export const inputClass =
  "mt-1 block w-full border border-white/25 bg-black px-3 py-2.5 text-white placeholder:text-gray-500 focus:border-gold focus:outline-none focus:ring-1 focus:ring-gold aria-[invalid=true]:border-red-400";

export const buttonClass =
  "inline-flex items-center justify-center gap-2 bg-gold px-6 py-3 text-sm font-semibold uppercase tracking-wider text-black transition-colors hover:bg-gold-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60";

export const PASSWORD_HINT = "At least 8 characters, with an upper-case letter, a lower-case letter and a number.";

export function TextField({
  label,
  hint,
  error,
  ...input
}: { label: string; hint?: string; error?: string | null } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-gray-100">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-gray-400">
          {hint}
        </p>
      )}
      <input id={id} className={inputClass} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...input} />
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}

/** The optional "How did you hear about us?" question (for the Reports page) */
export function HeardAboutUs({ name, value, onChange }: { name?: string; value?: string | null; onChange?: (v: string | null) => void }) {
  const id = useId();
  const controlled = onChange ? { value: value ?? "", onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value || null) } : { defaultValue: "" };
  return (
    <div>
      <label htmlFor={id} className="block text-sm text-gray-300">
        How did you hear about us? (optional)
      </label>
      <select id={id} name={name} className={inputClass} {...controlled}>
        <option value="">Prefer not to say</option>
        {ACQUISITION_SOURCES.map((s) => (
          <option key={s} value={s}>
            {ACQUISITION_LABELS[s]}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="border border-red-400/60 bg-red-950/40 px-4 py-3 text-sm text-red-200">
      {children}
    </p>
  );
}

type Result = { ok: boolean; message?: string; field?: string };

async function post(url: string, body: unknown): Promise<Result> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return { ok: true };
    const json = await res.json().catch(() => null);
    return { ok: false, message: json?.error ?? "Something went wrong. Please try again.", field: json?.details?.field };
  } catch {
    return { ok: false, message: "We couldn’t reach the server. Check your connection and try again." };
  }
}

/** Sign in, or create an account; calls onDone once signed in */
export function SignInOrRegister({ onDone, intro }: { onDone: () => void; intro?: ReactNode }) {
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const result =
      mode === "signin"
        ? await post("/api/creative/account/login", { email: f.get("email"), password: f.get("password") })
        : await post("/api/creative/account/register", {
            name: f.get("name"),
            email: f.get("email"),
            password: f.get("password"),
            phone: f.get("phone") || null,
            brand: f.get("brand") || null,
            marketing_consent: f.get("marketing") === "on",
            acquisition_source: f.get("heard") || null,
          });
    setBusy(false);
    if (result.ok) onDone();
    else setError({ message: result.message ?? "Something went wrong. Please try again.", field: result.field });
  }

  const fieldError = (name: string) => (error?.field === name ? error.message : null);

  return (
    <div className="max-w-xl">
      {intro}
      <div role="tablist" aria-label="Your account" className="mb-6 flex gap-2">
        {(["signin", "register"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m);
              setError(null);
            }}
            className={`border px-4 py-2 text-xs font-semibold uppercase tracking-wider focus:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
              mode === m ? "border-gold bg-gold text-black" : "border-white/30 text-gray-200 hover:border-gold"
            }`}
          >
            {m === "signin" ? "Sign in" : "Create an account"}
          </button>
        ))}
      </div>
      <form onSubmit={submit} noValidate className="space-y-5" aria-label={mode === "signin" ? "Sign in" : "Create an account"}>
        {error && !error.field && <FormError>{error.message}</FormError>}
        {mode === "register" && <TextField label="Your name" name="name" autoComplete="name" required error={fieldError("name")} />}
        <TextField label="Email" name="email" type="email" autoComplete="email" required error={fieldError("email")} />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
          required
          hint={mode === "register" ? PASSWORD_HINT : undefined}
          error={fieldError("password")}
        />
        {mode === "register" && (
          <>
            <TextField label="Phone (optional)" name="phone" type="tel" autoComplete="tel" error={fieldError("phone")} />
            <TextField label="Brand name (optional)" name="brand" autoComplete="organization" error={fieldError("brand")} />
            <HeardAboutUs name="heard" />
            <label className="flex items-start gap-3 text-sm text-gray-300">
              <input type="checkbox" name="marketing" className="mt-1 h-4 w-4 accent-gold" />
              <span>Send me news about VersaTalent Creative production dates and offers. You can unsubscribe at any time.</span>
            </label>
            <p className="text-xs text-gray-400">
              We use your details to manage your bookings. See our{" "}
              <Link href="/privacy" className="text-gold underline">
                privacy policy
              </Link>
              .
            </p>
          </>
        )}
        {error?.field && <FormError>{error.message}</FormError>}
        <button type="submit" className={buttonClass} disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
        </button>
        {mode === "signin" && (
          <p className="text-sm text-gray-400">
            Forgotten your password? <Link href="/creative#contact" className="text-gold underline">Contact us</Link> and we’ll send you a link to set a new one.
          </p>
        )}
      </form>
    </div>
  );
}

/** Set a new password with a one-time link from the team */
export function ResetPasswordForm({ token, name }: { token: string; name: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("confirm")) {
      setError({ message: "The two passwords don’t match", field: "confirm" });
      return;
    }
    setBusy(true);
    setError(null);
    const result = await post("/api/creative/account/reset", { token, password: f.get("password") });
    setBusy(false);
    if (result.ok) setDone(true);
    else setError({ message: result.message ?? "Something went wrong. Please try again.", field: result.field });
  }

  if (done) {
    return (
      <div role="status" className="max-w-xl border border-gold/60 p-6">
        <p className="font-creative-display text-3xl tracking-wide">Password changed</p>
        <p className="mt-2 text-gray-300">You’re signed in. Any other devices have been signed out.</p>
        <Link href="/creative/account" className={`${buttonClass} mt-6`}>
          Go to your account
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-5" aria-label="Set a new password">
      <p className="text-gray-300">Hello {name}. Choose a new password for your VersaTalent Creative account.</p>
      <TextField label="New password" name="password" type="password" autoComplete="new-password" required hint={PASSWORD_HINT} error={error?.field === "password" ? error.message : null} />
      <TextField label="Type it again" name="confirm" type="password" autoComplete="new-password" required error={error?.field === "confirm" ? error.message : null} />
      {error && !["password", "confirm"].includes(error.field ?? "") && <FormError>{error.message}</FormError>}
      <button type="submit" className={buttonClass} disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        Set new password
      </button>
    </form>
  );
}

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/creative/account/logout", { method: "POST" });
        window.location.href = "/creative/account";
      }}
      className="border border-white/40 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white hover:border-gold hover:text-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold"
    >
      Sign out
    </button>
  );
}
