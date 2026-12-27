"use client"

import { useSyncExternalStore } from "react"
import { FocusScope } from "radix-ui/internal"

let notices: HTMLElement | null = null
const listeners = new Set<() => void>()

/** Where notices are shown. A panel opened by a link can be there first. */
export function setNotices(list: HTMLElement | null) {
  notices = list
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * A panel keeps the keyboard inside itself. With this in it, Alt+T still goes to the notice on
 * top of it, so Undo can be pressed there, and Escape or Tab comes back.
 */
export function NoticesInReach() {
  FocusScope.useFocusScopeBranch(useSyncExternalStore(subscribe, () => notices, () => null))
  return null
}
