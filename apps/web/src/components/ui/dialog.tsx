"use client"

import { useSyncExternalStore } from "react"
import type { ComponentProps } from "react"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { NoticesInReach } from "@/components/ui/notices-in-reach"
import { keepOpenForCallsAndNotices, keepOpenForNotices, useTypedWords } from "@/components/ui/outside-press"
import { useT } from "@/i18n/provider"
import { currentProofDemand, watchProofDemand } from "@/lib/api/proof"

function Dialog({
  ...props
}: ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className
      )}
      {...props}
    />
  )
}

/** A long title would run under the button that closes the dialog. */
const CLEAR_OF_CLOSE =
  "[&_[data-slot=dialog-header]_[data-slot=dialog-title]]:px-6 sm:[&_[data-slot=dialog-header]_[data-slot=dialog-title]]:pl-0 md:[&_[data-slot=dialog-header]_[data-slot=dialog-title]]:pr-4"

function DialogContent({
  className,
  bodyClassName,
  children,
  showCloseButton = true,
  asksForProof = false,
  onPointerDownOutside,
  onInteractOutside,
  onEscapeKeyDown,
  onFocusCapture,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & {
  /** The part that scrolls. The cross stays in view beside it. */
  bodyClassName?: string
  showCloseButton?: boolean
  /** The question for a code. Every other dialog steps aside for it and keeps what was typed. */
  asksForProof?: boolean
}) {
  const t = useT()
  const isProving = useSyncExternalStore(watchProofDemand, currentProofDemand, () => null) !== null
  const aside = isProving && !asksForProof && "invisible"
  const typed = useTypedWords()
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay className={cn(aside)} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        onFocusCapture={(event) => {
          typed.remember(event)
          onFocusCapture?.(event)
        }}
        onPointerDownOutside={keepOpenForCallsAndNotices(onPointerDownOutside)}
        onInteractOutside={keepOpenForCallsAndNotices(typed.keepOpen(onInteractOutside))}
        onEscapeKeyDown={keepOpenForNotices(onEscapeKeyDown)}
        className={cn(
          // Clipped and not hidden, or bringing a row into view scrolls this box too and cuts off the title.
          "fixed top-[calc(50%+var(--call-bar)/2)] left-[50%] z-50 flex max-h-[calc(100dvh-2rem-var(--call-bar))] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] flex-col overflow-clip rounded-lg border bg-background shadow-lg duration-200 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-lg",
          className,
          aside
        )}
        {...props}
      >
        <NoticesInReach />
        <div
          data-slot="dialog-body"
          className={cn(
            "grid min-h-0 grid-cols-1 gap-4 overflow-y-auto overscroll-contain p-6",
            // What the keyboard or the app brings into view stops clear of the title and the buttons that stay.
            "has-[[data-pinned]]:scroll-py-20",
            showCloseButton && CLEAR_OF_CLOSE,
            bodyClassName
          )}
        >
          {children}
        </div>
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="absolute top-0.5 right-0.5 z-20 grid size-11 place-items-center rounded-md bg-inherit text-foreground/70 transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset disabled:pointer-events-none md:top-2 md:right-2 md:size-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">{t("common.close")}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({
  className,
  isPinned = false,
  ...props
}: ComponentProps<"div"> & {
  /** Stays in view while a long dialog scrolls behind it, so the cross beside it never lies over what scrolls. */
  isPinned?: boolean
}) {
  return (
    <div
      data-slot="dialog-header"
      data-pinned={isPinned || undefined}
      className={cn(
        "flex flex-col gap-2 text-center sm:text-left",
        isPinned && "sticky -top-6 z-10 -mx-6 -mt-6 bg-background px-6 pt-6 pb-2",
        className
      )}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  isPinned = false,
  ...props
}: ComponentProps<"div"> & {
  /** Stays in view while a long dialog scrolls behind it. */
  isPinned?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        isPinned && "sticky -bottom-6 z-10 -mx-6 -mb-6 bg-background px-6 pt-3 pb-6",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-tight font-semibold text-balance", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
