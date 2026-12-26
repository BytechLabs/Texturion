"use client";

import { MoreHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

/**
 * A page's quieter actions in one menu beside its main action. A page that
 * shows them as buttons on a wide screen hides the menu there with `className`.
 */
export function HeaderMoreMenu({
  children,
  name,
  className,
  onCloseAutoFocus,
}: {
  children: React.ReactNode;
  /** What the menu acts on, for a pane that sits beside another with a menu of its own. */
  name?: string;
  className?: string;
  /** For an item that hides this menu's button, which can't take the focus back. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className={cn("-mx-1.5", className)}
          aria-label={name ? t("recordMenu.moreActionsFor", { name }) : t("thread.moreActions")}
        >
          <MoreHorizontal strokeWidth={1.75} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        // The page's margin on a phone, where the button can sit on the left.
        collisionPadding={16}
        className="w-56"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
