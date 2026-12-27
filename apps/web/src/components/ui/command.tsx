"use client"

import { useLayoutEffect, useRef } from "react"
import type { ComponentProps } from "react"
import { Command as CommandPrimitive } from "cmdk"
import { SearchIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { useT } from "@/i18n/provider"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

function Command({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        "flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground",
        className
      )}
      {...props}
    />
  )
}

function CommandDialog({
  // The fallbacks are resolved in the body rather than here: a default in the
  // destructuring cannot call a hook, and the sr-only heading is what a screen
  // reader announces when a caller supplies no words of its own.
  title,
  description,
  children,
  className,
  showCloseButton = true,
  commandProps,
  ...props
}: ComponentProps<typeof Dialog> & {
  title?: string
  description?: string
  className?: string
  showCloseButton?: boolean
  commandProps?: ComponentProps<typeof Command>
}) {
  const t = useT()
  return (
    <Dialog {...props}>
      <DialogContent
        // Held by its top edge: the box typed in stays put as results come and
        // go, and a phone's keyboard doesn't cover it.
        className={cn("top-[12%] translate-y-0", className)}
        bodyClassName="overflow-hidden p-0"
        showCloseButton={showCloseButton}
      >
        {/* Inside DialogContent so the (portalled) title/description mount only
            with the open dialog — as a Dialog sibling it rendered a persistent
            stray sr-only heading in the DOM even while closed. */}
        <DialogHeader className="sr-only">
          <DialogTitle>{title ?? t("misc.commandPaletteTitle")}</DialogTitle>
          <DialogDescription>
            {description ?? t("misc.commandPaletteDescription")}
          </DialogDescription>
        </DialogHeader>
        <Command {...commandProps} className="**:data-[slot=command-input-wrapper]:h-12 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]]:px-2 [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]>svg]:h-5 [&_[cmdk-item]>svg]:w-5">
          {children}
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function CommandInput({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div
      data-slot="command-input-wrapper"
      className="flex h-10 items-center gap-2 border-b pl-3 pr-10"
    >
      <SearchIcon className="size-4 shrink-0 opacity-50" />
      <CommandPrimitive.Input
        data-slot="command-input"
        className={cn(
          // #238 — `text-base md:text-sm`, not a flat `text-sm`. Below 16px
          // Mobile Safari ZOOMS the whole page when a field takes focus, and
          // the palette opens with focus already in this one: on a phone,
          // pressing the search shortcut lurched the page every time. The
          // desktop size is unchanged.
          "flex h-10 w-full rounded-md bg-transparent px-1.5 py-2 text-base md:text-sm outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
          // #238 — the palette's search field had `outline-hidden` and nothing
          // in its place: focus arrived and there was no indicator at all
          // (2.4.7). Easy to miss by eye, because the palette opens with focus
          // already here, so the state nobody sees is the one where a reader
          // has Tabbed down into the results and back up again.
          //
          // INSET, because this input fills a 36px header row that already has
          // a bottom border: an outset ring would be clipped by the row and
          // collide with that border. `ring-inset` is the established answer
          // here — five other controls in this codebase use it for the same
          // reason — and the ring is opaque for the reason FA-11 exists.
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          className
        )}
        {...props}
      />
    </div>
  )
}

function CommandList({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      className={cn(
        "max-h-[300px] scroll-py-1 overflow-x-hidden overflow-y-auto",
        className
      )}
      {...props}
    />
  )
}

function CommandEmpty({
  ...props
}: ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className="py-6 text-center text-sm"
      {...props}
    />
  )
}

function CommandGroup({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        "overflow-hidden p-1 text-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

function CommandSeparator({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Separator>) {
  const rule = useRef<HTMLDivElement>(null)

  /**
   * #238 — a listbox may own `option` and `group`, and nothing else.
   *
   * cmdk renders this divider as `role="separator"`, which made the palette's
   * entire result list invalid: axe reports `aria-required-children` CRITICAL
   * on the listbox, and a screen reader is handed a list whose contents it
   * cannot enumerate. That list is the app's whole keyboard search surface.
   *
   * `presentation` is what this element actually is — a one-pixel rule. The
   * grouping it hints at is already carried by the `role="group"` wrappers and
   * their headings, so nothing leaves the accessible tree; the decoration just
   * stops claiming to be structure.
   *
   * Set on the NODE rather than passed as a prop, because cmdk writes its own
   * `role` after spreading ours — passing `role="presentation"` looks like it
   * works and changes nothing, which is how I first "fixed" this. Verified
   * against the rendered DOM, not the source.
   */
  useLayoutEffect(() => {
    rule.current?.setAttribute("role", "presentation")
  })

  return (
    <CommandPrimitive.Separator
      ref={rule}
      data-slot="command-separator"
      className={cn("-mx-1 h-px bg-border", className)}
      {...props}
    />
  )
}

function CommandItem({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        "relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden transition-colors duration-150 ease-out select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

function CommandShortcut({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="command-shortcut"
      className={cn(
        "ml-auto text-xs tracking-widest text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
}
