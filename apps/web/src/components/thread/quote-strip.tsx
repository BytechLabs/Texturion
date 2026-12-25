"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { FileText, MoreHorizontal, Pencil, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import {
  billingCurrencyOf,
  formatMoney,
  isQuoteDecided,
  parseMoneyInputToCents,
  QUOTE_STATUS_KEYS,
} from "@loonext/shared";

import { useLocale, useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { useChangeQuoteDraft, useCreateQuote, useQuoteDecision, useQuotes, useRemindAboutQuote, useSendQuote } from '@/lib/api/quotes';
import type { Quote, QuoteDecisionAction } from '@/lib/api/quotes';
import { useCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { usePayoutAccount } from "@/lib/api/payments";
import { cn } from "@/lib/utils";

const DECISION_COPY = {
  withdraw: { title: "quotes.withdrawTitle", description: "quotes.withdrawDetail", label: "quotes.withdraw" },
  decline: { title: "quotes.markDeclined", description: "quotes.declineCrewDetail", label: "quotes.markDeclined" },
  "undo-acceptance": {
    title: "quotes.undoAcceptance",
    description: "quotes.undoAcceptanceDetail",
    label: "quotes.undoAcceptance",
  },
} as const;

/**
 * #287 — what this thread has been quoted, and the way to quote it.
 *
 * ## Why a strip beside the composer rather than a bubble
 *
 * The same reasoning #224's payment strip settled, and it applies harder here.
 * The message carrying the quote link is already in the transcript exactly as
 * the customer received it. What is NOT in the transcript is the STATE — sent,
 * opened, accepted, lapsed — and three of those four change with nobody in the
 * workspace doing anything. A bubble would have to mutate after the fact,
 * which is the one thing a transcript must never do.
 *
 * ## `effective_status`, never `status`
 *
 * Nothing writes `expired`. A row that lapsed an hour ago still says `sent`,
 * and a strip rendering the stored column would show a live offer on a price
 * the business has already withdrawn — to the crew, who would then chase it.
 *
 * ## The form
 *
 * *Smart Defaults*: the expiry is pre-filled at 14 days. It is the one field
 * whose answer a crew member does not care about and cannot leave blank, so
 * asking them to type it is pure friction; the amount and the work are theirs
 * and are deliberately empty, because a default price is a wrong price.
 *
 * *Ethical Friction, calibrated*: creating is not sending. A draft costs
 * nothing and is invisible to the customer, so it needs no ceremony. SEND is
 * the customer-visible act that binds a price, so the button carries the
 * amount rather than saying "Send" — you cannot press it without the figure in
 * your eye, which is the same reasoning the public page uses for Accept.
 *
 * *Zen of Clarity*: the strip is absent entirely on almost every thread, and
 * a decided quote drops out of it. History is what the timeline is for.
 */

/** Rows worth keeping above the composer: live, or decided in the last week. */
const RECENT_DECISION_MS = 7 * 24 * 60 * 60 * 1000;

/** The expiry a crew member does not have to think about. */
const DEFAULT_EXPIRY_DAYS = 14;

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

function QuoteRow({
  quote,
  onSend,
  onAskForPayment,
  canCharge,
  onRemind,
  onRevise,
  onDecision,
  onEdit,
  onDelete,
  sending,
  canSend,
  t,
}: {
  quote: Quote;
  onSend: () => void;
  /** #287: accepted → pay now, carrying the agreed figure. Absent while the workspace can't take money. */
  onAskForPayment?: () => void;
  /** Whether a card can pay it, or it can only be written down. */
  canCharge: boolean;
  onRemind: () => void;
  onRevise: () => void;
  onDecision: (action: QuoteDecisionAction) => void;
  onEdit: () => void;
  onDelete: () => void;
  sending: boolean;
  canSend: boolean;
  t: Translate;
}) {
  // The row carries its own currency, the way a payment request does: a
  // quote is denominated at the moment it is written, and a workspace that
  // later changes billing currency must not restate old prices.
  const currency = billingCurrencyOf(quote.currency);
  const amount = formatMoney(quote.amount_cents, currency, currency, t.locale);
  const status = quote.effective_status;
  const allows = (action: string) => canSend && (quote.allowed_actions?.includes(action) ?? false);
  const isOpen = status === "sent" || status === "viewed";
  const decisions = [
    ...(["withdraw", "decline"] as const).filter(allows),
    ...(quote.allowed_actions?.includes("undo_acceptance") ? ["undo-acceptance" as const] : []),
  ];

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5 text-[13px]">
      <div className="flex min-w-0 grow basis-72 items-center gap-2">
        <FileText
          className="size-3.5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="shrink-0 tabular-nums font-medium">{amount}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {quote.description}
        </span>
        <span
          className={cn(
            "shrink-0",
            status === "accepted"
              ? "text-success"
              : (status === "expired" || status === "declined" || status === "withdrawn"
                ? "text-muted-foreground"
                : "text-foreground"),
          )}
        >
          {t(QUOTE_STATUS_KEYS[status])}
        </span>
      </div>
      <div className="flex max-w-full flex-wrap items-center gap-1.5 empty:hidden">
        {canSend && quote.task && !quote.task.booked && (
          <Button asChild variant="outline" size="sm">
            <Link href={`/tasks/planner?book=${quote.task.id}`}>{t("quotes.bookWork")}</Link>
          </Button>
        )}
        {/* #287 — the loop the issue says makes both features worth more than
            either alone: a price the customer has already agreed to, taken
            without anybody retyping it. Only on an ACCEPTED quote, because
            asking for money against one nobody answered is the ask this product
            does not make. */}
        {status === "accepted" && canSend && onAskForPayment && (
          <Button type="button" variant="outline" size="sm" onClick={onAskForPayment}>
            {t(canCharge ? "quotes.askForPayment" : "payments.recordAction")}
          </Button>
        )}
        {allows("send") && (
          /* The amount rides on the button: this is the act the customer sees,
             and it binds a price. */
          <Button type="button" variant="outline" size="sm" onClick={onSend} disabled={sending}>
            <Send strokeWidth={1.75} aria-hidden />
            {sending ? t("quotes.sending") : t("quotes.sendFor", { amount })}
          </Button>
        )}
        {allows("remind") && (
          <Button type="button" variant="outline" size="sm" onClick={onRemind} disabled={sending}>
            {sending ? t("quotes.sending") : t("quotes.remind")}
          </Button>
        )}
        {isOpen && quote.reminded_at && !allows("remind") && (
          <span className="pr-1 text-muted-foreground">{t("quotes.reminded")}</span>
        )}
        {allows("revise") && (
          <Button type="button" variant="outline" size="sm" onClick={onRevise} disabled={sending}>
            {t(isOpen ? "quotes.change" : "quotes.quoteAgain")}
          </Button>
        )}
        {allows("edit") && (
          <Button type="button" variant="ghost" size="icon-sm" onClick={onEdit} aria-label={t("quotes.editDraft")}>
            <Pencil strokeWidth={1.75} aria-hidden />
          </Button>
        )}
        {allows("delete") && (
          <Button type="button" variant="ghost" size="icon-sm" onClick={onDelete} aria-label={t("quotes.deleteDraft")}>
            <Trash2 strokeWidth={1.75} aria-hidden />
          </Button>
        )}
        {decisions.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("quotes.moreActions")}>
                <MoreHorizontal strokeWidth={1.75} aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {decisions.map((action) => (
                <DropdownMenuItem key={action} onSelect={() => onDecision(action)}>
                  {t(DECISION_COPY[action].label)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}

export function QuoteStrip({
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
  /** Handed up to the composer, which owns the payment form beside this. */
  onAskForPayment?: (prefill: { amountCents: number; description: string }) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const quotes = useQuotes(conversationId);
  const create = useCreateQuote(conversationId);
  const company = useCompany();
  const send = useSendQuote();
  const remind = useRemindAboutQuote();
  const decision = useQuoteDecision(conversationId);
  const changeDraft = useChangeQuoteDraft(conversationId);

  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [quoteDecision, setQuoteDecision] = useState<{ id: string; action: QuoteDecisionAction } | null>(null);
  const [reason, setReason] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  /** The sent quote the form is writing another version of. */
  const [revising, setRevising] = useState<{ id: string; open: boolean } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const focusAmount = useCallback((input: HTMLInputElement | null) => {
    input?.focus({ preventScroll: true });
    input?.closest("[data-quote-form]")?.scrollIntoView({ block: "end" });
  }, []);
  const showForm = canSend && (draftOpen || editId !== null || revising !== null);
  const decisionCopy = quoteDecision && DECISION_COPY[quoteDecision.action];

  const now = Date.now();
  const rows = (quotes.data?.data ?? []).filter((quote) =>
    isWorthShowing(quote, now),
  );

  const account = usePayoutAccount(canSend && rows.some((quote) => quote.effective_status === "accepted"));
  const canCharge = account.data?.charges_enabled === true;
  const textError = send.error ?? remind.error;
  const saving = create.isPending || changeDraft.isPending || send.isPending;
  const typedCents = parseMoneyInputToCents(amount, locale);
  const formQuote = quotes.data?.data.find((quote) => quote.id === (editId ?? revising?.id));
  const formCurrency = billingCurrencyOf(formQuote?.currency ?? company.data?.billing_currency);
  const typedAmount = typedCents !== null && typedCents > 0
    ? formatMoney(typedCents, formCurrency, formCurrency, locale)
    : null;

  if (rows.length === 0 && !showForm) return null;

  function openForm(quote: Quote) {
    setAmount((quote.amount_cents / 100).toFixed(2));
    setDescription(quote.description);
    setError(null);
  }

  function textCustomer(mutation: typeof send, quoteId: string) {
    send.reset();
    remind.reset();
    mutation.mutate(quoteId);
  }

  function closeForm() {
    setEditId(null);
    setRevising(null);
    setAmount("");
    setDescription("");
    setError(null);
    onCloseDraft();
  }

  /** The draft is saved first either way, so a text that fails loses nothing typed. */
  function submit(sendNow: boolean) {
    setError(null);
    const amountCents = parseMoneyInputToCents(amount, locale);
    if (amountCents === null || amountCents <= 0) {
      setError(t("quotes.needAmount"));
      return;
    }
    if (description.trim().length === 0) {
      setError(t("quotes.needDescription"));
      return;
    }
    const expiresAt = new Date(now + DEFAULT_EXPIRY_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const finish = (quoteId: string) => {
      closeForm();
      if (sendNow) textCustomer(send, quoteId);
    };
    if (editId) {
      changeDraft.mutate({
        id: editId,
        draft: { amount_cents: amountCents, description: description.trim(), expires_at: expiresAt },
      }, {
        onSuccess: () => finish(editId),
        onError: () => setError(t("quotes.editDraftFailed")),
      });
      return;
    }
    create.mutate(
      {
        amountCents,
        description: description.trim(),
        expiresAt,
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

  return (
    <div className="mx-auto w-full max-w-[42rem] px-1 pb-2">
      {/* The strip is short on a phone, so the form a row opened takes its place. */}
      {editId === null && revising === null && rows.map((quote) => (
        <QuoteRow
          key={quote.id}
          quote={quote}
          t={t}
          canSend={canSend}
          sending={(send.isPending && send.variables === quote.id) || (remind.isPending && remind.variables === quote.id)}
          onSend={() => textCustomer(send, quote.id)}
          onRemind={() => textCustomer(remind, quote.id)}
          onRevise={() => {
            setEditId(null);
            setRevising({ id: quote.id, open: quote.effective_status === "sent" || quote.effective_status === "viewed" });
            openForm(quote);
          }}
          onDecision={(action) => {
            decision.reset();
            setReason("");
            setQuoteDecision({ id: quote.id, action });
          }}
          onEdit={() => {
            setRevising(null);
            setEditId(quote.id);
            openForm(quote);
          }}
          onDelete={() => {
            changeDraft.reset();
            setDeleteId(quote.id);
          }}
          canCharge={canCharge}
          onAskForPayment={account.data
            ? () => onAskForPayment?.({ amountCents: quote.amount_cents, description: quote.description })
            : undefined}
        />
      ))}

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
        <div data-quote-form className="mt-1 space-y-2 rounded-app-card border border-app-line p-3">
          <div className="flex gap-2">
            <input
              key={editId ?? revising?.id ?? "new"}
              ref={focusAmount}
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder={t("quotes.amountPlaceholder")}
              aria-label={t("quotes.amountLabel")}
              /* 16px so iOS does not zoom the whole shell on focus. */
              className="w-28 rounded-app-ctrl border border-app-line px-2 py-1.5 text-[16px] tabular-nums"
            />
            <input
              type="text"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={t("quotes.descriptionPlaceholder")}
              aria-label={t("quotes.descriptionLabel")}
              className="min-w-0 flex-1 rounded-app-ctrl border border-app-line px-2 py-1.5 text-[16px]"
            />
          </div>

          {/* The default, said out loud rather than hidden in a field nobody
              filled in. A price with no expiry binds the business forever. */}
          <p className="text-[12px] text-muted-foreground">
            {t("quotes.expiresInDays", { days: String(DEFAULT_EXPIRY_DAYS) })}
            {revising?.open && ` ${t("quotes.replaces")}`}
          </p>

          {error && (
            <p role="alert" className="text-[13px] text-destructive">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => submit(true)} disabled={saving}>
              {typedAmount ? t("quotes.sendFor", { amount: typedAmount }) : t("quotes.sendQuote")}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => submit(false)} disabled={saving}>
              {create.isPending || changeDraft.isPending ? t("quotes.saving") : t("quotes.saveDraft")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => {
              // A new quote keeps what was typed, in case the press was a slip.
              if (editId || revising) {
                closeForm();
              } else {
                onCloseDraft();
                setError(null);
              }
            }} disabled={saving}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
