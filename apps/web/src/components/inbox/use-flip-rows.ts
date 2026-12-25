import { useLayoutEffect, useRef } from "react";

import { prefersReducedMotion } from "@/lib/motion";

export interface RowPlace {
  index: number;
  start: number;
}

/**
 * Slides the rows that changed order from where they were (G4: realtime re-sort
 * animated, subtle). A row that only moved because the rows above it turned out
 * taller or shorter than estimated is put in place without a slide.
 *
 * `prefersReducedMotion` is checked here because the globals.css media query
 * doesn't reach scripted animations. The places are still recorded, so the next
 * real move animates correctly.
 */
export function useFlipRows(
  rowElements: React.RefObject<Map<string, HTMLElement>>,
  places: ReadonlyMap<string, RowPlace>,
) {
  const previous = useRef<ReadonlyMap<string, RowPlace>>(new Map());
  useLayoutEffect(() => {
    if (!prefersReducedMotion()) {
      for (const [id, place] of places) {
        const before = previous.current.get(id);
        const el = rowElements.current.get(id);
        if (!before || before.index === place.index || before.start === place.start) continue;
        if (typeof el?.animate !== "function") continue;
        el.animate(
          [
            { transform: `translateY(${before.start - place.start}px)` },
            { transform: "translateY(0px)" },
          ],
          // Added to the row's own transform, which is what places it in the list.
          { duration: 200, easing: "ease-out", composite: "add" },
        );
      }
    }
    previous.current = places;
  }, [places, rowElements]);
}
