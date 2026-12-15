"use client";

import { useEffect, useState } from "react";

export type CreativeStatus = { public: boolean; booking: boolean };

const OFF: CreativeStatus = { public: false, booking: false };
const STORAGE_KEY = "vt-creative-status";

// One request per page load, shared by the header, footer and promos
let pending: Promise<CreativeStatus> | null = null;

function load(): Promise<CreativeStatus> {
  pending ??= fetch("/api/creative/status")
    .then((r) => (r.ok ? r.json() : OFF))
    .then((s) => ({ public: !!s?.public, booking: !!s?.booking }))
    .catch(() => OFF);
  return pending;
}

function remembered(): CreativeStatus | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CreativeStatus) : null;
  } catch {
    return null;
  }
}

/**
 * Whether the VersaTalent Creative pages (and online booking) are switched on.
 * Off until known, so nothing links to Creative while it's hidden. The last
 * answer is kept for the browser tab, so links don't pop in on every page.
 */
export function useCreativeStatus(): CreativeStatus {
  const [status, setStatus] = useState<CreativeStatus>(OFF);
  useEffect(() => {
    let live = true;
    const known = remembered();
    if (known) setStatus(known);
    load().then((s) => {
      if (!live) return;
      setStatus(s);
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      } catch {
        // Private browsing: just don't remember it
      }
    });
    return () => {
      live = false;
    };
  }, []);
  return status;
}
