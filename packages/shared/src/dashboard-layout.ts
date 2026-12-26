/**
 * #736: what follows the list of needs on the For you page, as panels a member
 * arranges: which ones, in what order, and how wide. Stored per member
 * (`company_members.dashboard_layout`). Somebody who never arranges anything
 * gets one line for each, which opens where it stands (D247).
 *
 * Widths are thirds of the widest screen. Heights are the panels' own, so the
 * page is packed by `placePanels`, which never leaves a hole beside a shorter
 * neighbour: a wide panel that would is narrowed until it fits.
 */
export const LAYOUT_PANEL_IDS = [
  "unassigned",
  "tasks",
  "money_owed",
  "outstanding_quotes",
  "recent_calls",
  "response_time",
  "pipeline",
  "satisfaction",
  "lead_sources",
] as const;

export type LayoutPanelId = (typeof LAYOUT_PANEL_IDS)[number];

/**
 * What a stored layout may name. "Chase these" and "Waiting on you" are in the
 * list of needs now, but phones that aren't updated yet still arrange them.
 */
export const STORED_PANEL_IDS = [...LAYOUT_PANEL_IDS, "follow_ups", "waiting"] as const;

/** "line" is one line that opens where it stands; the rest are widths of an open panel. */
export const PANEL_SIZES = ["line", "third", "two_thirds", "full"] as const;

export type PanelSize = (typeof PANEL_SIZES)[number];

/** Columns a size takes on a three-column screen. */
export const PANEL_SPAN: Record<PanelSize, 1 | 2 | 3> = {
  line: 1,
  third: 1,
  two_thirds: 2,
  full: 3,
};

export interface LayoutEntry {
  id: LayoutPanelId;
  size: PanelSize;
}

export interface DashboardLayout {
  panels: LayoutEntry[];
}

/** The page nobody has arranged: one line for each. */
export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayout = {
  panels: LAYOUT_PANEL_IDS.map((id) => ({ id, size: "line" })),
};

function isPanelSize(value: unknown): value is PanelSize {
  return (PANEL_SIZES as readonly unknown[]).includes(value);
}

/**
 * A stored or submitted layout made safe to render, or null for "use the
 * default". Unknown panels and sizes are dropped rather than refused, like
 * `normaliseHiddenPanels`: a layout written by a newer client should still
 * draw, and a panel this build has withdrawn simply goes. `known` is what the
 * caller keeps: the Worker stores more than a client draws.
 */
export function normaliseDashboardLayout<Id extends string = LayoutPanelId>(
  raw: unknown,
  known: readonly Id[] = LAYOUT_PANEL_IDS as readonly string[] as readonly Id[],
): { panels: { id: Id; size: PanelSize }[] } | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { panels } = (raw as { panels?: unknown });
  if (!Array.isArray(panels)) return null;
  const seen = new Set<Id>();
  const clean: { id: Id; size: PanelSize }[] = [];
  for (const entry of panels) {
    if (typeof entry !== "object" || entry === null) continue;
    const { id: given, size } = entry as { id?: unknown; size?: unknown };
    const id = known.find((one) => one === given);
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    clean.push({ id, size: isPanelSize(size) ? size : "third" });
  }
  return { panels: clean };
}

/** The panels a layout leaves off, in catalogue order: what "Add a panel" offers. */
export function panelsNotInLayout(layout: DashboardLayout): LayoutPanelId[] {
  const on = new Set(layout.panels.map((entry) => entry.id));
  return LAYOUT_PANEL_IDS.filter((id) => !on.has(id));
}

export interface PanelBox {
  id: string;
  /** Columns wanted, 1 to 3; more than the screen has is clamped. */
  span: number;
  /** The panel's rendered height, in pixels. */
  height: number;
}

export interface PanelPlacement {
  id: string;
  column: number;
  span: number;
  top: number;
}

/**
 * Packs panels top-down, each at the highest place it fits.
 *
 * A panel spanning columns that end at different heights would leave a hole
 * under the shorter one, so it is placed only where those columns end within
 * `gap` of each other, and is narrowed until such a place exists. One column
 * always fits, so every panel is placed and no column ever holds a hole taller
 * than the gap beside a neighbour. `narrowToFit: false` packs without that
 * rule, for the test that proves it matters.
 */
export function placePanels(
  boxes: readonly PanelBox[],
  columns: number,
  gap: number,
  options: { narrowToFit?: boolean } = {},
): { placements: PanelPlacement[]; height: number } {
  const narrowToFit = options.narrowToFit ?? true;
  const cols = Math.max(1, Math.floor(columns));
  const nextTop: number[] = Array.from({ length: cols }, () => 0);
  const placements: PanelPlacement[] = [];

  for (const box of boxes) {
    const wanted = Math.min(cols, Math.max(1, Math.floor(box.span)));
    let chosen: PanelPlacement | null = null;
    for (let span = wanted; span >= 1 && chosen === null; span--) {
      for (let column = 0; column + span <= cols; column++) {
        const tops = nextTop.slice(column, column + span);
        const top = Math.max(...tops);
        const hole = top - Math.min(...tops);
        if (narrowToFit && hole > gap) continue;
        if (chosen === null || top < chosen.top) chosen = { id: box.id, column, span, top };
      }
      if (!narrowToFit) break;
    }
    // One column never leaves a hole, so the loop above always chooses.
    const placed = chosen!;
    placements.push(placed);
    for (let { column } = placed; column < placed.column + placed.span; column++) {
      nextTop[column] = placed.top + box.height + gap;
    }
  }

  const height = placements.length === 0 ? 0 : Math.max(...nextTop) - gap;
  return { placements, height };
}

/** One line, a third, two thirds, full, then back: the one size control. */
export function nextPanelSize(size: PanelSize): PanelSize {
  return PANEL_SIZES[(PANEL_SIZES.indexOf(size) + 1) % PANEL_SIZES.length];
}

/** Moves a panel `delta` places through the order, stopping at either end. */
export function movePanel(
  layout: DashboardLayout,
  id: LayoutPanelId,
  delta: number,
): DashboardLayout {
  const from = layout.panels.findIndex((entry) => entry.id === id);
  if (from === -1) return layout;
  const to = Math.min(layout.panels.length - 1, Math.max(0, from + delta));
  if (to === from) return layout;
  const panels = [...layout.panels];
  const [entry] = panels.splice(from, 1);
  panels.splice(to, 0, entry);
  return { panels };
}

/** Puts a dragged panel where the one it was dropped on stood. */
export function movePanelTo(
  layout: DashboardLayout,
  id: LayoutPanelId,
  target: LayoutPanelId,
): DashboardLayout {
  const to = layout.panels.findIndex((entry) => entry.id === target);
  const from = layout.panels.findIndex((entry) => entry.id === id);
  if (to === -1 || from === -1) return layout;
  return movePanel(layout, id, to - from);
}

export function resizePanel(
  layout: DashboardLayout,
  id: LayoutPanelId,
  size: PanelSize,
): DashboardLayout {
  return {
    panels: layout.panels.map((entry) => (entry.id === id ? { ...entry, size } : entry)),
  };
}

export function removePanel(layout: DashboardLayout, id: LayoutPanelId): DashboardLayout {
  return { panels: layout.panels.filter((entry) => entry.id !== id) };
}

/** Adds a panel at the end, as a line; a panel already on the page stays where it is. */
export function addPanel(layout: DashboardLayout, id: LayoutPanelId): DashboardLayout {
  if (layout.panels.some((entry) => entry.id === id)) return layout;
  return { panels: [...layout.panels, { id, size: "line" }] };
}
