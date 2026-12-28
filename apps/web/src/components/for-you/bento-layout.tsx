"use client";

import { PANEL_SPAN, placePanels } from "@loonext/shared";
import type { PanelSize } from "@loonext/shared";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/** Space between panels, in pixels: the page's own 24px rhythm. */
export const BENTO_GAP = 24;

/** Columns for the width the page actually has, which the sidebar changes. */
export function columnsForWidth(width: number): number {
  if (width >= 960) return 3;
  if (width >= 680) return 2;
  return 1;
}

/** The list of needs, or what follows it: a card of lines, or a panel that stays open. */
export interface BentoCell {
  id: string;
  size: PanelSize | "needs";
  node: React.ReactNode;
}

/**
 * Columns a cell takes. What needs somebody has the room, with the widest
 * panels under it and the rest in the column beside them.
 */
function cellSpan({ size }: BentoCell, columns: number): number {
  const main = Math.max(1, columns - 1);
  return size === "needs" ? main : Math.min(PANEL_SPAN[size], main);
}

/** The width of a frame `span` columns wide, as a share of the container. */
function spanWidth(span: number, columns: number): string {
  return `calc((100% + ${BENTO_GAP}px) * ${span} / ${columns} - ${BENTO_GAP}px)`;
}

/** Reports an element's height before paint whenever `measureKey` changes, then on every resize. */
function useHeight(
  onHeight: (height: number) => void,
  measureKey: string | undefined,
): React.RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement | null>(null);
  const latest = useRef(onHeight);
  latest.current = onHeight;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || measureKey === undefined) return;
    latest.current(Math.round(element.getBoundingClientRect().height));
  }, [measureKey]);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      latest.current(Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return ref;
}

/**
 * #736 — the For you panels, packed by their real heights so no column holds
 * a hole beside a shorter neighbour (`placePanels`).
 *
 * The container's width is read before the first paint, every panel is then
 * measured at the width it will have, and only then placed absolutely, so the
 * first frame anybody sees is the packed one. A panel whose content renders
 * nothing (an empty queue, a measure with nothing true to say yet) takes no
 * place at all, but stays mounted and measured, so it appears the moment it
 * has something. Until there is a width to measure against, the panels stack.
 */
export function BentoLayout({ cells }: { cells: readonly BentoCell[] }) {
  const [width, setWidth] = useState(0);
  const [heights, setHeights] = useState<Partial<Record<string, number>>>({});
  const [settled, setSettled] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    setWidth(Math.round(element.getBoundingClientRect().width));
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const columns = width > 0 ? columnsForWidth(width) : 1;
  const measured = cells.every((cell) => heights[cell.id] !== undefined);
  const shown = useMemo(
    () => cells.filter((cell) => (heights[cell.id] ?? 1) > 0),
    [cells, heights],
  );

  const layout = useMemo(
    () =>
      placePanels(
        shown.map((cell) => ({
          id: cell.id,
          span: cellSpan(cell, columns),
          height: heights[cell.id] ?? 0,
        })),
        columns,
        BENTO_GAP,
      ),
    [shown, heights, columns],
  );
  const placed = new Map(layout.placements.map((p) => [p.id, p]));
  // After the first placement a panel added later is measured where it lands.
  const positioned = width > 0 && (measured || settled);

  useEffect(() => {
    if (positioned) setSettled(true);
  }, [positioned]);

  return (
    <div
      ref={containerRef}
      className={cn("relative", !positioned && "flex flex-col gap-6")}
      style={positioned ? { height: layout.height } : undefined}
    >
      {cells.map((cell) => {
        const place = placed.get(cell.id);
        // The columns this frame is drawn and measured across.
        const span = positioned
          ? (place?.span ?? 1)
          : cellSpan(cell, columns);
        let style: React.CSSProperties | undefined;
        if (width === 0) {
          style = undefined;
        } else if (positioned) {
          style = {
            position: "absolute",
            top: place?.top ?? 0,
            left: place ? `calc((100% + ${BENTO_GAP}px) * ${place.column} / ${columns})` : 0,
            width: spanWidth(span, columns),
            visibility: place ? undefined : "hidden",
          };
        } else {
          style = { width: spanWidth(span, columns) };
        }
        return (
          <PanelFrame
            key={cell.id}
            style={style}
            measureKey={width === 0 ? undefined : `${width}:${columns}:${span}`}
            placed={positioned && place !== undefined}
            onHeight={(height) =>
              setHeights((previous) =>
                previous[cell.id] === height ? previous : { ...previous, [cell.id]: height },
              )
            }
          >
            {cell.node}
          </PanelFrame>
        );
      })}
    </div>
  );
}

function PanelFrame({
  style,
  measureKey,
  placed,
  onHeight,
  children,
}: {
  style: React.CSSProperties | undefined;
  /** Changes with the width the frame is drawn at; undefined before there is one. */
  measureKey: string | undefined;
  /** False while the panel has nothing to show, and so no place on the page. */
  placed: boolean;
  onHeight: (height: number) => void;
  children: React.ReactNode;
}) {
  const frameRef = useHeight(onHeight, measureKey);
  const [glides, setGlides] = useState(false);

  useEffect(() => {
    if (!placed) return;
    // A frame after it appears, so a panel never slides in from the corner it waited in.
    const frame = requestAnimationFrame(() => setGlides(true));
    return () => {
      cancelAnimationFrame(frame);
      setGlides(false);
    };
  }, [placed]);

  return (
    <div
      ref={frameRef}
      style={style}
      className={cn(glides && "motion-safe:transition-[top,left] motion-safe:duration-200 motion-safe:ease-out")}
    >
      {children}
    </div>
  );
}
