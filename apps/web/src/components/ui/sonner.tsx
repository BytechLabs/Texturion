"use client"

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useTheme } from "next-themes"
import { useEffect } from "react"
import type { RefObject } from "react"
import { Toaster as Sonner } from 'sonner';
import type { ToasterProps } from 'sonner';

import { useT } from "@/i18n/provider";

export const TOAST_SHORTCUT = {
  hotkey: ["altKey", "KeyT"],
  cap: "Alt+T",
};

/** On a phone, notices stand above this instead of over it: the box people write in next. */
export function useNoticesAbove(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const box = ref.current
    if (!box || typeof ResizeObserver === "undefined") return
    const root = document.documentElement
    const observer = new ResizeObserver(() => {
      root.style.setProperty("--notices-above", `${box.offsetHeight}px`)
    })
    observer.observe(box)
    return () => {
      observer.disconnect()
      root.style.removeProperty("--notices-above")
    }
  }, [ref])
}

function Toaster(props: ToasterProps) {
  const { theme = "system" } = useTheme()
  const t = useT();
  const label = t("shell.recentNotifications");

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      hotkey={TOAST_SHORTCUT.hotkey}
      containerAriaLabel={label}
      customAriaLabel={`${label} (${TOAST_SHORTCUT.cap})`}
      // The tab bar (56px and the safe area) stays until `lg`, past the width
      // where sonner stops counting as a phone. Messages stay clear of a
      // `SelectionBar` too.
      className="toaster group [--toast-bottom:calc(env(safe-area-inset-bottom)+4.75rem+var(--notices-above,0px))] in-[body:has([data-slot=selection-bar])]:[--toast-bottom:calc(env(safe-area-inset-bottom)+8.5rem)] lg:[--toast-bottom:24px] lg:in-[body:has([data-slot=selection-bar])]:[--toast-bottom:5rem]"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      offset={{ bottom: "var(--toast-bottom)" }}
      mobileOffset={{ bottom: "var(--toast-bottom)", left: "1rem", right: "1rem" }}
      // `--app-r-…` are set only inside the signed-in app.
      toastOptions={{
        classNames: {
          toast: "group-[.toaster]:border-app-line group-[.toaster]:shadow-lg",
          actionButton: "h-8! rounded-[var(--app-r-ctrl,var(--radius))]! px-3! text-[13px]!",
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
