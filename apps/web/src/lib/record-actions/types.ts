import type { ComponentType, ReactNode } from "react";

/**
 * #712: ONE action list per record type.
 *
 * A record's actions (label, icon, group, destructive, whether the viewer may
 * do it) are written once, by a builder per type, and every surface that offers
 * them (the ⋯ menu, the right-click / long-press menu) renders THAT list. Two
 * menus for one record can therefore never disagree, because there is only one
 * list to disagree with.
 *
 * Groups follow the #710 thread menu: what you do to the record's state,
 * then alerts, then attachments, then the spam / block / delete group last.
 */
export const ACTION_GROUPS = [
  "primary",
  "state",
  "alerts",
  "attachments",
  "danger",
] as const;

export type ActionGroup = (typeof ACTION_GROUPS)[number];

export type ActionIcon = ComponentType<{
  className?: string;
  strokeWidth?: number;
  "aria-hidden"?: boolean;
}>;

export interface RecordSubAction {
  id: string;
  label: string;
  /** Muted text at the row's end, e.g. the time a snooze preset resolves to. */
  trailing?: string;
  icon?: ActionIcon;
  onSelect: () => void;
}

export interface RecordAction {
  id: string;
  label: string;
  icon?: ActionIcon;
  group: ActionGroup;
  /**
   * Whether this viewer may do it. A false action is never rendered (#713: no
   * dead items), and a record with none allowed opens no menu at all.
   */
  allowed: boolean;
  destructive?: boolean;
  /** Defined means a toggle: it names a STATE and shows a trailing box (#465). */
  checked?: boolean;
  /** Toggles in the ⋯ menu stay open so several can be flipped in one pass. */
  keepOpen?: boolean;
  /** Puts the cursor somewhere itself, so it waits until the menu is gone. */
  afterClose?: boolean;
  disabled?: boolean;
  /** Plain explanatory text, not something to press (e.g. a carrier STOP note). */
  note?: boolean;
  /** A function is called only when the submenu opens. */
  submenu?: RecordSubAction[] | (() => RecordSubAction[]);
  /** Rarely used actions behind this one line. With one of them allowed, that one stands here itself. */
  inside?: readonly RecordAction[];
  /** Menu items behind this line that a list of actions can't hold, such as people with a face. */
  panel?: ReactNode;
  onSelect?: () => void | Promise<void>;
}

/** A submenu's items, building them if they are built on open. */
export function submenuItems(action: RecordAction): RecordSubAction[] {
  const { submenu } = action;
  return typeof submenu === "function" ? submenu() : (submenu ?? []);
}

/** The actions this viewer may take, in group order (stable within a group). */
export function visibleActions(actions: readonly RecordAction[]): RecordAction[] {
  const allowed = actions.filter((action) => action.allowed).flatMap((action) => {
    if (!action.inside) return [action];
    const inside = visibleActions(action.inside);
    return inside.length > 1 ? [{ ...action, inside }] : inside;
  });
  return ACTION_GROUPS.flatMap((group) =>
    allowed.filter((action) => action.group === group),
  );
}

/** Just the ids, in render order. The parity tests compare these. */
export function actionIds(actions: readonly RecordAction[]): string[] {
  return visibleActions(actions).map((action) => action.id);
}
