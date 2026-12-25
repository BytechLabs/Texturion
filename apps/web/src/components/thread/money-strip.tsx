"use client";

import { ChevronDown, ChevronUp, MoreHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";

import { usePaymentLines } from "@/components/thread/payment-lines";
import { useQuoteLines } from "@/components/thread/quote-lines";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

export interface LineAction {
  id: string;
  label: string;
  /** What it says under a button that already says the rest, such as "Cash". */
  short?: string;
  onSelect: () => void;
  destructive?: boolean;
}

/** One payment or one quote, in one line with its latest state. */
export interface MoneyLine {
  id: string;
  /** What needs somebody first: the lowest is the line that shows. */
  rank: number;
  icon: LucideIcon;
  tone?: "good" | "alert";
  title: string;
  detail: string;
  /** The one thing to do next, or the ways to do it. */
  main?: { label: string; busy?: boolean; actions: LineAction[] };
  /** Everything else, in the menu. */
  more: LineAction[];
}

/**
 * The money in this conversation (D239): one line above the message box, for
 * the payment or quote that needs somebody first, with its next step. The
 * others open from it. What already happened is in the conversation itself.
 */
export function MoneyStrip({
  conversationId,
  canQuote,
  quoteOpen,
  onCloseQuote,
  paymentOpen,
  onAskForPayment,
}: {
  conversationId: string;
  canQuote: boolean;
  /** Whether somebody is writing a new quote. */
  quoteOpen: boolean;
  onCloseQuote: () => void;
  /** The payment form has the same place, so the lines wait for it. */
  paymentOpen: boolean;
  onAskForPayment: (prefill: { amountCents: number; description: string }) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const payments = usePaymentLines(conversationId);
  const quotes = useQuoteLines({ conversationId, canSend: canQuote, draftOpen: quoteOpen, onCloseDraft: onCloseQuote, onAskForPayment });
  const lines = [...payments, ...quotes.lines].toSorted((a, b) => a.rank - b.rank);
  const hidden = lines.length - 1;
  const Chevron = open ? ChevronUp : ChevronDown;

  if (lines.length === 0) return quotes.panel;
  return (
    <>
      {!quotes.formOpen && !paymentOpen && (
        <div data-money-open={open || undefined} className="mx-auto w-full max-w-[42rem] px-1 pb-1.5">
          <ul>
            {(open ? lines : lines.slice(0, 1)).map((line, index) => (
              <Line key={line.id} line={line} first={index === 0} />
            ))}
          </ul>
          {hidden > 0 && (
            <Button type="button" variant="ghost" size="sm" className="-ml-3" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? t("payments.showLess") : t("payments.showMore", { count: String(hidden) })}
              <Chevron strokeWidth={1.75} aria-hidden />
            </Button>
          )}
        </div>
      )}
      {quotes.panel}
    </>
  );
}

function Line({ line, first }: { line: MoneyLine; first: boolean }) {
  const t = useT();
  const Icon = line.icon;
  // One button in view: the other lines keep their next step in the menu.
  const more = first ? line.more : [...(line.main?.actions ?? []), ...line.more];
  return (
    <li className="flex flex-wrap items-center gap-x-2.5 gap-y-1 py-1.5 text-[13px]">
      <Icon
        className={cn(
          "size-4 shrink-0 text-app-muted",
          line.tone === "good" && "text-success",
          line.tone === "alert" && "text-app-amber",
        )}
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="min-w-0 flex-1 basis-32">
        <span className="block truncate font-medium tabular-nums">{line.title}</span>
        <span className="block truncate text-app-muted">{line.detail}</span>
      </span>
      <span className="ml-auto flex items-center gap-2.5 empty:hidden">
        {first && line.main && <NextStep {...line.main} />}
        {more.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("payments.moreFor", { what: line.title })}>
                <MoreHorizontal strokeWidth={1.75} aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {more.map((action) => (
                <DropdownMenuItem
                  key={action.id}
                  variant={action.destructive ? "destructive" : "default"}
                  onSelect={() => action.onSelect()}
                >
                  {action.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </span>
    </li>
  );
}

function NextStep({ label, busy = false, actions }: NonNullable<MoneyLine["main"]>) {
  if (actions.length === 1) {
    return (
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => actions[0].onSelect()}>
        {label}
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={busy}>
          {label}
          <ChevronDown strokeWidth={1.75} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actions.map((action) => (
          <DropdownMenuItem key={action.id} onSelect={() => action.onSelect()}>
            {action.short ?? action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
