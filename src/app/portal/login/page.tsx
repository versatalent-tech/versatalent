"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FrameCorners } from "@/components/layout/FrameCorners";

export default function PortalLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/portal/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Sign-in failed");
      router.push("/portal");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-black bg-[radial-gradient(55%_60%_at_80%_0%,rgba(212,175,55,0.16),transparent_70%)] px-4 py-12">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-xl border border-white/10 bg-[#141414] p-6 text-white shadow-2xl sm:p-8">
        <div className="text-center">
          <span className="relative mx-auto mb-6 block h-14 w-14 p-2">
            <FrameCorners className="border-gold/70" size="h-2 w-2" />
            <span className="relative block h-10 w-10">
              <Image src="/images/versatalent-new-logo.png" alt="VersaTalent" fill sizes="40px" quality={90} className="object-contain invert" priority />
            </span>
          </span>
          <p className="mb-3 flex items-center justify-center gap-3 text-[11px] font-semibold uppercase tracking-[0.3em] text-gold">
            <span className="h-px w-6 bg-gold" aria-hidden="true" />
            Talents
            <span className="h-px w-6 bg-gold" aria-hidden="true" />
          </p>
          <h1 className="font-display text-5xl font-normal leading-none tracking-wide">
            Talent <span className="text-gold">Portal</span>
          </h1>
          <p className="mt-3 text-sm text-white/60">Your bookings, earnings and rewards</p>
        </div>
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
            {error}
          </div>
        )}
        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-white/80">Email</span>
          <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-white/80">Password</span>
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <Button type="submit" disabled={loading} className="w-full rounded-full bg-gold font-semibold uppercase tracking-wider text-black hover:bg-gold/90">
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Sign in
        </Button>
        <p className="text-center text-xs text-white/50">
          First time, or forgotten your password? Ask your VersaTalent manager for a sign-in link.
        </p>
      </form>
    </main>
  );
}
