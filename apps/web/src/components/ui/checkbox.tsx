"use client"

import type { ComponentProps } from "react"
import { CheckIcon, MinusIcon } from "lucide-react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Checkbox({
  className,
  ...props
}: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "tap-target peer size-4 shrink-0 rounded-[4px] border border-control bg-card shadow-xs transition-shadow outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground dark:aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    >
      {/* #11: the check glyph snaps in with transition-none ON PURPOSE — a
          checkbox toggle should feel instantaneous (the box fill eases via the
          root's transition-shadow; the mark itself is a crisp confirmation, not
          an animation). Deliberate, not an unreviewed default. */}
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="group/mark grid place-content-center text-current transition-none"
      >
        <CheckIcon className="size-3.5 group-data-[state=indeterminate]/mark:hidden" />
        <MinusIcon className="hidden size-3.5 group-data-[state=indeterminate]/mark:block" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
