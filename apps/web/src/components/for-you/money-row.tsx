"use client";

import { Bell, ChevronDown, Eye } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import type { LineAction } from "@/components/thread/use-money";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

/** A morning's worth, until somebody asks for the rest. */
export const MONEY_ROWS_SHOWN = 3;

const ROW = "flex w-full items-center px-4 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-app-hover";

/** Who, what for and how much. Pressing it says what can be done about it (D243). */
export function MoneyRow({
  conversationId,
  name,
  detail,
  amount,
  note,
  actions,
  busy,
  error,
}: {
  conversationId: string;
  name: string | null;
  detail: string;
  amount: string;
  note: React.ReactNode;
  actions: LineAction[];
  busy: boolean;
  error?: string | null;
}) {
  const t = useT();
  const router = useRouter();
  const hasMenu = actions.length > 0 || busy;
  const content = (
    // Two lines of their own, so a long note never cuts the name or number above it.
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-2 font-medium">
        <span className="flex min-w-0 flex-1 items-center gap-1">
          <span className="truncate">{name ?? detail}</span>
          {hasMenu && <ChevronDown className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />}
        </span>
        <span className="shrink-0 tabular-nums">{amount}</span>
      </span>
      <span className="flex items-baseline gap-2 text-app-muted">
        <span className="min-w-0 flex-1 truncate">{name && detail}</span>
        <span className="shrink-0 text-[12px] text-app-muted-2">{note}</span>
      </span>
    </span>
  );
  return (
    <div className="border-b border-app-line-soft text-[13px] last:border-b-0">
      {hasMenu ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={busy}
            className={cn(ROW, "disabled:opacity-60 data-[state=open]:bg-app-hover")}
          >
            {content}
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
        // Nothing else to choose, so it goes straight there.
        <Link href={`/inbox/${conversationId}`} className={ROW}>{content}</Link>
      )}
      {error && <p role="alert" className="px-4 pb-2.5 text-destructive">{error}</p>}
    </div>
  );
}

/** What has happened since it went out, with the same sign wherever a row says it. */
export function MoneyRowSign({ says }: { says: "reminded" | "opened" }) {
  const t = useT();
  const Icon = says === "reminded" ? Bell : Eye;
  return (
    <span className="inline-flex items-center gap-1 text-app-muted">
      <Icon className="size-3" strokeWidth={1.75} aria-hidden />
      {t(`quotes.${says}`)}
    </span>
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long it has waited, once that is a day. The time of day decides nothing. */
export function WaitingSince({ at }: { at: string | null }) {
  if (!at || Date.now() - Date.parse(at) < DAY_MS) return null;
  return <Timestamp at={at} style="short" />;
}
