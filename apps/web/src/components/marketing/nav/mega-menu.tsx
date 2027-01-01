"use client";

import { Plus } from "lucide-react";
import { useEffect, useRef } from "react";

import { clsx } from "clsx";

import type { NavMenu } from "../nav-links";
import { MenuRow } from "./menu-row";

export function MegaMenu({ menu }: { menu: NavMenu }) {
  const panel = useRef<HTMLDetailsElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const twoCol = menu.columns === 2;

  function close() {
    window.clearTimeout(timer.current);
    if (panel.current) panel.current.open = false;
  }

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    function dismiss(event: Event) {
      if (event.target instanceof Node && !element?.contains(event.target)) close();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !element?.open) return;
      close();
      if (element.contains(document.activeElement)) element.querySelector("summary")?.focus();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  // A native disclosure keeps the links usable during loading and without JS.
  // Give a mouse time to cross the gap to the panel without losing the menu.
  return (
    <details
      name="site-menu"
      className="group"
      ref={panel}
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          if (panel.current) panel.current.open = true;
        }, 140);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse") return;
        window.clearTimeout(timer.current);
        if (!panel.current?.querySelector(":focus-visible")) timer.current = window.setTimeout(close, 180);
      }}
    >
      <summary
        className="frn-link frn-focus cursor-pointer"
        onClick={() => window.clearTimeout(timer.current)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || !panel.current) return;
          event.preventDefault();
          panel.current.open = true;
          panel.current.querySelector("a")?.focus();
        }}
      >
        {menu.label}
        <Plus
          className="size-4 group-open:rotate-45 motion-safe:transition-transform"
          strokeWidth={1.8}
          aria-hidden
        />
      </summary>
      <div className="frn-popover absolute top-full -left-4">
        <ul
          className={clsx(
            "frn-pages grid overflow-y-auto overscroll-contain",
            twoCol ? "frn-grid" : "w-[22rem]",
          )}
        >
          {menu.items.map((item) => (
            <li key={item.href}>
              <MenuRow item={item} onNavigate={close} />
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
