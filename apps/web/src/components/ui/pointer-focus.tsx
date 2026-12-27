"use client";

import { useEffect } from "react";

/**
 * A menu or a window hands the focus back to what opened it, and the browser
 * then draws the keyboard's box there for somebody who only has a mouse. While
 * the last thing used was a mouse or a finger, `focus-visible:` stays off in
 * globals.css, except in a field. Any key brings it back, so Tab always shows
 * where it is. The focus itself never moves.
 */
export function PointerFocus() {
  useEffect(() => {
    const root = document.documentElement;
    const onPointer = () => root.toggleAttribute("data-pointer", true);
    const onKey = () => root.toggleAttribute("data-pointer", false);
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
      onKey();
    };
  }, []);
  return null;
}
