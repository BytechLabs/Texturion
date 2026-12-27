"use client";

import { ChevronDown } from "lucide-react";

import type { LeadTone } from "@/components/thread/lead-tone";
import type { NextAction } from "@/components/thread/use-money";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** The button for the one thing to do next. With more than one way to do it, it asks which. */
export function NextStep({ label, busy = false, heading, actions, instead, tone }: NextAction & { tone?: LeadTone }) {
  // Filled where it answers what the conversation leads with, and plain anywhere else.
  const look = {
    variant: tone && tone !== "plain" ? "default" as const : "outline" as const,
    className: cn(
      tone === "today" && "bg-app-today-ink text-app-today hover:bg-app-today-ink/90",
      tone === "failed" && "bg-app-failed-ink text-app-failed hover:bg-app-failed-ink/90",
    ),
  };
  if (actions.length === 1 && !instead) {
    return (
      <Button type="button" {...look} size="sm" disabled={busy} onClick={() => actions[0].onSelect()}>
        {label}
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" {...look} className={cn(look.className, "gap-1 pr-2!")} size="sm" disabled={busy}>
          {label}
          <ChevronDown className="size-3" strokeWidth={2} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-64">
        {heading && <DropdownMenuLabel>{heading}</DropdownMenuLabel>}
        {actions.map((action) => (
          <DropdownMenuItem key={action.id} onSelect={() => action.onSelect()}>
            {action.short ?? action.label}
          </DropdownMenuItem>
        ))}
        {instead && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => instead.onSelect()}>{instead.label}</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
