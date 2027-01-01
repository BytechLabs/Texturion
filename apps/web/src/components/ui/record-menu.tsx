"use client";

import { ArrowLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { Slot } from "radix-ui";
import { Fragment, useRef, useState } from "react";
import type { MouseEvent, ReactElement, ReactNode } from "react";

import { ACTION_GROUPS, submenuItems, visibleActions } from '@/lib/record-actions/types';
import type { RecordAction } from '@/lib/record-actions/types';
import { useIsBelowMd } from "@/lib/use-is-below-md";
import { cn } from "@/lib/utils";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuToggleItem,
  ContextMenuTrigger,
} from "./context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuToggleItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";

/**
 * #712: renders a record's action list as a menu. The ⋯ button and the
 * right-click menu both mount THIS, so the two cannot drift: same items, same
 * order, same groups, same destructive styling, same separators.
 */
type Variant = "dropdown" | "context";

const KITS = {
  dropdown: {
    Item: DropdownMenuItem,
    Toggle: DropdownMenuToggleItem,
    Label: DropdownMenuLabel,
    Separator: DropdownMenuSeparator,
    Sub: DropdownMenuSub,
    SubTrigger: DropdownMenuSubTrigger,
    SubContent: DropdownMenuSubContent,
  },
  context: {
    Item: ContextMenuItem,
    Toggle: ContextMenuToggleItem,
    Label: ContextMenuLabel,
    Separator: ContextMenuSeparator,
    Sub: ContextMenuSub,
    SubTrigger: ContextMenuSubTrigger,
    SubContent: ContextMenuSubContent,
  },
} as const;

const ICON_CLASS = "size-4";

/** Lines up with the words beside an icon. */
const UNDER_WORDS = "pl-8";

/** A press this soon after the lines changed was meant for the line that stood there before. */
const SETTLE_MS = 350;

export function RecordMenuItems({
  actions,
  variant,
  before,
}: {
  actions: readonly RecordAction[];
  variant: Variant;
  before?: ReactNode;
}) {
  const kit = KITS[variant];
  const visible = visibleActions(actions);
  // A phone has no room beside the menu, so there a line's choices take the menu's place.
  const inPlace = useIsBelowMd();
  const [openedId, setOpenedId] = useState<string | null>(null);
  const turnedAt = useRef(0);
  const turnTo = (id: string | null) => {
    turnedAt.current = performance.now();
    setOpenedId(id);
  };
  const skipStrayPress = (event: MouseEvent) => {
    if (performance.now() - turnedAt.current < SETTLE_MS) event.stopPropagation();
  };
  const opened = inPlace ? visible.find((action) => action.id === openedId) : undefined;
  if (opened) {
    return (
      <div onClickCapture={skipStrayPress}>
        {/* The way back stays in view above a long list. */}
        <div className="sticky -top-1 z-10 -mx-1 -mt-1 bg-popover px-1 pt-1">
          <kit.Item onSelect={(event) => { event.preventDefault(); turnTo(null); }}>
            <ArrowLeft className={ICON_CLASS} strokeWidth={1.75} aria-hidden />
            <span className="font-semibold">{opened.label}</span>
          </kit.Item>
          <kit.Separator />
        </div>
        <Choices action={opened} variant={variant} className={UNDER_WORDS} />
      </div>
    );
  }
  return (
    <div onClickCapture={skipStrayPress}>
      {before}
      {ACTION_GROUPS.map((group, index) => {
        const inGroup = visible.filter((action) => action.group === group);
        if (inGroup.length === 0) return null;
        const first = ACTION_GROUPS.slice(0, index).every(
          (earlier) => !visible.some((action) => action.group === earlier),
        );
        return (
          <Fragment key={group}>
            {!first && <kit.Separator />}
            {inGroup.map((action) => (
              <Item key={action.id} action={action} variant={variant} onOpen={inPlace ? turnTo : undefined} />
            ))}
          </Fragment>
        );
      })}
    </div>
  );
}

function Item({ action, variant, onOpen }: {
  action: RecordAction;
  variant: Variant;
  /** Shows what is behind the line in the menu's own place, instead of beside it. */
  onOpen?: (id: string) => void;
}) {
  const kit = KITS[variant];
  const Icon = action.icon;
  const icon = Icon ? <Icon className={ICON_CLASS} strokeWidth={1.75} aria-hidden /> : null;
  if (action.note) {
    return (
      <kit.Label
        data-action={action.id}
        className="max-w-64 whitespace-normal text-xs font-normal text-muted-foreground"
      >
        {action.label}
      </kit.Label>
    );
  }
  if (action.submenu ?? action.inside ?? action.panel) {
    if (onOpen) {
      return (
        <kit.Item
          data-action={action.id}
          aria-haspopup="menu"
          onSelect={(event) => { event.preventDefault(); onOpen(action.id); }}
        >
          {icon}
          {action.label}
          <ChevronRight className={cn(ICON_CLASS, "ml-auto")} strokeWidth={1.75} aria-hidden />
        </kit.Item>
      );
    }
    return (
      <kit.Sub>
        <kit.SubTrigger data-action={action.id}>
          {icon}
          {action.label}
        </kit.SubTrigger>
        <kit.SubContent className="max-h-72 overflow-y-auto">
          <Choices action={action} variant={variant} />
        </kit.SubContent>
      </kit.Sub>
    );
  }
  if (action.checked !== undefined) {
    return (
      <kit.Toggle
        data-action={action.id}
        checked={action.checked}
        disabled={action.disabled}
        onSelect={
          action.keepOpen && variant === "dropdown"
            ? (event: Event) => event.preventDefault()
            : undefined
        }
        onCheckedChange={() => { void action.onSelect?.(); }}
      >
        {icon}
        {action.label}
      </kit.Toggle>
    );
  }
  return (
    <kit.Item
      data-action={action.id}
      variant={action.destructive ? "destructive" : "default"}
      disabled={action.disabled}
      onSelect={() => { void action.onSelect?.(); }}
    >
      {icon}
      {action.label}
    </kit.Item>
  );
}

/** What is behind a line, mounted only while it is open. */
function Choices({ action, variant, className }: {
  action: RecordAction;
  variant: Variant;
  /** For the lines without an icon. */
  className?: string;
}) {
  const kit = KITS[variant];
  if (action.panel) return action.panel;
  if (action.inside) {
    return action.inside.map((inner) => <Item key={inner.id} action={inner} variant={variant} />);
  }
  return submenuItems(action).map((sub) => {
    const SubIcon = sub.icon;
    return (
      <kit.Item
        key={sub.id}
        data-action={`${action.id}.${sub.id}`}
        className={SubIcon ? undefined : className}
        onSelect={() => sub.onSelect()}
      >
        {SubIcon && (
          <SubIcon className={ICON_CLASS} strokeWidth={1.75} aria-hidden />
        )}
        <span>{sub.label}</span>
        {sub.trailing && (
          <span className="ml-auto pl-4 text-xs tabular-nums text-muted-foreground">
            {sub.trailing}
          </span>
        )}
      </kit.Item>
    );
  });
}

/**
 * A menu holds the focus until it is gone and then gives it back, so an action that
 * puts the cursor somewhere (`afterClose`) runs at that moment, in place of giving it back.
 */
export function useActionsAfterClose<Action extends Pick<RecordAction, "onSelect" | "afterClose">>(actions: readonly Action[]) {
  const waiting = useRef<RecordAction["onSelect"]>(undefined);
  return {
    actions: actions.map((action) =>
      action.afterClose ? { ...action, onSelect: () => { waiting.current = action.onSelect; } } : action),
    /** True when an action ran and put the cursor somewhere. */
    closed(event: Event) {
      const before = document.activeElement;
      void waiting.current?.();
      waiting.current = undefined;
      if (document.activeElement === before) return false;
      event.preventDefault();
      return true;
    },
  };
}

/**
 * The ⋯ menu for a record. Renders NOTHING when no action is allowed (#713: no
 * button that opens an empty menu).
 */
export function RecordOverflowMenu({
  actions,
  label,
  trigger,
  className,
  contentClassName,
  align = "end",
  before,
  onCloseAutoFocus,
}: {
  actions: readonly RecordAction[];
  /** The trigger's accessible name. */
  label: string;
  /** Replaces the default ghost ⋯ button; must be a single element. */
  trigger?: ReactElement;
  className?: string;
  contentClassName?: string;
  align?: "start" | "center" | "end";
  /** View controls that are not record actions (e.g. the phone's "Show" filter). */
  before?: ReactNode;
  /** The menu is gone and about to give focus back. Prevent it to open something that takes focus instead. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const menu = useActionsAfterClose(actions);
  if (visibleActions(actions).length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {trigger ?? (
          <button
            type="button"
            aria-label={label}
            className={cn(
              "tap-target grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              className,
            )}
          >
            <MoreHorizontal aria-hidden className="size-4" strokeWidth={1.75} />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className={contentClassName}
        onCloseAutoFocus={(event) => { if (!menu.closed(event)) onCloseAutoFocus?.(event); }}
      >
        <RecordMenuItems actions={menu.actions} variant="dropdown" before={before} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Right-click, long-press (touch), and the context-menu key / Shift+F10 on a
 * focused row all open the SAME list the ⋯ button opens.
 *
 * - No allowed action: the row is returned untouched and the browser's own menu
 *   stays, so nothing of ours opens on a row with nothing to offer.
 * - Selected text inside the row keeps the browser's menu (copy, search).
 * - Closing returns focus to whatever had it, so a keyboard user is not dropped
 *   onto the page.
 *
 * `children` must be ONE element that accepts a ref and props (the row).
 */
export function RecordContextMenu({
  actions,
  children,
}: {
  actions: readonly RecordAction[];
  children: ReactElement;
}) {
  const restoreTo = useRef<HTMLElement | null>(null);
  const menu = useActionsAfterClose(actions);
  if (visibleActions(actions).length === 0) return children;
  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        onContextMenuCapture={(event: MouseEvent<HTMLElement>) => {
          if (hasSelectionInside(event.currentTarget)) {
            // Stop our trigger, and let the browser's own menu through.
            event.stopPropagation();
            return;
          }
          const active = document.activeElement;
          restoreTo.current =
            active instanceof HTMLElement && active !== document.body
              ? active
              : null;
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(event) => {
          if (menu.closed(event)) return;
          event.preventDefault();
          restoreTo.current?.focus();
        }}
      >
        <RecordMenuItems actions={menu.actions} variant="context" />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Room for the widest of these menus, on the narrowest phone. */
const MENU_WIDTH = 264;

function openMenuOnTap(event: MouseEvent<HTMLElement>) {
  const { target, currentTarget, clientX, clientY } = event;
  if (!window.matchMedia?.("(hover: none)").matches) return;
  if (!(target instanceof Element) || target.closest("a, button, audio, video, input, textarea")) return;
  if (hasSelectionInside(currentTarget)) return;
  // It opens to the right of the press, so a press near the edge starts further in.
  const inView = Math.max(8, Math.min(clientX, window.innerWidth - MENU_WIDTH));
  target.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: inView, clientY }));
}

/**
 * Something a person wrote. On a phone a press opens its menu, the same one a long
 * press and a right click open. A mouse keeps its press for selecting words, and
 * finds the menu in the `RecordHoverMenu` beside it.
 */
export function RecordPressMenu({ actions, children }: {
  actions: readonly RecordAction[];
  /** One element that takes a ref and props. */
  children: ReactElement;
}) {
  return (
    <RecordContextMenu actions={actions}>
      {visibleActions(actions).length === 0 ? children : <Slot.Root onClick={openMenuOnTap}>{children}</Slot.Root>}
    </RecordContextMenu>
  );
}

/**
 * The ⋯ of a `RecordPressMenu` on a computer, there while the pointer or the focus is
 * inside the nearest `group/message`. On a phone only a screen reader finds it.
 */
export function RecordHoverMenu({ actions, label, describedBy }: {
  actions: readonly RecordAction[];
  label: string;
  describedBy?: string;
}) {
  return (
    <RecordOverflowMenu
      actions={actions}
      label={label}
      contentClassName="min-w-44"
      trigger={
        <button
          type="button"
          aria-label={label}
          aria-describedby={describedBy}
          className={cn(
            "tap-target shrink-0 rounded-full p-1 text-foreground-tertiary transition-[color,opacity] duration-150 ease-out",
            "hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            "[@media(hover:none)]:sr-only",
            "opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
          )}
        >
          <MoreHorizontal aria-hidden className="size-4" strokeWidth={1.75} />
        </button>
      }
    />
  );
}

/** Is there highlighted text inside this element? */
export function hasSelectionInside(element: HTMLElement): boolean {
  const selection = typeof window === "undefined" ? null : window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return false;
  }
  return (
    selection.toString().trim() !== "" &&
    element.contains(selection.getRangeAt(0).commonAncestorContainer)
  );
}
