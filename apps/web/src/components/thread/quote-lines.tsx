import { Ban, Banknote, CalendarCheck, CircleAlert, CircleCheck, CircleMinus, CircleX, Clock, Eye, FileText, Send, TimerOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCallback, useState } from "react";
import type { ReactNode } from "react";

import {
  billingCurrencyOf,
  isQuoteDecided,
  QUOTE_EXPIRY_DAYS,
  QUOTE_STATUS_KEYS,
} from "@loonext/shared";
import type { QuoteStatus } from "@loonext/shared";

import { BookTaskDialog } from "@/components/tasks/book-task-dialog";
import { ONE_PRICE, pricesOf, pricesOnOffer, quotePrice, QuotePrices, readPrices } from "@/components/thread/quote-prices";
import type { TypedPrice } from "@/components/thread/quote-prices";
import type { PaymentPrefill } from "@/components/thread/ask-for-payment";
import { RemindChoice } from "@/components/thread/remind-choice";
import type { LineAction, MoneyLine } from "@/components/thread/use-money";
import { toBillTitle, useBillWork } from "@/components/thread/to-bill";
import { useRecordYes } from "@/components/thread/use-record-yes";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { Textarea } from "@/components/ui/textarea";
import { useLocale, useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useRetryMessage } from "@/lib/api/messages";
import { useMoneyCurrency, usePayoutAccount } from "@/lib/api/payments";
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
import { useVisitOffers } from "@/lib/api/visit-offers";
import { failedTitle } from "@/lib/failed-text";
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
  // Finished, and its money was asked for: the request is the line of this work now.
  if (quote.task?.done && !quote.to_bill_cents && !quote.settled) return false;
  if (quote.allowed_actions?.includes("undo_acceptance") && Date.parse(quote.expires_at) > now) return true;
  // A yes stays until the work it promised has a day.
  if (quote.task && !quote.task.booked) return true;
  // Then until its money was asked for.
  if (quote.to_bill_cents) return true;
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

/** Steps that put the cursor in a form. */
const OPENS_THE_FORM = new Set(["ask", "revise", "edit"]);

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
  onAskForPayment: (prefill: PaymentPrefill) => void;
}): { lines: MoneyLine[]; panel: ReactNode; dialog: ReactNode; onClose: (() => void) | null; bookTask: (taskId: string) => void } {
  const t = useT();
  const [bookingTask, setBookingTask] = useState<string | null>(null);
  const { locale } = useLocale();
  const quotes = useQuotes(conversationId);
  /** The task itself says where these stand, so its quote doesn't ask for a day too. */
  const offered = new Set(useVisitOffers({ conversationId }).map((offer) => offer.task_id));
  const create = useCreateQuote(conversationId);
  const send = useSendQuote();
  const remind = useRemindAboutQuote();
  const reminders = useQuoteReminders();
  const retry = useRetryMessage();
  const decision = useQuoteDecision();
  const yes = useRecordYes();
  const bill = useBillWork();
  const changeDraft = useChangeQuoteDraft(conversationId);

  const [prices, setPrices] = useState<readonly TypedPrice[]>(ONE_PRICE);
  const [description, setDescription] = useState("");
  /** Null until somebody presses it. */
  const [remindChoice, setRemindChoice] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Every answer but a yes is asked about first. */
  const [quoteDecision, setQuoteDecision] = useState<{ id: string; action: Exclude<QuoteDecisionAction, "accept"> } | null>(null);
  const [reason, setReason] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  /** The sent quote the form is writing another version of. */
  const [revising, setRevising] = useState<{ id: string; open: boolean } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const focusForm = useCallback((input: HTMLTextAreaElement | null) => {
    input?.focus({ preventScroll: true });
    input?.closest("section")?.scrollIntoView({ block: "start" });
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
  const textError = send.error ?? remind.error ?? reminders.error ?? yes.error ?? (quoteDecision ? null : decision.error);
  const saving = create.isPending || changeDraft.isPending || send.isPending;
  const formQuote = quotes.data?.data.find((quote) => quote.id === (editId ?? revising?.id));
  const autoRemind = remindChoice ?? formQuote?.auto_remind ?? lastReminded;
  // A quote keeps the currency it was written in.
  const newCurrency = useMoneyCurrency(showForm);
  const formCurrency = formQuote ? billingCurrencyOf(formQuote.currency) : newCurrency;
  const { amountCents, options, missing } = readPrices(prices, locale);
  const typedAmount = amountCents === null
    ? null
    : quotePrice({ amount_cents: amountCents, options, currency: formCurrency }, t);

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
    yes.reset();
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

  function closeForm() {
    setEditId(null);
    setRevising(null);
    setPrices(ONE_PRICE);
    setDescription("");
    setRemindChoice(null);
    setError(null);
    onCloseDraft();
  }

  function leaveForm() {
    if (saving) return;
    // A new quote keeps what was typed, in case the press was a slip.
    if (editId || revising) {
      closeForm();
    } else {
      onCloseDraft();
      setError(null);
    }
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
    const toBook = canSend && quote.task && !quote.task.booked && !offered.has(quote.task.id) ? quote.task.id : null;
    const toBill = quote.to_bill_cents ?? null;
    const settled = status === "accepted" && quote.settled === true && toBill === null;
    const booked = status === "accepted" && quote.task?.booked === true && !quote.task.done;
    const failed = quote.failed_text;
    const reminder = nextReminder(quote, now);
    const waiting = open && !failed && quote.reminded_at && !allows("remind") && !reminder;

    // The first of these is the next step, the rest are in the menu.
    const steps: LineAction[] = [];
    const step = (id: string, label: string, onSelect: () => void, destructive = false) =>
      steps.push({ id, label, onSelect, destructive, afterClose: OPENS_THE_FORM.has(id) });
    if (toBook) step("book", t("quotes.bookWork"), () => setBookingTask(toBook));
    if (failed?.send_again && canSend) step("again", t("thread.sendAgain"), () => retry.mutate({ conversationId, messageId: failed.message_id }));
    // A text that never arrived is sent again, or can't be. Nothing else about it can go out.
    if (allows("send") && !failed) step("send", quote.options ? t("quotes.sendQuote") : t("quotes.sendFor", { amount: price }), () => textCustomer(send, quote.id));
    if (allows("remind") && !failed && !reminder) step("remind", t("quotes.remind"), () => textCustomer(remind, quote.id));
    if (status === "accepted" && canSend && account.data) {
      step(
        "ask",
        t(canCharge ? "quotes.askForPayment" : "payments.recordAction"),
        () => onAskForPayment({ quoteId: quote.id, amountCents: toBill ?? quote.amount_cents, description: quote.description }),
      );
    }
    const next = steps.length;
    if (toBill !== null && canSend) {
      steps.push(...bill.ways({ quote_id: quote.id, conversation_id: conversationId, amount_cents: toBill, description: quote.description }));
    }
    if (settled && canSend) steps.push(bill.putBack(quote.id));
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
    if (allows("accept")) step("accept", t("quotes.markAccepted"), () => yes.record(quote));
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
    const hasNext = !settled && (next > 0 || (steps[0]?.id === "revise" && !open));
    // Nothing is left to do about it, so the way back stands alone: "Undo their yes" beside it is another thing.
    const allowed = settled ? steps.filter(({ id }) => id === "unsettle") : steps;
    const [first, ...rest] = allowed;
    const since = [
      waiting && t("quotes.reminded"),
      booked && t("quotes.booked"),
      open && !failed && !waiting && t(QUOTE_STATUS_KEYS[status]),
      reminder && t("quotes.reminderOn", { day: formatWeekday(reminder, t.locale) }),
    ];
    const busy = (failed && retry.isPending && retry.variables.messageId === failed.message_id) || (send.isPending && send.variables === quote.id) || (remind.isPending && remind.variables === quote.id) || bill.busyId === quote.id;
    return {
      id: quote.id,
      rank: failed ? 0 : rankOf(status, toBook !== null, toBill !== null),
      icon: failed ? CircleAlert : iconOf(status, { booked, settled, isToBill: toBill !== null, reminded: Boolean(waiting) }),
      tone: failed ? "failed" : (status === "accepted" && !settled ? "good" : undefined),
      title: titleOf(quote, price, t),
      state: since.filter(Boolean).join(", "),
      detail: quote.description,
      prices: pricesOnOffer(quote, t),
      toBook: toBook ?? undefined,
      main: hasNext ? { label: busy ? t("quotes.sending") : first.label, busy, actions: [first] } : undefined,
      more: hasNext ? rest : allowed,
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
            conversationId,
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

      {yes.dialog}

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
        <div className="space-y-2">
          <div>
            <Label htmlFor="quote-line-work" className="text-[12px] text-app-muted">{t("quotes.descriptionLabel")}</Label>
            <Textarea
              id="quote-line-work"
              key={editId ?? revising?.id ?? "new"}
              ref={focusForm}
              rows={1}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="min-h-9 resize-none py-1.5"
            />
          </div>
          <QuotePrices id="quote-line-amount" labelClassName="text-[12px] text-app-muted" prices={prices} onChange={setPrices} />

          {/* The default, said out loud rather than hidden in a field nobody
              filled in. A price with no expiry binds the business forever. */}
          <p className="text-[12px] text-muted-foreground">
            {t(options ? "quotes.pricesExpireInDays" : "quotes.expiresInDays", { days: String(QUOTE_EXPIRY_DAYS) })}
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
    onClose: showForm ? leaveForm : null,
    bookTask: setBookingTask,
    dialog: bookingTask && <BookTaskDialog taskId={bookingTask} onClose={() => setBookingTask(null)} />,
  };
}

function iconOf(
  status: QuoteStatus,
  { booked, settled, isToBill, reminded }: { booked: boolean; settled: boolean; isToBill: boolean; reminded: boolean },
): LucideIcon {
  if (isToBill) return Banknote;
  if (settled) return CircleMinus;
  if (reminded) return Send;
  return booked ? CalendarCheck : ICONS[status];
}

function titleOf(quote: Quote, price: string, t: Translate): string {
  const { effective_status: status, failed_text: failed, to_bill_cents: toBill } = quote;
  if (failed) return t(failedTitle("quote", failed), { amount: price });
  if (toBill) return toBillTitle(quote, toBill, t);
  if (status === "accepted" && quote.settled) return t("quotes.settledAt", { amount: price });
  if (status === "declined" && quote.options) return t("quotes.leadSaidNoToPrices");
  return t(TITLES[status], { amount: price });
}

/** Work with no day first, then finished work to bill, a draft nobody sent, and what the customer still has to answer. */
function rankOf(status: QuoteStatus, toBook: boolean, toBill: boolean): number {
  if (toBook) return 1;
  if (toBill) return 1.5;
  if (status === "draft") return 3;
  if (status === "sent" || status === "viewed") return 4;
  return 5;
}
