"use client";

import { ChevronDown, Eye, Send } from "lucide-react";
import { useRouter } from "next/navigation";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { LineAction } from "@/components/thread/use-money";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

/** How many show until somebody asks for the rest. */
const MENU_ROWS_SHOWN = 5;

/** The rows to show first. One or two are never left out alone: "Show all" takes a press and a line itself. */
export function firstMenuRows<T>(rows: readonly T[]): readonly T[] {
  return rows.length < MENU_ROWS_SHOWN + 3 ? rows : rows.slice(0, MENU_ROWS_SHOWN);
}

/** Who, what for and how much. Pressing it says what can be done about it (D243). */
export function MenuRow({
  conversationId,
  title,
  detail,
  amount,
  note,
  actions,
  busy,
  error,
}: {
  conversationId: string;
  title: string;
  detail?: string | null;
  amount?: string;
  note?: React.ReactNode;
  /** Opening the conversation comes after these. */
  actions: LineAction[];
  busy: boolean;
  error?: string | null;
}) {
  const t = useT();
  const router = useRouter();
  return (
    <div className="text-[13px]">
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={busy}
          className="flex w-full items-center px-4 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-60 data-[state=open]:bg-app-hover"
        >
          {/* Two lines of their own, so a long note never cuts the name or number above it. */}
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 font-medium">
              <span className="flex min-w-0 flex-1 items-center gap-1">
                <span className="truncate">{title}</span>
                <ChevronDown className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
              </span>
              {amount && <span className="shrink-0 tabular-nums">{amount}</span>}
            </span>
            <span className="flex items-baseline gap-2 text-app-muted">
              <span className="min-w-0 flex-1 truncate">{detail}</span>
              {note && <span className="shrink-0 text-[12px]">{note}</span>}
            </span>
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {actions.map((action) => (
            <DropdownMenuItem key={action.id} onSelect={() => action.onSelect()}>{action.label}</DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => router.push(`/inbox/${conversationId}`)}>
            {t("payments.openConversation")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && <p role="alert" className="px-4 pb-2.5 text-destructive">{error}</p>}
    </div>
  );
}

/**
 * What has happened since it went out, with the same sign wherever a row says
 * it: a reminder they sent is a text on its way, and a bell is only ever theirs
 * to deal with. The sign stands alone where the words are needed for something else.
 */
export function MenuRowSign({ says, children }: { says: "reminded" | "opened"; children?: React.ReactNode }) {
  const t = useT();
  const Icon = says === "reminded" ? Send : Eye;
  return (
    <span className="inline-flex items-center gap-1">
      <Icon className="size-3" strokeWidth={1.75} aria-hidden />
      <span className={cn(children && "sr-only")}>{t(`quotes.${says}`)}</span>
      {children}
    </span>
  );
}
