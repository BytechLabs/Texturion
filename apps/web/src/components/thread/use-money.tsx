"use client";

import { Banknote, ChevronDown, ChevronUp, ReceiptText } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { roleHasCapability } from "@loonext/shared";

import { ExportHistoryDialog } from "@/components/contacts/export-history";
import { AskForPayment } from "@/components/thread/ask-for-payment";
import type { PaymentPrefill } from "@/components/thread/ask-for-payment";
import { LEAD_TONES } from "@/components/thread/lead-tone";
import type { Pressing } from "@/components/thread/lead-tone";
import { NextStep } from "@/components/thread/next-step";
import { usePaymentLines } from "@/components/thread/payment-lines";
import { useQuoteLines } from "@/components/thread/quote-lines";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useActionsAfterClose } from "@/components/ui/record-menu";
import { useT } from "@/i18n/provider";
import { usePaymentRequests, usePayoutAccount } from "@/lib/api/payments";
import { useQuotes } from "@/lib/api/quotes";
import { useTask } from "@/lib/api/tasks";
import { useActiveCompany } from "@/lib/company/provider";
import { cn } from "@/lib/utils";

export interface LineAction {
  id: string;
  label: string;
  /** What it says under a button that already says the rest, such as "Cash". */
  short?: string;
  onSelect: () => void;
  destructive?: boolean;
  /** It puts the cursor somewhere, so it waits until the menu is gone. */
  afterClose?: boolean;
}

/** The one thing to do next about something, or the ways to do it. */
export interface NextAction {
  label: string;
  busy?: boolean;
  /** Over the ways to do it, when choosing one of them does it at once. */
  heading?: string;
  actions: LineAction[];
  /** Something else to do instead, under a line of its own. */
  instead?: LineAction;
}

/** One payment or one quote, in one line with its latest state. */
export interface MoneyLine {
  id: string;
  /** What needs somebody first: the lowest is the line that comes first. */
  rank: number;
  icon: LucideIcon;
  tone?: "good" | "alert" | "late" | "failed";
  /** The task they said yes to, while nobody has booked it. */
  toBook?: string;
  title: string;
  /** Where it stands, on a line of its own so it never reads as part of the work. */
  state?: string;
  /** The work. */
  detail: string;
  /** What a customer who can still pick is choosing between, above the menu. */
  prices?: { name: string; amount: string }[];
  main?: NextAction;
  /** Everything else, in the menu. */
  more: LineAction[];
}

/** Something about money that somebody can start: a quote, or a payment. */
export interface MoneyAction {
  id: "quote" | "payment";
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  /** It opens a form with the cursor in it, so it waits until the menu is gone. */
  afterClose: true;
}

export interface Money {
  lines: MoneyLine[];
  actions: MoneyAction[];
  /** What a line or an action opened: a form, or a question. */
  panel: ReactNode;
  /** Leaves the form that is open, if one is. */
  handleClose: (() => void) | null;
  /** What a line opened over the conversation. */
  dialog: ReactNode;
  /** Opens the booking of a task, in that dialog. */
  bookTask: (taskId: string) => void;
  failed: boolean;
  retry: () => void;
}

/**
 * The money in this conversation (D243, D245): each payment and each quote in
 * one line, most pressing first, and the forms that make a new one. Held by the
 * conversation, because the box under the texts starts a quote, the line under
 * the customer's name leads with one, and the panel behind it lists them all.
 */
export function useMoney({
  conversationId,
  contactLocale,
  onOpenForm,
  onWrite,
  askFor = null,
  askForTask = null,
  onAskedFor,
}: {
  conversationId: string;
  contactLocale: string | null;
  /** A form is about to open, in the panel. */
  onOpenForm: () => void;
  /** Puts words in the message box. Left out where the customer can't be texted. */
  onWrite?: (text: string) => void;
  /** The quote whose money a link asks for (D338), and what forgets that link. */
  askFor?: string | null;
  /** Or the finished task nobody quoted (D345). */
  askForTask?: string | null;
  onAskedFor?: () => void;
}): Money {
  const t = useT();
  const { role } = useActiveCompany();
  const canSend = roleHasCapability(role, "conversations.send");
  const payouts = usePayoutAccount(canSend);
  const requests = usePaymentRequests(conversationId);
  const quoteList = useQuotes(conversationId);
  const [form, setForm] = useState<MoneyAction["id"] | null>(null);
  /** What the payment form that is open asks for, when that is a quote's price. */
  const [agreed, setAgreed] = useState<PaymentPrefill | null>(null);
  const start = (next: MoneyAction["id"], about: PaymentPrefill | null = null) => {
    setForm(next);
    setAgreed(about);
    onOpenForm();
  };
  const finished = useTask(askForTask ?? "", { enabled: askForTask !== null });
  const link = askFor ?? askForTask;
  const asked = askFor ? quoteToAsk(quoteList, askFor) : taskToAsk(finished, conversationId);
  const answered = useRef<string | null>(null);
  useEffect(() => {
    if (!link) answered.current = null;
    if (!link || answered.current === link || asked === undefined) return;
    answered.current = link;
    onAskedFor?.();
    if (!asked || !canSend) return;
    setAgreed(asked);
    setForm("payment");
    onOpenForm();
  }, [link, asked, canSend, onAskedFor, onOpenForm]);
  const [isExporting, setIsExporting] = useState(false);
  const payments = usePaymentLines(conversationId, onWrite, () => setIsExporting(true));
  const contactId = requests.data?.payment_requests[0]?.contact_id;
  const quotes = useQuoteLines({
    conversationId,
    canSend,
    draftOpen: form === "quote",
    onCloseDraft: () => setForm(null),
    onAskForPayment: (about) => start("payment", about),
  });
  const closePayment = () => {
    setForm(null);
    setAgreed(null);
  };
  const onClose = quotes.onClose ?? (form === "payment" ? closePayment : null);
  const lines = [...payments, ...quotes.lines].toSorted((a, b) => a.rank - b.rank);
  const actions: MoneyAction[] = canSend
    ? [{ id: "quote", label: t("quotes.newQuote"), icon: ReceiptText, afterClose: true, onSelect: () => start("quote") }]
    : [];
  // Not before the work finished last is known, or the form would open without it.
  if (payouts.data && !requests.isPending) {
    const done = requests.data?.work_done ?? null;
    actions.push({
      id: "payment",
      label: t("payments.recordAction"),
      icon: Banknote,
      afterClose: true,
      onSelect: () => start("payment", done && { taskId: done.task_id, amountCents: null, description: done.title, isGuess: true }),
    });
  }

  return {
    lines,
    actions,
    panel: (
      <>
        {quotes.panel}
        <AskForPayment
          key={agreed?.quoteId ?? agreed?.taskId}
          conversationId={conversationId}
          contactLocale={contactLocale}
          open={form === "payment"}
          onClose={closePayment}
          agreed={agreed}
        />
      </>
    ),
    handleClose: onClose,
    dialog: (
      <>
        {quotes.dialog}
        {isExporting && contactId ? <ExportHistoryDialog contactId={contactId} open onOpenChange={setIsExporting} /> : null}
      </>
    ),
    bookTask: quotes.bookTask,
    failed: requests.isLoadingError || quoteList.isLoadingError,
    retry: () => {
      void requests.refetch();
      void quoteList.refetch();
    },
  };
}

/** What a link asks for. Undefined until it is known, null when somebody asked already: the conversation says so. */
function quoteToAsk(quotes: ReturnType<typeof useQuotes>, id: string): PaymentPrefill | null | undefined {
  if (!quotes.data || quotes.isFetching) return undefined;
  const quote = quotes.data.data.find((one) => one.id === id);
  return quote?.to_bill_cents ? { quoteId: quote.id, amountCents: quote.to_bill_cents, description: quote.description } : null;
}

function taskToAsk(task: ReturnType<typeof useTask>, conversationId: string): PaymentPrefill | null | undefined {
  if (!task.data || task.isFetching) return undefined;
  return task.data.ask_in === conversationId ? { taskId: task.data.id, amountCents: null, description: task.data.title } : null;
}

/** How many lines show before "Show more". */
const LINES_SHOWN = 3;

export function MoneyLines({ lines, pressing }: { lines: MoneyLine[]; pressing: Pressing | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const hidden = lines.length - LINES_SHOWN;
  const Chevron = open ? ChevronUp : ChevronDown;
  if (lines.length === 0) return null;
  return (
    <div>
      <ul>
        {(open ? lines : lines.slice(0, LINES_SHOWN)).map((line) => (
          <Line key={line.id} line={line} lead={pressing?.id === line.id ? pressing : undefined} />
        ))}
      </ul>
      {hidden > 0 && (
        <Button type="button" variant="ghost" size="sm" className="ml-1" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t("payments.showLess") : t("payments.showMore", { count: String(hidden) })}
          <Chevron strokeWidth={1.75} aria-hidden />
        </Button>
      )}
    </div>
  );
}

function Line({ line, lead }: { line: MoneyLine; lead?: Pressing }) {
  // Work they said yes to is green until it is booked, what is late is amber and what never
  // arrived is red, also where the conversation leads with something else.
  const tone = lead?.tone ?? (line.toBook ? "good" : (line.tone === "late" || line.tone === "failed" ? line.tone : undefined));
  const { title, detail, state }: Pick<MoneyLine, "title" | "detail" | "state"> = lead && !lead.quiet ? lead : line;
  const quiet = tone ? "opacity-80" : "text-app-muted";
  const Icon = line.icon;
  // Beside a row of amounts a button gets pressed for the wrong amount, so an amount keeps
  // it in the menu unless the conversation leads with it.
  const showsStep = lead?.action !== undefined || line.toBook !== undefined;
  const more = showsStep ? line.more : [...(line.main?.actions ?? []), ...line.more];
  const menu = useActionsAfterClose(more);
  const opens = more.length > 0 || line.prices !== undefined;
  const look = cn(
    "flex min-w-0 flex-1 basis-52 items-center gap-2.5 px-4 py-2 text-left",
    opens && !tone && "transition-colors hover:bg-app-hover",
    opens && "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
  );
  const step = showsStep && line.main;
  const words = (
    <>
      <Icon
        className={cn(
          "size-4 shrink-0",
          !tone && "text-app-muted",
          !tone && line.tone === "good" && "text-success",
          !tone && line.tone === "alert" && "text-warning",
        )}
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        {/* The arrow takes no room of its own, so it never drops to a line by itself. */}
        <span className="line-clamp-2 break-words pr-4.5 font-medium tabular-nums">
          {title}
          {opens && <ChevronDown className="-mr-4.5 ml-1 inline size-3.5 align-[-2px] opacity-60" strokeWidth={1.75} aria-hidden />}
        </span>
        {state && <span className={cn("block text-[13px]", quiet)}>{state}</span>}
        <span className={cn("break-words text-[13px]", state ? "line-clamp-1" : "line-clamp-2", quiet)}>{detail}</span>
      </span>
    </>
  );
  return (
    <li className={cn("flex flex-wrap items-center text-[14px]", tone && LEAD_TONES[tone])}>
      {opens ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={look}>{words}</button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-w-80" onCloseAutoFocus={(event) => { menu.closed(event); }}>
            {line.prices?.map(({ name, amount }) => (
              <DropdownMenuLabel key={name + amount} className="flex justify-between gap-6 font-normal">
                <span className="min-w-0 break-words">{name}</span>
                <span className="font-medium tabular-nums">{amount}</span>
              </DropdownMenuLabel>
            ))}
            {line.prices && more.length > 0 && <DropdownMenuSeparator />}
            {menu.actions.map((action) => (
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
      ) : <div className={look}>{words}</div>}
      {step && (
        <span className="ml-auto py-2 pr-4">
          <NextStep {...step} tone={tone} />
        </span>
      )}
    </li>
  );
}
