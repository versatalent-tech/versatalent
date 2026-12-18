"use client";

import { useEffect } from "react";

/**
 * Brings the element named in the address (#creative-model-…) into view once
 * the page has its full height: the browser's own jump happens too early,
 * before photos load, and smooth scrolling can reset it.
 */
export function ScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    const go = () => document.getElementById(id)?.scrollIntoView({ block: "start" });
    const timers = [100, 600].map((ms) => window.setTimeout(go, ms));
    window.addEventListener("load", go, { once: true });
    return () => {
      timers.forEach(window.clearTimeout);
      window.removeEventListener("load", go);
    };
  }, []);
  return null;
}
