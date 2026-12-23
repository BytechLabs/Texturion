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
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className={cn("-mx-1.5", className)}
          aria-label={t("thread.moreActions")}
        >
          <MoreHorizontal strokeWidth={1.75} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
