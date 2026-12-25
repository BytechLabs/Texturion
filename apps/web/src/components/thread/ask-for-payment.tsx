"use client";

import { HandCoins } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { currencyForCountry, formatMoney, parseMoneyInputToCents, PAYMENT_DESCRIPTION_MAX, paymentAmountProblem, paymentAmountProblemCopy, paymentRequestSms, resolveLocale, roleHasCapability } from '@loonext/shared';
import type { BillingCurrency, PaidByHand } from '@loonext/shared';

import { MarkPaidMenu } from "@/components/thread/mark-paid-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLocale, useT } from "@/i18n/provider";
import { makeTranslate } from "@/i18n/translate";
import { ApiError } from "@/lib/api/error";
import { useCompany } from "@/lib/api/companies";
import { useActiveCompany } from "@/lib/company/provider";
import {
  useCreatePaymentRequest,
  usePayoutAccount,
  useRecordPayment,
} from "@/lib/api/payments";

/**
 * #224 — "that'll be $250 for the deposit", asked in the thread.
 *
 * ## Evaluation, and the constraints that bound the design
 *
 * This is the only control in the composer that asks somebody else for money,
 * and it is used by a tech standing in a driveway on a phone. So:
 *
 * - **Money by hand too (D228).** Most small jobs are paid in cash, by cheque or
 *   by transfer, so the same two fields write that down. A business that can't
 *   take cards gets only that half, and nothing that texts the customer.
 *
 * - **Editable default.** The description starts as a deposit in the customer's language.
 *
 * - **The preview IS the ethical friction.** Sending a bill to a customer is
 *   customer-visible and cannot be unsent, so the exact text that will arrive is
 *   shown before the button that sends it — not a summary of it, the message
 *   itself, composed by the same shared function the server uses. A confirm
 *   dialog would add a step without adding information; this adds the
 *   information. *Applying: Ethical Friction, at the only edge that has any.*
 *
 * - **Amount in the account's own currency.** A Canadian business's Stripe
 *   account settles in CAD, so the field is prefixed with what they will
 *   actually receive rather than a bare dollar sign. *Applying: the money-literal
 *   rule — a price with no currency is a price in a currency nobody chose.*
 */
export function AskForPayment({
  conversationId,
  contactLocale,
  prefill,
  onPrefillUsed,
}: {
  conversationId: string;
  contactLocale?: string | null;
  /**
   * #287 — an accepted quote, opening this form with its own numbers in it.
   *
   * The agreed price and the agreed work, so the crew does not retype a figure
   * the customer has already said yes to. Retyping is not merely friction here:
   * a deposit that does not match the accepted quote is the dispute this whole
   * feature exists to prevent, typed by hand.
   *
   * EDITABLE, not locked. A deposit is often a part of the quote rather than
   * all of it, and the crew decides which.
   */
  prefill?: { amountCents: number; description: string } | null;
  /** Cleared once consumed, so reopening the form does not re-seed it. */
  onPrefillUsed?: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [descriptionDraft, setDescriptionDraft] = useState<string | null>(null);

  useEffect(() => {
    if (!prefill) return;
    setAmount(String(prefill.amountCents / 100));
    setDescriptionDraft(prefill.description);
    setOpen(true);
    onPrefillUsed?.();
  }, [prefill, onPrefillUsed]);
  // The space above the composer is short on a phone, so the form opens at its
  // first question and scrolls to its buttons.
  const focusAmount = useCallback((input: HTMLInputElement | null) => {
    input?.focus({ preventScroll: true });
    input?.closest("[data-payment-form]")?.scrollIntoView({ block: "start" });
  }, []);
  // One key for one ask: a retry keeps it, and changing what is typed is another ask.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const { role } = useActiveCompany();
  // #315: a read-only observer sees the work and never acts as the business
  // toward a customer. Asking one for money is the sharpest possible instance
  // of that, so the control is absent rather than present-and-refused — the
  // server would refuse it, but a button that always errors is a defect report
  // waiting to be filed.
  const canAsk = roleHasCapability(role, "conversations.send");
  const account = usePayoutAccount(canAsk);
  const company = useCompany();
  const create = useCreatePaymentRequest(conversationId);
  const record = useRecordPayment(conversationId);
  const canCharge = account.data?.readiness === "ready";

  const currency: BillingCurrency =
    account.data?.currency === "cad" || account.data?.currency === "usd"
      ? account.data.currency
      : currencyForCountry(company.data?.country);
  const messageLocale = resolveLocale(contactLocale, company.data?.locale);
  const messageT = makeTranslate(messageLocale);
  const description = descriptionDraft ?? messageT(canCharge ? "payments.deposit" : "payments.workDone");

  const cents = parseMoneyInputToCents(amount, locale);
  const problem = cents === null ? null : paymentAmountProblem(cents);

  const preview =
    canCharge && cents !== null && problem === null && description.trim().length > 0
      ? paymentRequestSms({
          businessName: company.data?.name || messageT("payments.yourBusiness"),
          amountCents: cents,
          currency,
          description,
          locale: messageLocale,
          // The real URL is minted by the server; this stands in for it at the
          // same length so the preview does not lie about how long the text is.
          url: "https://app.loonext.com/pay/…",
        })
      : null;

  if (!canAsk || !account.data) return null;

  const ready = cents !== null && problem === null && description.trim().length > 0;
  const busy = create.isPending || record.isPending;

  function clear() {
    setOpen(false);
    setAmount("");
    setDescriptionDraft(null);
    // A new key for the next one: reusing it would let the server dedupe a
    // genuinely different request as a retry of this one.
    setIdempotencyKey(crypto.randomUUID());
  }

  function writeDown(paidBy: PaidByHand | null) {
    if (cents === null || !ready) return;
    record.mutate(
      { id: idempotencyKey, amountCents: cents, description: description.trim(), paidBy },
      {
        onSuccess: () => {
          toast.success(t("payments.recorded", { amount: formatMoney(cents, currency, currency, t.locale) }));
          clear();
        },
        onError: (error) =>
          toast.error(error instanceof ApiError ? error.message : t("payments.changeFailed")),
      },
    );
  }

  async function submit() {
    if (cents === null || problem !== null) return;
    try {
      await create.mutateAsync({
        amountCents: cents,
        description: description.trim(),
        idempotencyKey,
      });
      toast.success(
        t("payments.asked", { amount: formatMoney(cents, currency, currency, t.locale) }),
      );
      clear();
    } catch (error) {
      // The server's words. A refusal here is usually a RULE — the customer
      // opted out, the plan lapsed, Stripe is still verifying — and "couldn't
      // send" would read as the button being broken rather than the rule
      // working.
      toast.error(
        error instanceof ApiError ? error.message : t("payments.sendFailed"),
      );
    }
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        className="gap-1.5"
      >
        <HandCoins className="size-3.5" strokeWidth={1.75} aria-hidden />
        {t(canCharge ? "payments.askAction" : "payments.recordAction")}
      </Button>
    );
  }

  return (
    <div data-payment-form className="mx-auto mb-2 max-w-[42rem] rounded-app-ctrl border border-app-tint-line bg-app-tint/40 px-3 py-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[8rem] flex-1">
          <Label htmlFor="payment-amount" className="text-[12px] text-app-muted">
            {t("payments.amountLabel")}
          </Label>
          <div className="relative">
            <span
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-app-muted"
              aria-hidden
            >
              {currency === "cad" ? "CA$" : "US$"}
            </span>
            <Input
              id="payment-amount"
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setIdempotencyKey(crypto.randomUUID());
              }}
              // The phone keyboard a number belongs on, and the one this is
              // typed on nine times out of ten.
              inputMode="decimal"
              ref={focusAmount}
              placeholder="250.00"
              className={currency === "cad" ? "pl-11" : "pl-11"}
            />
          </div>
        </div>
        <div className="min-w-[10rem] flex-[2]">
          <Label
            htmlFor="payment-description"
            className="text-[12px] text-app-muted"
          >
            {t("payments.descriptionLabel")}
          </Label>
          <Input
            id="payment-description"
            value={description}
            maxLength={PAYMENT_DESCRIPTION_MAX}
            onChange={(event) => {
              setDescriptionDraft(event.target.value);
              setIdempotencyKey(crypto.randomUUID());
            }}
          />
        </div>
      </div>

      {problem !== null && (
        <p className="mt-2 text-[12px] text-app-amber-ink">
          {paymentAmountProblemCopy(problem, currency, t, t.locale)}
        </p>
      )}

      {/* The message itself, not a description of it. */}
      {preview && (
        <div className="mt-3">
          <p className="text-[12px] text-app-muted">
            {t("payments.theyWillReceive")}
          </p>
          <p className="mt-1 whitespace-pre-wrap rounded-app-bub bg-app-paper px-3 py-2 text-[13px] text-app-ink">
            {preview}
          </p>
        </div>
      )}

      {canCharge && (
        <p className="mt-2 text-[12px] text-app-muted-2">
          {t("payments.footnote")}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canCharge && (
          <Button type="button" size="sm" disabled={!ready || busy} onClick={() => void submit()}>
            {cents !== null && problem === null
              ? t("payments.askFor", { amount: formatMoney(cents, currency, currency, t.locale) })
              : t("payments.askAction")}
          </Button>
        )}
        <MarkPaidMenu
          label={t(canCharge ? "payments.alreadyPaid" : "payments.markPaid")}
          variant={canCharge ? "outline" : "default"}
          disabled={!ready || busy}
          onPick={writeDown}
        />
        {!canCharge && (
          <Button type="button" size="sm" variant="outline" disabled={!ready || busy} onClick={() => writeDown(null)}>
            {t("payments.stillOwed")}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setOpen(false)}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}
