"use client";

import { Banknote, ChevronDown, CircleAlert, Eye, Hourglass, Send } from "lucide-react";
import Link from "next/link";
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

/** What never arrived stands above what only needs time. The rest keeps its order. */
export function undeliveredFirst<T extends { failed_text?: unknown }>(rows: readonly T[]): readonly T[] {
  return rows.toSorted((a, b) => Number(Boolean(b.failed_text)) - Number(Boolean(a.failed_text)));
}

const ROW_CLASS =
  "flex w-full items-center px-4 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/**
 * Who, what for and how much. Pressing it says what can be done about it (D243), or
 * opens the conversation when that is all there is to do.
 */
export function MenuRow({
  conversationId,
  title,
  detail,
  wraps = false,
  amount,
  note,
  actions,
  busy,
  error,
}: {
  conversationId: string;
  title: string;
  detail?: string | null;
  /** The detail is somebody's own words, and is read whole. */
  wraps?: boolean;
  amount?: string;
  note?: React.ReactNode;
  /** Opening the conversation comes after these. */
  actions: LineAction[];
  busy: boolean;
  error?: string | null;
}) {
  const t = useT();
  const router = useRouter();
  const hasMenu = actions.length > 0;
  // Two lines of their own, so a long note never cuts the name or number above it.
  const words = (
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-2 font-medium">
        <span className="flex min-w-0 flex-1 items-center gap-1">
          <span className="truncate">{title}</span>
          {hasMenu && <ChevronDown className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />}
        </span>
        {amount && <span className="shrink-0 tabular-nums">{amount}</span>}
      </span>
      <span className="flex items-baseline gap-2 text-app-muted">
        <span className={cn("min-w-0 flex-1", wraps ? "line-clamp-3 break-words" : "truncate")}>{detail}</span>
        {note && <span className="shrink-0 text-[12px]">{note}</span>}
      </span>
    </span>
  );
  return (
    <div className="text-[13px]">
      {hasMenu ? (
        <DropdownMenu>
          <DropdownMenuTrigger disabled={busy} className={cn(ROW_CLASS, "disabled:opacity-60 data-[state=open]:bg-app-tint")}>
            {words}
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
      ) : (
        <Link href={`/inbox/${conversationId}`} className={ROW_CLASS}>{words}</Link>
      )}
      {error && <p role="alert" className="px-4 pb-2.5 text-destructive">{error}</p>}
    </div>
  );
}

const MENU_ROW_SIGNS = { unbilled: Banknote, waiting: Hourglass, reminded: Send, opened: Eye, failed: CircleAlert, reminderLost: CircleAlert } as const;

/**
 * What has happened since it went out, with the same sign wherever a row says
 * it: a reminder they sent is a text on its way, and a bell is only ever theirs
 * to deal with. Something late says so and stays amber, and what never arrived is red.
 * Money nobody asked for yet has the sign its line has in the conversation.
 */
export function MenuRowSign({ says, isLate = false }: { says: keyof typeof MENU_ROW_SIGNS; isLate?: boolean }) {
  const t = useT();
  const Icon = MENU_ROW_SIGNS[says];
  const failed = says === "failed" || says === "reminderLost";
  const words = says === "failed" ? "inbox.rowNotDelivered" : `quotes.${says}` as const;
  return (
    <span className={cn("inline-flex items-center gap-1", says === "unbilled" && "font-medium text-app-ink", isLate && "font-medium text-warning", failed && "font-medium text-app-clay")}>
      <Icon className="size-3" strokeWidth={1.75} aria-hidden />
      <span className="self-baseline">{t(isLate ? "payments.lateReminded" : words)}</span>
    </span>
  );
}
