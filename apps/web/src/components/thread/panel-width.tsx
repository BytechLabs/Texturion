"use client";

import { GripVertical } from "lucide-react";
import { useCallback, useRef, useState } from "react";

import { useT } from "@/i18n/provider";

// Persisted side-panel width. Clamped so the thread column (min-w-0) is never
// crushed on the narrowest screen that has the panel (useHasPanelBeside).
export const PANEL_WIDTH_KEY = "loonext:contact-panel-width";
export const PANEL_MIN_WIDTH = 260;
export const PANEL_MAX_WIDTH = 560;
export const PANEL_DEFAULT_WIDTH = 300;
export const PANEL_WIDTH_NUDGE = 16;
export const PANEL_WIDTH_BIG_NUDGE = 64;
/** Pressing the edge without dragging it steps through these. */
const PANEL_WIDTH_PRESETS = [PANEL_MIN_WIDTH, PANEL_DEFAULT_WIDTH, 440];

/** The next width up, and back to the narrowest after the widest. */
export function nextPanelWidth(width: number): number {
  return PANEL_WIDTH_PRESETS.find((preset) => preset > width) ?? PANEL_MIN_WIDTH;
}

export function clampPanelWidth(px: number): number {
  // Whole CSS pixels, so drag, keys and presets share one stable value.
  return Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, Math.round(px)));
}

function readPanelWidth(): number {
  if (typeof window === "undefined") return PANEL_DEFAULT_WIDTH;
  try {
    const raw = window.localStorage.getItem(PANEL_WIDTH_KEY);
    const parsed = raw ? Math.trunc(Number(raw)) : Number.NaN;
    return Number.isFinite(parsed) ? clampPanelWidth(parsed) : PANEL_DEFAULT_WIDTH;
  } catch {
    return PANEL_DEFAULT_WIDTH;
  }
}

function persistPanelWidth(px: number): void {
  try {
    window.localStorage.setItem(PANEL_WIDTH_KEY, String(px));
  } catch {
    /* preference only: losing it is harmless. */
  }
}

/** The width, the live setter a drag calls, and the setter that also saves. */
export function usePanelWidth() {
  // Read before the first paint: the thread renders only on the client.
  const [width, setWidth] = useState(readPanelWidth);
  const widthRef = useRef(width);
  widthRef.current = width;
  const resize = useCallback((px: number) => setWidth(clampPanelWidth(px)), []);
  const commit = useCallback((px: number) => {
    const next = clampPanelWidth(px);
    setWidth(next);
    persistPanelWidth(next);
  }, []);
  return { width, widthRef, resize, commit };
}

/**
 * The panel's left edge. The whole edge, grip pill included, starts a drag:
 * the pill is decoration inside the separator, not a control of its own.
 * Without a drag (WCAG 2.5.7): a press goes to the next of three widths, and
 * arrows step (Shift further, Home and End to the limits).
 */
export function PanelResizeHandle({
  width,
  widthRef,
  onResize,
  onCommit,
}: {
  width: number;
  widthRef: { readonly current: number };
  onResize: (px: number) => void;
  onCommit: (px: number) => void;
}) {
  const t = useT();

  const startResize = (event: React.PointerEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = widthRef.current;
    let latest = startWidth;
    let dragged = false;
    const onMove = (moveEvent: PointerEvent) => {
      dragged ||= Math.abs(moveEvent.clientX - startX) > 2;
      if (!dragged) return;
      // The handle is on the left edge, so dragging left (clientX down) widens.
      latest = clampPanelWidth(startWidth + (startX - moveEvent.clientX));
      onResize(latest);
    };
    const onUp = (upEvent: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      onCommit(dragged || upEvent.type === "pointercancel" ? latest : nextPanelWidth(startWidth));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("thread.resizePanelAria")}
      // A focusable, arrow-key-operable separator behaves like a slider, so it
      // exposes its current, min and max width.
      aria-valuenow={Math.round(width)}
      aria-valuemin={PANEL_MIN_WIDTH}
      aria-valuemax={PANEL_MAX_WIDTH}
      aria-valuetext={t("thread.panelWidthAria", { pixels: Math.round(width) })}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A separator that arrow keys move has to take focus.
      tabIndex={0}
      onPointerDown={startResize}
      onKeyDown={(event) => {
        const step = event.shiftKey ? PANEL_WIDTH_BIG_NUDGE : PANEL_WIDTH_NUDGE;
        // The handle is the left edge, so left widens.
        let target;
        if (event.key === "ArrowLeft") {
          target = width + step;
        } else if (event.key === "ArrowRight") {
          target = width - step;
        } else if (event.key === "Home") {
          target = PANEL_MIN_WIDTH;
        } else if (event.key === "End") {
          target = PANEL_MAX_WIDTH;
        } else {
          target = null;
        }
        if (target === null) return;
        event.preventDefault();
        onCommit(target);
      }}
      className="absolute inset-y-0 -left-1.5 z-10 w-3 cursor-col-resize touch-none select-none transition-colors hover:bg-app-tint-line focus-visible:bg-app-olive/40 focus-visible:outline-none"
    >
      {/* Always visible, so the drag is findable without hovering. */}
      <span
        aria-hidden
        data-testid="panel-grip"
        className="absolute top-1/2 -left-0.5 flex h-8 w-4 -translate-y-1/2 items-center justify-center rounded-full border border-app-line bg-app-paper text-app-muted-2"
      >
        <GripVertical className="size-3" strokeWidth={1.75} aria-hidden />
      </span>
    </div>
  );
}
