"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

// What rises into view on every public page: headings, anything marked
// data-reveal, and the children of a data-reveal-group (staggered)
const SELECTOR = "h1, h2, [data-reveal], [data-reveal-group] > *";
const STAGGER_MS = 90;
const MAX_STAGGER = 6;

function onScreen(el: Element) {
  const r = el.getBoundingClientRect();
  return r.top < window.innerHeight && r.bottom > 0;
}

/**
 * Reveals content as it scrolls into view, on every page that uses the main
 * site layout. Content already on screen when the page loads is left alone
 * (no flash), and so is anything inside [data-no-reveal]. Content that loads
 * later (talents, events) is picked up too. Nothing happens with reduced
 * motion: the CSS shows hidden items as they are.
 */
export function AutoReveal() {
  const pathname = usePathname();

  useEffect(() => {
    const main = document.querySelector("main");
    if (!main || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const show = (el: HTMLElement) => {
      el.dataset.state = "shown";
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          show(entry.target as HTMLElement);
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.05 },
    );

    const seen = new WeakSet<Element>();
    const scan = () => {
      main.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        if (el.dataset.state || el.closest("[data-no-reveal]") || onScreen(el)) return;
        const group = el.parentElement?.hasAttribute("data-reveal-group") ? el.parentElement : null;
        if (group) {
          const index = Array.prototype.indexOf.call(group.children, el);
          el.style.setProperty("--vt-delay", `${Math.min(index, MAX_STAGGER) * STAGGER_MS}ms`);
        }
        el.classList.add("vt-reveal");
        el.dataset.state = "hidden";
        observer.observe(el);
      });
    };

    let frame = 0;
    const mutations = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(scan);
    });
    scan();
    mutations.observe(main, { childList: true, subtree: true });

    // A jump (End key, anchor link, a long fling) can carry content past the
    // screen without it ever being on screen: show anything now above the fold
    let catchUp = 0;
    const onScroll = () => {
      if (catchUp) return;
      catchUp = requestAnimationFrame(() => {
        catchUp = 0;
        main.querySelectorAll<HTMLElement>('.vt-reveal[data-state="hidden"]').forEach((el) => {
          if (el.getBoundingClientRect().top < window.innerHeight) {
            show(el);
            observer.unobserve(el);
          }
        });
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(catchUp);
      window.removeEventListener("scroll", onScroll);
      mutations.disconnect();
      observer.disconnect();
      // Never leave anything hidden behind
      main.querySelectorAll<HTMLElement>('.vt-reveal[data-state="hidden"]').forEach(show);
    };
  }, [pathname]);

  return null;
}
