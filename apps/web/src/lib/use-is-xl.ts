"use client";

import { useEffect, useState } from "react";

const LG = "(min-width: 1024px)";
const XL = "(min-width: 1280px)";
/** Room for the menu, the inbox, a conversation still wide enough to read, and the panel. */
const PANEL_BESIDE = "(min-width: 1360px)";

function matches(query: string): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(query).matches
    : false;
}

/**
 * Read on the first render, so a wide screen never paints the narrow layout
 * first: everything that asks renders only on the client, under
 * CompanyProvider.
 */
function useMatches(query: string): boolean {
  const [yes, setYes] = useState(() => matches(query));
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(query);
    const update = () => setYes(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, [query]);
  return yes;
}

/** True at Tailwind's `lg` (>=1024px). */
export function useIsLg(): boolean {
  return useMatches(LG);
}

/** True at Tailwind's `xl` (>=1280px). */
export function useIsXl(): boolean {
  return useMatches(XL);
}

/** True where a thread has its side panel beside it; below that the same panel covers it. */
export function useHasPanelBeside(): boolean {
  return useMatches(PANEL_BESIDE);
}
