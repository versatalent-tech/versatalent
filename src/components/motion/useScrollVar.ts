"use client";

import { useEffect, type RefObject } from "react";

/**
 * Writes how far an element has travelled through the screen into a CSS
 * variable (default --p, 0 to 1), without re-rendering React. 0 when its top
 * reaches `start` of the screen height, 1 when it reaches `end`. Lenis moves
 * the real page scroll, so plain scroll events are enough. With reduced
 * motion the variable is fixed at 1 (the finished state).
 */
export function useScrollVar(ref: RefObject<HTMLElement | null>, { start = 0.9, end = 0.3, name = "--p" } = {}) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.style.setProperty(name, "1");
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = el.getBoundingClientRect().top;
      const h = window.innerHeight;
      const p = (h * start - top) / (h * (start - end));
      el.style.setProperty(name, String(Math.min(1, Math.max(0, p))));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [ref, start, end, name]);
}
