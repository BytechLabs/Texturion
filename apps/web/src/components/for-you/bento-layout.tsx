"use client";

import { PANEL_SPAN, placePanels } from "@loonext/shared";
import type { LayoutPanelId, PanelSize } from "@loonext/shared";
import { ArrowLeft, ArrowRight, Columns3, GripVertical, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

import { PANEL_LABEL_KEYS, PANEL_SIZE_KEYS } from "./panel-catalogue";

/** Space between panels, in pixels: the page's own 24px rhythm. */
export const BENTO_GAP = 24;

/** Columns for the width the page actually has, which the sidebar changes. */
export function columnsForWidth(width: number): number {
  if (width >= 1040) return 3;
  if (width >= 680) return 2;
  return 1;
}

interface ArrangedCell {
  id: LayoutPanelId;
  size: PanelSize;
  node: React.ReactNode;
}

/** A panel the member arranges, or one that keeps its place at the top of the page. */
export type BentoCell = ArrangedCell | { id: "needs" | "lines"; node: React.ReactNode };

/**
 * Columns a cell takes. What needs somebody has the room and the lines stand
 * beside it, down to one column.
 */
function cellSpan(cell: BentoCell, columns: number): number {
  if ("size" in cell) return Math.min(PANEL_SPAN[cell.size], columns);
  return cell.id === "needs" ? Math.max(1, columns - 1) : 1;
}

export interface BentoEditing {
  onMove: (id: LayoutPanelId, delta: number) => void;
  onMoveTo: (id: LayoutPanelId, target: LayoutPanelId) => void;
  onResize: (id: LayoutPanelId) => void;
  onRemove: (id: LayoutPanelId) => void;
}

/** The width of a frame `span` columns wide, as a share of the container. */
function spanWidth(span: number, columns: number): string {
  return `calc((100% + ${BENTO_GAP}px) * ${span} / ${columns} - ${BENTO_GAP}px)`;
}

/** Reports an element's height before paint whenever `measureKey` changes, then on every resize. */
function useHeight(
  onHeight: (height: number) => void,
  measureKey?: string,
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
export function BentoLayout({
  cells,
  editing,
}: {
  cells: readonly BentoCell[];
  /** Present while the member is arranging the page. */
  editing?: BentoEditing;
}) {
  const [width, setWidth] = useState(0);
  const [heights, setHeights] = useState<Partial<Record<BentoCell["id"], number>>>({});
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
  const arranged = cells.filter((cell) => "size" in cell);
  const placed = new Map(layout.placements.map((p) => [p.id as BentoCell["id"], p]));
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
            cell={cell}
            position={arranged.findIndex(({ id }) => id === cell.id)}
            count={arranged.length}
            style={style}
            measureKey={width === 0 ? undefined : `${width}:${columns}:${span}`}
            placed={positioned && place !== undefined}
            editing={editing}
            onHeight={(height) =>
              setHeights((previous) =>
                previous[cell.id] === height ? previous : { ...previous, [cell.id]: height },
              )
            }
          />
        );
      })}
    </div>
  );
}

function PanelFrame({
  cell,
  position,
  count,
  style,
  measureKey,
  placed,
  editing: arranging,
  onHeight,
}: {
  cell: BentoCell;
  /** Its place among the panels that can be moved. */
  position: number;
  count: number;
  style: React.CSSProperties | undefined;
  /** Changes with the width the frame is drawn at; undefined before there is one. */
  measureKey: string | undefined;
  /** False while the panel has nothing to show, and so no place on the page. */
  placed: boolean;
  editing: BentoEditing | undefined;
  onHeight: (height: number) => void;
}) {
  const t = useT();
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const frameRef = useHeight(onHeight, measureKey);
  const contentRef = useHeight(setContentHeight);
  const [dropTarget, setDropTarget] = useState(false);
  const [glides, setGlides] = useState(false);
  const movable = arranging && "size" in cell ? cell : null;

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
      className={cn(
        glides && "motion-safe:transition-[top,left] motion-safe:duration-200 motion-safe:ease-out",
        movable && "rounded-app-card outline-dashed outline-1 outline-offset-4 outline-app-line",
        dropTarget && "outline-2 outline-app-olive",
      )}
      onDragOver={
        movable
          ? (event) => {
              event.preventDefault();
              setDropTarget(true);
            }
          : undefined
      }
      onDragLeave={movable ? () => setDropTarget(false) : undefined}
      onDrop={
        movable
          ? (event) => {
              event.preventDefault();
              setDropTarget(false);
              const dragged = event.dataTransfer.getData("text/plain") as LayoutPanelId;
              if (dragged && dragged !== movable.id) arranging?.onMoveTo(dragged, movable.id);
            }
          : undefined
      }
    >
      {movable && arranging && (
        <EditBar
          cell={movable}
          // An open panel shows its own heading; a line or an empty one needs naming here.
          named={movable.size === "line" || contentHeight === 0}
          first={position === 0}
          last={position === count - 1}
          editing={arranging}
        />
      )}
      {/* While arranging, a panel is something to move, not to use. */}
      <div ref={contentRef} inert={arranging ? true : undefined} className={cn(arranging && !movable && "opacity-50")}>
        {movable?.size !== "line" && cell.node}
      </div>
      {movable && movable.size !== "line" && contentHeight === 0 && (
        <p className="rounded-app-card border border-dashed border-app-line px-4 py-6 text-center text-[13px] text-app-muted">
          {t("inbox.forYouPanelEmpty")}
        </p>
      )}
    </div>
  );
}

/** What can be done with one panel while the page is being arranged. */
function EditBar({
  cell,
  named,
  first,
  last,
  editing,
}: {
  cell: ArrangedCell;
  named: boolean;
  first: boolean;
  last: boolean;
  editing: BentoEditing;
}) {
  const t = useT();
  const panel = t(PANEL_LABEL_KEYS[cell.id]);
  return (
    <div className={cn("flex items-center gap-1", cell.size !== "line" && "mb-2")}>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The panel also has move controls. */}
      <span
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData("text/plain", cell.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        aria-label={t("inbox.forYouDragPanel", { panel })}
        role="img"
        className="grid size-8 cursor-grab place-items-center rounded-[9px] text-app-muted active:cursor-grabbing"
      >
        <GripVertical className="size-4" strokeWidth={1.75} aria-hidden />
      </span>
      <span className="mr-auto min-w-0 text-[13px] font-medium leading-snug text-app-ink">{named ? panel : null}</span>
      <EditButton label={t("inbox.forYouMoveEarlier", { panel })} disabled={first} onClick={() => editing.onMove(cell.id, -1)}>
        <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
      </EditButton>
      <EditButton label={t("inbox.forYouMoveLater", { panel })} disabled={last} onClick={() => editing.onMove(cell.id, 1)}>
        <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden />
      </EditButton>
      <EditButton
        label={t("inbox.forYouResizePanel", { panel, size: t(PANEL_SIZE_KEYS[cell.size]) })}
        onClick={() => editing.onResize(cell.id)}
      >
        <Columns3 className="size-4" strokeWidth={1.75} aria-hidden />
      </EditButton>
      <EditButton label={t("inbox.forYouRemovePanel", { panel })} onClick={() => editing.onRemove(cell.id)}>
        <X className="size-4" strokeWidth={1.75} aria-hidden />
      </EditButton>
    </div>
  );
}

function EditButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="tap-target grid size-8 place-items-center rounded-[9px] text-app-muted transition-colors hover:bg-app-hover hover:text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
    >
      {children}
    </button>
  );
}
