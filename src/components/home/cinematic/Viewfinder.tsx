"use client";

import { useEffect, useState } from "react";

function ukTime() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date());
}

/**
 * Camera-viewfinder frame over the home page: corner brackets, where we are,
 * and the time in the UK. Decorative only; hidden on small screens and never
 * in the way of clicks.
 */
export function Viewfinder() {
  const [time, setTime] = useState<string | null>(null);
  useEffect(() => {
    setTime(ukTime());
    const timer = window.setInterval(() => setTime(ukTime()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const corner = "absolute h-5 w-5 border-white/35";
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-4 bottom-4 top-24 z-40 hidden md:block">
      <span className={`${corner} left-0 top-0 border-l border-t`} />
      <span className={`${corner} right-0 top-0 border-r border-t`} />
      <span className={`${corner} bottom-0 left-0 border-b border-l`} />
      <span className={`${corner} bottom-0 right-0 border-b border-r`} />
      <span className="absolute bottom-2 left-8 text-[11px] font-medium uppercase tracking-[0.25em] text-white/60 mix-blend-difference">Leeds · UK</span>
      <span className="absolute bottom-2 right-8 font-mono text-[11px] tracking-[0.2em] text-white/60 mix-blend-difference">{time ?? "--:--:--"}</span>
    </div>
  );
}
