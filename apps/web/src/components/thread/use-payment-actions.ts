"use client";

import { toast } from "sonner";

import { formatMoney, PAYMENT_DESCRIPTION_MAX } from "@loonext/shared";
import type { PaidByHand } from "@loonext/shared";

import { undoableToast } from "@/components/ui/optimistic-undo";
import { useLocale } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useChangePayment, useRecordPayment, useStripeDashboardLink } from "@/lib/api/payments";
import type { PaymentChange, PaymentRequest, WorkToBill } from "@/lib/api/payments";

type Row = Pick<PaymentRequest, "id" | "conversation_id" | "amount_cents" | "currency">;

/** Finished work that is paid for without anybody having asked. */
export type Billable = Pick<WorkToBill, "quote_id" | "conversation_id" | "amount_cents" | "description">;

/** What can be done about money a customer owes, in the thread and on For you. */
export function usePaymentActions() {
  const { locale, t } = useLocale();
  const { mutate, isPending, variables } = useChangePayment();
  const record = useRecordPayment();
  const stripe = useStripeDashboardLink();

  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : t("payments.changeFailed"));
  const change = (next: PaymentChange, onSuccess?: () => void) => mutate(next, { onSuccess, onError });
  const plain = (action: "unpaid" | "remind" | "cancel", onSuccess?: (row: Row) => void) => (row: Row) =>
    change({ id: row.id, conversationId: row.conversation_id, action }, () => onSuccess?.(row));
  const markUnpaid = plain("unpaid");
  const say = (message: "payments.markedPaid" | "payments.dropped") => (row: Row) => undoableToast({
    message: t(message, { amount: formatMoney(row.amount_cents, row.currency, row.currency, locale) }),
    undoLabel: t("thread.undo"),
    onUndo: () => markUnpaid(row),
  });
  const sayPaid = say("payments.markedPaid");

  return {
    /** The row being changed, so its buttons wait. */
    busyId: isPending ? variables.id : null,
    /** The reminder being sent. */
    remindingId: isPending && variables.action === "remind" ? variables.id : null,
    markPaid: (row: Row, paidBy: PaidByHand) =>
      change({ id: row.id, conversationId: row.conversation_id, action: "paid", paidBy }, () => sayPaid(row)),
    /** Finished work they paid for before anybody asked (D338). */
    paidForWork: (work: Billable, paidBy: PaidByHand) => record.mutate({
      id: crypto.randomUUID(),
      conversationId: work.conversation_id,
      amountCents: work.amount_cents,
      description: work.description.slice(0, PAYMENT_DESCRIPTION_MAX),
      quoteId: work.quote_id,
      paidBy,
    }, { onSuccess: sayPaid, onError }),
    /** The quote whose payment is being written down. */
    recordingId: record.isPending ? record.variables.quoteId : null,
    markUnpaid,
    openingStripe: stripe.isPending,
    /** Where a dispute is answered. The same tab, since a browser may refuse one that opens after a question. */
    openStripe: () => stripe.mutate(undefined, {
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (error) => toast.error(error instanceof ApiError ? error.message : t("payments.stripeOpenFailed")),
    }),
    remind: plain("remind"),
    cancel: plain("cancel", say("payments.dropped")),
  };
}
