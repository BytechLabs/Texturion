"use client";

import { MoreHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";

/**
 * A page's quieter actions on a phone, in one menu beside its main action. A
 * wide screen has room to show them as buttons, so the page hides those below
 * `md` and this from `md` up.
 */
export function HeaderMoreMenu({ children }: { children: React.ReactNode }) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="-mx-1.5 md:hidden"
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
