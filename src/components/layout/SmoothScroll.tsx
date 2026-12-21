"use client";

import Lenis from "lenis";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(REDUCED_MOTION);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

// Server snapshot is "reduced" so SSR never starts Lenis; it starts on the client.
function useReducedMotion() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(REDUCED_MOTION).matches, () => true);
}

// Lenis ignores overflow:hidden, so a modal that locks <body> would still let
// the page behind it scroll. Skip Lenis while the page is scroll-locked.
function isScrollLocked() {
  return getComputedStyle(document.body).overflow === "hidden" || getComputedStyle(document.documentElement).overflow === "hidden";
}

/** Page-wide Lenis on the document; renders nothing */
function LenisRoot() {
  useEffect(() => {
    const lenis = new Lenis({ autoRaf: true, anchors: true, allowNestedScroll: true, prevent: isScrollLocked });
    return () => lenis.destroy();
  }, []);
  return null;
}

/* ----------------------------------------------------------------------------
 * Page-wide Lenis smooth scrolling. Nested scroll areas (drawers, tables) keep
 * native scrolling via allowNestedScroll; add data-lenis-prevent to opt out.
 *
 * Lenis starts beside the page rather than wrapping it: the page must keep the
 * same shape on the server and in the browser, or React throws it away and
 * builds it again right after it loads (every form and effect starting twice).
 * ------------------------------------------------------------------------- */
export function SmoothScroll({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  // The team area and the talent portal are working tools: plain, immediate scrolling there
  const path = usePathname() ?? "";
  const isAdmin = path.startsWith("/admin") || path.startsWith("/portal") || path.startsWith("/staff");
  return (
    <>
      {!reduced && !isAdmin && <LenisRoot />}
      {children}
    </>
  );
}
