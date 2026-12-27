import { Ban, CalendarCheck, CircleAlert, CircleCheck, CircleX, Clock, Eye, FileText, Send, TimerOff, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCallback, useState } from "react";
import type { ReactNode } from "react";

import {
  billingCurrencyOf,
  formatMoney,
  isQuoteDecided,
  QUOTE_EXPIRY_DAYS,
  QUOTE_STATUS_KEYS,
} from "@loonext/shared";
import type { QuoteStatus } from "@loonext/shared";

import { BookTaskDialog } from "@/components/tasks/book-task-dialog";
import { ONE_PRICE, pricesOf, QuotePrices, quotePrice, readPrices } from "@/components/thread/quote-prices";
import type { TypedPrice } from "@/components/thread/quote-prices";
import { RemindChoice } from "@/components/thread/remind-choice";
import type { LineAction, MoneyLine } from "@/components/thread/use-money";
import { Button } from "@/components/ui/button";
import { ChoiceCards } from "@/components/ui/choice-cards";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { Textarea } from "@/components/ui/textarea";
import { useLocale, useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useRetryMessage } from "@/lib/api/messages";
import { usePayoutAccount } from "@/lib/api/payments";
import {
  nextReminder,
  useChangeQuoteDraft,
  useCreateQuote,
  useLastQuoteReminded,
  useQuoteDecision,
  useQuoteReminders,
  useQuotes,
  useRemindAboutQuote,
  useSendQuote,
} from "@/lib/api/quotes";
import type { Quote, QuoteDecisionAction } from "@/lib/api/quotes";
import { formatWeekday } from "@/lib/format/time";

const DECISION_COPY = {
  withdraw: { title: "quotes.withdrawTitle", description: "quotes.withdrawDetail", label: "quotes.withdraw" },
  decline: { title: "quotes.markDeclined", description: "quotes.declineCrewDetail", label: "quotes.markDeclined" },
  "undo-acceptance": {
    title: "quotes.undoAcceptance",
    description: "quotes.undoAcceptanceDetail",
    label: "quotes.undoAcceptance",
  },
} as const;

/** Rows worth keeping above the composer: live, or decided in the last week. */
const RECENT_DECISION_MS = 7 * 24 * 60 * 60 * 1000;

function isWorthShowing(quote: Quote, now: number): boolean {
  if (quote.allowed_actions?.includes("undo_acceptance") && Date.parse(quote.expires_at) > now) return true;
  // A yes stays until the work it promised has a day.
  if (quote.task && !quote.task.booked) return true;
  const status = quote.effective_status;
  if (status !== "withdrawn" && !isQuoteDecided(status)) return true;
  const decided = quote.decided_at ? Date.parse(quote.decided_at) : Number.NaN;
  if (Number.isNaN(decided)) return false;
  return now - decided < RECENT_DECISION_MS;
}

const ICONS: Record<QuoteStatus, LucideIcon> = {
  draft: FileText,
  sent: Clock,
  viewed: Eye,
  accepted: CircleCheck,
  declined: CircleX,
  withdrawn: Ban,
  expired: TimerOff,
};

/** How it ended is said in the title. While they still have to answer, the line under it says where it stands. */
const TITLES = {
  draft: "thread.leadNotSent",
  sent: "quotes.lineFor",
  viewed: "quotes.lineFor",
  accepted: "thread.leadSaidYes",
  declined: "thread.leadSaidNo",
  withdrawn: "thread.leadWithdrawn",
  expired: "thread.leadExpired",
} as const satisfies Record<QuoteStatus, string>;

const DECISION_IDS = { decline: "decline", withdraw: "withdraw", undo_acceptance: "undo-acceptance" } as const;

/**
 * What this customer has been quoted (D223), as lines for the money strip, and
 * the form and questions those lines open.
 *
 * The state read is `effective_status`: nothing writes "expired", so the stored
 * one would show a live offer on a price that has lapsed.
 */
export function useQuoteLines({
  conversationId,
  canSend,
  draftOpen,
  onCloseDraft,
  onAskForPayment,
}: {
  conversationId: string;
  canSend: boolean;
  draftOpen: boolean;
  onCloseDraft: () => void;
  onAskForPayment: (prefill: { amountCents: number; description: string }) => void;
}): { lines: MoneyLine[]; panel: ReactNode; dialog: ReactNode; writing: boolean } {
  const t = useT();
  const [bookingTask, setBookingTask] = useState<string | null>(null);
  const { locale } = useLocale();
  const quotes = useQuotes(conversationId);
  const create = useCreateQuote(conversationId);
  const company = useCompany();
  const send = useSendQuote();
  const remind = useRemindAboutQuote();
  const reminders = useQuoteReminders();
  const retry = useRetryMessage(conversationId);
  const decision = useQuoteDecision(conversationId);
  const changeDraft = useChangeQuoteDraft(conversationId);

  const [prices, setPrices] = useState<readonly TypedPrice[]>(ONE_PRICE);
  const [description, setDescription] = useState("");
  /** Null until somebody presses it. */
  const [remindChoice, setRemindChoice] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Every answer but a yes is asked about first. */
  const [quoteDecision, setQuoteDecision] = useState<{ id: string; action: Exclude<QuoteDecisionAction, "accept"> } | null>(null);
  /** A yes to one of several prices: which one. */
  const [choosing, setChoosing] = useState<{ quote: Quote; option: number | null } | null>(null);
  const [reason, setReason] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  /** The sent quote the form is writing another version of. */
  const [revising, setRevising] = useState<{ id: string; open: boolean } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const focusAmount = useCallback((input: HTMLInputElement | null) => {
    input?.focus({ preventScroll: true });
    input?.closest("[data-quote-form]")?.scrollIntoView({ block: "start" });
  }, []);
  const showForm = canSend && (draftOpen || editId !== null || revising !== null);
  const lastReminded = useLastQuoteReminded(showForm);
  const decisionCopy = quoteDecision && DECISION_COPY[quoteDecision.action];

  const now = Date.now();
  const rows = (quotes.data?.data ?? []).filter((quote) =>
    isWorthShowing(quote, now),
  );

  const account = usePayoutAccount(canSend && rows.some((quote) => quote.effective_status === "accepted"));
  const canCharge = account.data?.charges_enabled === true;
  const textError = send.error ?? remind.error ?? reminders.error ?? (quoteDecision || choosing ? null : decision.error);
  const saving = create.isPending || changeDraft.isPending || send.isPending;
  const formQuote = quotes.data?.data.find((quote) => quote.id === (editId ?? revising?.id));
  const autoRemind = remindChoice ?? formQuote?.auto_remind ?? lastReminded;
  const { amountCents, options, missing } = readPrices(prices, locale);
  const typedAmount = amountCents === null
    ? null
    : quotePrice({ amount_cents: amountCents, options, currency: formQuote?.currency ?? company.data?.billing_currency ?? "" }, t);

  const filledIn = amountCents !== null && !missing && description.trim().length > 0;

  function openForm(quote: Quote) {
    setPrices(pricesOf(quote));
    setDescription(quote.description);
    setRemindChoice(null);
    setError(null);
  }

  function textCustomer(mutation: typeof send, quoteId: string) {
    send.reset();
    remind.reset();
    mutation.mutate(quoteId);
  }

  function stopReminders(id: string) {
    reminders.mutate({ id, on: false }, {
      onSuccess: () => undoableToast({
        message: t("quotes.remindersStopped"),
        undoLabel: t("thread.undo"),
        onUndo: () => reminders.mutate({ id, on: true }),
      }),
    });
  }

  /** Heard on the phone. The line then offers to book the work, so a slip is only undone. */
  function recordYes(id: string, option?: number) {
    decision.mutate({ id, action: "accept", option }, {
      onSuccess: () => {
        setChoosing(null);
        undoableToast({
          message: t("quotes.markAccepted"),
          undoLabel: t("thread.undo"),
          onUndo: () => decision.mutate({ id, action: "undo-acceptance" }),
        });
      },
    });
  }

  function closeForm() {
    setEditId(null);
    setRevising(null);
    setPrices(ONE_PRICE);
    setDescription("");
    setRemindChoice(null);
    setError(null);
    onCloseDraft();
  }

  /** The draft is saved first either way, so a text that fails loses nothing typed. */
  function submit(sendNow: boolean) {
    setError(null);
    if (amountCents === null || missing) {
      setError(t(missing ?? "quotes.needAmount"));
      return;
    }
    if (description.trim().length === 0) {
      setError(t("quotes.needDescription"));
      return;
    }
    const expiresAt = new Date(now + QUOTE_EXPIRY_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const finish = (quoteId: string) => {
      closeForm();
      if (sendNow) textCustomer(send, quoteId);
    };
    if (editId) {
      changeDraft.mutate({
        id: editId,
        draft: { amount_cents: amountCents, options, description: description.trim(), expires_at: expiresAt, auto_remind: autoRemind },
      }, {
        onSuccess: () => finish(editId),
        onError: () => setError(t("quotes.editDraftFailed")),
      });
      return;
    }
    create.mutate(
      {
        amountCents,
        options,
        description: description.trim(),
        expiresAt,
        autoRemind,
        replaces: revising?.id,
      },
      {
        onSuccess: (quote) => finish(quote.id),
        // A thread with no contact is the one server-side refusal a person
        // can act on, so it gets its own line rather than the generic one.
        onError: (cause: unknown) =>
          setError(
            String(cause).includes("no contact")
              ? t("quotes.needContact")
              : t("quotes.createFailed"),
          ),
      },
    );
  }

  function toLine(quote: Quote): MoneyLine {
    const price = quotePrice(quote, t);
    const status = quote.effective_status;
    const allows = (action: string) => canSend && (quote.allowed_actions?.includes(action) ?? false);
    const open = status === "sent" || status === "viewed";
    const toBook = canSend && quote.task && !quote.task.booked ? quote.task.id : null;
    const booked = status === "accepted" && quote.task?.booked === true;
    const failed = quote.failed_text;
    const reminder = nextReminder(quote, now);
    const waiting = open && !failed && quote.reminded_at && !allows("remind") && !reminder;

    // The first of these is the next step, the rest are in the menu.
    const steps: LineAction[] = [];
    const step = (id: string, label: string, onSelect: () => void, destructive = false) =>
      steps.push({ id, label, onSelect, destructive });
    if (toBook) step("book", t("quotes.bookWork"), () => setBookingTask(toBook));
    if (failed?.send_again && canSend) step("again", t("thread.sendAgain"), () => retry.mutate(failed.message_id));
    // A text that never arrived is sent again, or can't be. Nothing else about it can go out.
    if (allows("send") && !failed) step("send", quote.options ? t("quotes.sendQuote") : t("quotes.sendFor", { amount: price }), () => textCustomer(send, quote.id));
    if (allows("remind") && !failed && !reminder) step("remind", t("quotes.remind"), () => textCustomer(remind, quote.id));
    if (status === "accepted" && canSend && account.data) {
      step(
        "ask",
        t(canCharge ? "quotes.askForPayment" : "payments.recordAction"),
        () => onAskForPayment({ amountCents: quote.amount_cents, description: quote.description }),
      );
    }
    const next = steps.length;
    // It reminds them by itself, so doing it now is no longer the next step.
    if (reminder && allows("remind")) step("remind", t("quotes.remind"), () => textCustomer(remind, quote.id));
    if (allows("revise")) {
      step("revise", t(open ? "quotes.change" : "quotes.quoteAgain"), () => {
        setEditId(null);
        setRevising({ id: quote.id, open });
        openForm(quote);
      });
    }
    if (allows("edit")) {
      step("edit", t("quotes.change"), () => {
        setRevising(null);
        setEditId(quote.id);
        openForm(quote);
      });
    }
    if (allows("accept")) step("accept", t("quotes.markAccepted"), () => {
      if (!quote.options) return recordYes(quote.id);
      decision.reset();
      setChoosing({ quote, option: null });
    });
    for (const action of ["decline", "withdraw", "undo_acceptance"] as const) {
      // Away from "Send a reminder", which a slip would text the customer with.
      if (action === "withdraw" && reminder && canSend) {
        step("stop-reminders", t("quotes.stopReminders"), () => stopReminders(quote.id));
      }
      // Taking back a yes was never tied to being able to text (D223).
      if (action === "undo_acceptance" ? quote.allowed_actions?.includes(action) : allows(action)) {
        const decide = DECISION_IDS[action];
        step(decide, t(DECISION_COPY[decide].label), () => {
          decision.reset();
          setReason("");
          setQuoteDecision({ id: quote.id, action: decide });
        });
      }
    }
    if (allows("delete")) {
      step("delete", t("quotes.deleteDraft"), () => {
        changeDraft.reset();
        setDeleteId(quote.id);
      }, true);
    }
    // Nobody presses "Change" next: only quoting again is a step of its own.
    const hasNext = next > 0 || steps[0]?.id === "revise" && !open;
    const [first, ...rest] = steps;
    const since = [
      waiting && t("quotes.reminded"),
      booked && t("quotes.booked"),
      open && !failed && !waiting && t(QUOTE_STATUS_KEYS[status]),
      reminder && t("quotes.reminderOn", { day: formatWeekday(reminder, t.locale) }),
    ];
    const busy = (failed && retry.isPending && retry.variables === failed.message_id) || (send.isPending && send.variables === quote.id) || (remind.isPending && remind.variables === quote.id);
    return {
      id: quote.id,
      rank: failed ? 0 : rankOf(status, toBook !== null),
      icon: failed ? CircleAlert : iconOf(status, booked, Boolean(waiting)),
      tone: failed ? "failed" : (status === "accepted" ? "good" : undefined),
      title: status === "declined" && !failed && quote.options
        ? t("quotes.leadSaidNoToPrices")
        : t(failed ? "thread.leadQuoteFailed" : TITLES[status], { amount: price }),
      state: since.filter(Boolean).join(", "),
      detail: quote.description,
      toBook: toBook ?? undefined,
      main: hasNext ? { label: busy ? t("quotes.sending") : first.label, busy, actions: [first] } : undefined,
      more: hasNext ? rest : steps,
    };
  }

  const panel = (
    <div className="empty:hidden">
      {textError && (
        <p role="alert" className="pb-1.5 text-[13px] text-destructive">
          {textError instanceof ApiError ? textError.message : t("common.somethingWentWrong")}
        </p>
      )}

      {quoteDecision && decisionCopy && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open && !decision.isPending) setQuoteDecision(null);
          }}
          title={t(decisionCopy.title)}
          description={t(decisionCopy.description)}
          confirmLabel={t(decisionCopy.label)}
          pending={decision.isPending}
          confirmDisabled={quoteDecision.action === "decline" && !reason.trim()}
          onConfirm={() => decision.mutate({
            ...quoteDecision,
            reason: quoteDecision.action === "decline" ? reason.trim() : undefined,
          }, { onSuccess: () => setQuoteDecision(null) })}
        >
          {quoteDecision.action === "decline" && (
            <label className="flex flex-col gap-1.5 text-sm">
              {t("quotes.declineReason")}
              <textarea
                className="min-h-20 rounded-app-ctrl border border-input bg-background px-3 py-2"
                value={reason}
                maxLength={500}
                disabled={decision.isPending}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          )}
          {decision.isError && (
            <p role="alert" className="text-sm text-destructive">
              {t(quoteDecision.action === "withdraw" ? "quotes.withdrawFailed" : "quotes.decisionFailed")}
            </p>
          )}
        </ConfirmDialog>
      )}

      {choosing?.quote.options && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open && !decision.isPending) setChoosing(null);
          }}
          title={t("quotes.whichPrice")}
          confirmLabel={t("quotes.markAccepted")}
          tone="default"
          pending={decision.isPending}
          confirmDisabled={choosing.option === null}
          onConfirm={() => choosing.option !== null && recordYes(choosing.quote.id, choosing.option)}
        >
          <ChoiceCards
            ariaLabel={t("quotes.whichPrice")}
            value={choosing.option === null ? null : String(choosing.option)}
            onChange={(option) => setChoosing({ ...choosing, option: Number(option) })}
            disabled={decision.isPending}
            options={choosing.quote.options.map((option, index) => {
              const currency = billingCurrencyOf(choosing.quote.currency);
              return {
                value: String(index),
                label: option.name,
                description: formatMoney(option.amount_cents, currency, currency, t.locale),
              };
            })}
          />
          {decision.isError && <p role="alert" className="text-sm text-destructive">{t("quotes.decisionFailed")}</p>}
        </ConfirmDialog>
      )}

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(open) => {
          if (!open && !changeDraft.isPending) setDeleteId(null);
        }}
        title={t("quotes.deleteDraft")}
        description={t("quotes.deleteDraftDetail")}
        confirmLabel={t("quotes.deleteDraft")}
        pending={changeDraft.isPending}
        onConfirm={() => {
          if (!deleteId) return;
          changeDraft.mutate({ id: deleteId }, {
            onSuccess: () => {
              if (editId === deleteId) closeForm();
              setDeleteId(null);
            },
          });
        }}
      >
        {changeDraft.isError && <p role="alert" className="text-sm text-destructive">{t("quotes.deleteDraftFailed")}</p>}
      </ConfirmDialog>

      {showForm && (
        <div data-quote-form className="space-y-2 pt-2">
          <QuotePrices
            key={editId ?? revising?.id ?? "new"}
            id="quote-line-amount"
            labelClassName="text-[12px] text-app-muted"
            amountRef={focusAmount}
            prices={prices}
            onChange={setPrices}
            close={
              <Button type="button" size="icon-sm" variant="ghost" aria-label={t("common.cancel")} disabled={saving} onClick={() => {
                // A new quote keeps what was typed, in case the press was a slip.
                if (editId || revising) {
                  closeForm();
                } else {
                  onCloseDraft();
                  setError(null);
                }
              }}>
                <X strokeWidth={1.75} aria-hidden />
              </Button>
            }
          />
          <div>
            <Label htmlFor="quote-line-work" className="text-[12px] text-app-muted">{t("quotes.descriptionLabel")}</Label>
            <Textarea
              id="quote-line-work"
              rows={1}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="min-h-9 resize-none py-1.5"
            />
          </div>

          {/* The default, said out loud rather than hidden in a field nobody
              filled in. A price with no expiry binds the business forever. */}
          <p className="text-[12px] text-muted-foreground">
            {t("quotes.expiresInDays", { days: String(QUOTE_EXPIRY_DAYS) })}
            {revising?.open && ` ${t("quotes.replaces")}`}
          </p>

          <RemindChoice id="quote-line-remind" checked={autoRemind} onCheckedChange={setRemindChoice} />

          {error && (
            <p role="alert" className="text-[13px] text-destructive">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => submit(true)} disabled={saving || !filledIn}>
              {typedAmount ? t("quotes.sendFor", { amount: typedAmount }) : t("quotes.sendQuote")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => submit(false)} disabled={saving || !filledIn}>
              {create.isPending || changeDraft.isPending ? t("quotes.saving") : t("quotes.saveDraft")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );

  return {
    // The form stands in for the quote it changes, so there is one amount and one way to send it.
    lines: rows.filter((quote) => !showForm || quote.id !== (editId ?? revising?.id)).map(toLine),
    panel,
    writing: showForm,
    dialog: bookingTask && <BookTaskDialog taskId={bookingTask} onClose={() => setBookingTask(null)} />,
  };
}

function iconOf(status: QuoteStatus, booked: boolean, reminded: boolean): LucideIcon {
  if (reminded) return Send;
  return booked ? CalendarCheck : ICONS[status];
}

/** Work with no day first, then a draft nobody sent, then what the customer still has to answer. */
function rankOf(status: QuoteStatus, toBook: boolean): number {
  if (toBook) return 1;
  if (status === "draft") return 3;
  if (status === "sent" || status === "viewed") return 4;
  return 5;
}
