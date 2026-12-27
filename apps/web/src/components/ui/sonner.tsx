"use client"

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useTheme } from "next-themes"
import { useSyncExternalStore } from "react"
import { Toaster as Sonner } from 'sonner';
import type { ToasterProps } from 'sonner';

import { setNotices } from "@/components/ui/notices-in-reach";
import { useT } from "@/i18n/provider";

export const TOAST_SHORTCUT = {
  hotkey: ["altKey", "KeyT"],
  cap: "Alt+T",
};

const NOTICE_BUTTON = "h-8! rounded-[var(--app-r-ctrl,var(--radius))]! px-3! text-[13px]!"

/** Where notices start on a small screen, from the top. Null: at the bottom, as everywhere else. */
let noticesTop: number | null = null
const topWatchers = new Set<() => void>()

function setNoticesTop(top: number | null) {
  if (top === noticesTop) return
  noticesTop = top
  for (const changed of topWatchers) changed()
}

/**
 * On a phone the bottom of a conversation is its newest text and the box to
 * answer it, so while one is open notices stand at the top of it.
 */
export function showNoticesAtTopOf(conversation: HTMLElement): () => void {
  if (typeof ResizeObserver === "undefined") return () => {}
  const observer = new ResizeObserver(() => {
    const isSmall = window.matchMedia("(max-width: 1023.98px)").matches
    setNoticesTop(isSmall ? Math.round(conversation.getBoundingClientRect().top) : null)
  })
  observer.observe(conversation)
  return () => {
    observer.disconnect()
    setNoticesTop(null)
  }
}

function watchNoticesTop(changed: () => void) {
  topWatchers.add(changed)
  return () => void topWatchers.delete(changed)
}

function Toaster({ position, ...props }: ToasterProps) {
  const top = useSyncExternalStore(watchNoticesTop, () => noticesTop, () => null)
  const { theme = "system" } = useTheme()
  const t = useT();
  const label = t("shell.recentNotifications");

  return (
    <Sonner
      ref={setNotices}
      theme={theme as ToasterProps["theme"]}
      hotkey={TOAST_SHORTCUT.hotkey}
      containerAriaLabel={label}
      customAriaLabel={`${label} (${TOAST_SHORTCUT.cap})`}
      // The tab bar (56px and the safe area) stays until `lg`, past the width
      // where sonner stops counting as a phone. Messages stay clear of a
      // `SelectionBar` too.
      className="toaster group [--toast-bottom:calc(env(safe-area-inset-bottom)+4.75rem)] in-[body:has([data-slot=selection-bar])]:[--toast-bottom:calc(env(safe-area-inset-bottom)+8.5rem)] lg:[--toast-bottom:24px] lg:in-[body:has([data-slot=selection-bar])]:[--toast-bottom:5rem]"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      position={top === null ? position : "top-left"}
      offset={{ top: (top ?? 0) + 8, bottom: "var(--toast-bottom)" }}
      mobileOffset={{ top: (top ?? 0) + 8, bottom: "var(--toast-bottom)", left: "1rem", right: "1rem" }}
      // `--app-r-…` are set only inside the signed-in app.
      toastOptions={{
        classNames: {
          // A dialog switches presses off for everything outside it, and a notice is outside.
          toast: "pointer-events-auto group-[.toaster]:border-app-line group-[.toaster]:shadow-lg",
          actionButton: NOTICE_BUTTON,
          cancelButton: NOTICE_BUTTON,
        },
      }}
      style={
        {
          fontFamily: "inherit",
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--app-r-card, var(--radius))",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
