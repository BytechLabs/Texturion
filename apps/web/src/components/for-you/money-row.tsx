"use client";

import { Bell, Eye, MoreHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";

import type { LineAction } from "@/components/thread/money-strip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";

/** A morning's worth, until somebody asks for the rest. */
export const MONEY_ROWS_SHOWN = 3;

/** Who, what for and how much. Pressing it says what can be done about it (D239). */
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
  return (
    <div className="text-[13px]">
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={busy}
          className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-app-hover disabled:opacity-60 data-[state=open]:bg-app-hover"
        >
          <span className="min-w-0 flex-1">
            {/* Two lines of their own, so a long note never cuts the name or number above it. */}
            <span className="flex items-baseline gap-2 font-medium">
              <span className="min-w-0 flex-1 truncate">{name ?? detail}</span>
              <span className="shrink-0 tabular-nums">{amount}</span>
            </span>
            <span className="flex items-baseline gap-2 text-app-muted">
              <span className="min-w-0 flex-1 truncate">{name && detail}</span>
              <span className="shrink-0 text-[12px] text-app-muted-2">{note}</span>
            </span>
          </span>
          <MoreHorizontal className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => router.push(`/inbox/${conversationId}`)}>
            {t("payments.openConversation")}
          </DropdownMenuItem>
          {actions.map((action) => (
            <DropdownMenuItem key={action.id} onSelect={() => action.onSelect()}>{action.label}</DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {error && <p role="alert" className="px-3 pb-2.5 text-destructive">{error}</p>}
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
