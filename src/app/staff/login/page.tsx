"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { FrameCorners } from "@/components/layout/FrameCorners";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LogIn, Loader2, AlertCircle } from "lucide-react";

export default function StaffLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await fetch('/api/staff/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password })
      });

      const data = await response.json();

      if (response.ok && data.success) {
        // Successful login - redirect to POS
        router.push('/staff/pos');
      } else {
        setError(data.error || 'Login failed. Please try again.');
      }
    } catch (err) {
      console.error('Login error:', err);
      setError('An error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-black bg-[radial-gradient(55%_60%_at_80%_0%,rgba(212,175,55,0.16),transparent_70%)] px-4 py-12">
      <form onSubmit={handleLogin} className="w-full max-w-sm space-y-5 rounded-xl border border-white/10 bg-[#141414] p-6 text-white shadow-2xl sm:p-8">
        <div className="text-center">
          <span className="relative mx-auto mb-6 block h-14 w-14 p-2">
            <FrameCorners className="border-gold/70" size="h-2 w-2" />
            <span className="relative block h-10 w-10">
              <Image src="/images/versatalent-new-logo.png" alt="VersaTalent" fill sizes="40px" quality={90} className="object-contain invert" priority />
            </span>
          </span>
          <p className="mb-3 flex items-center justify-center gap-3 text-[11px] font-semibold uppercase tracking-[0.3em] text-gold">
            <span className="h-px w-6 bg-gold" aria-hidden="true" />
            Staff
            <span className="h-px w-6 bg-gold" aria-hidden="true" />
          </p>
          <h1 className="font-display text-5xl font-normal leading-none tracking-wide">
            Staff <span className="text-gold">Login</span>
          </h1>
          <p className="mt-3 text-sm text-white/60">The till, the door and rewards</p>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="email" className="text-sm font-medium text-white/80">
            Email Address
          </label>
          <Input
            id="email"
            type="email"
            placeholder="staff@versatalent.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={loading}
            autoComplete="email"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="password" className="text-sm font-medium text-white/80">
            Password
          </label>
          <Input
            id="password"
            type="password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            disabled={loading}
            autoComplete="current-password"
          />
        </div>

        <Button type="submit" className="w-full rounded-full bg-gold font-semibold uppercase tracking-wider text-black hover:bg-gold/90" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Signing in...
            </>
          ) : (
            <>
              <LogIn className="mr-2 h-4 w-4" />
              Sign In
            </>
          )}
        </Button>

        <p className="text-center text-xs text-white/50">
          Staff and admin access only. Contact your manager if you need help.
        </p>
      </form>
    </main>
  );
}
