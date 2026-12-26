"use client";

import { toast } from "sonner";

import { formatMoney } from "@loonext/shared";
import type { PaidByHand } from "@loonext/shared";

import { undoableToast } from "@/components/ui/optimistic-undo";
import { useLocale } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useChangePayment } from "@/lib/api/payments";
import type { PaymentChange, PaymentRequest } from "@/lib/api/payments";

type Row = Pick<PaymentRequest, "id" | "conversation_id" | "amount_cents" | "currency">;

/** What can be done about money a customer owes, in the thread and on For you. */
export function usePaymentActions() {
  const { locale, t } = useLocale();
  const { mutate, isPending, variables } = useChangePayment();

  const change = (next: PaymentChange, onSuccess?: () => void) =>
    mutate(next, {
      onSuccess,
      onError: (error) => toast.error(error instanceof ApiError ? error.message : t("payments.changeFailed")),
    });
  const plain = (action: "unpaid" | "remind" | "cancel") => (row: Row) =>
    change({ id: row.id, conversationId: row.conversation_id, action });
  const markUnpaid = plain("unpaid");

  return {
    /** The row being changed, so its buttons wait. */
    busyId: isPending ? variables.id : null,
    /** The reminder being sent. */
    remindingId: isPending && variables.action === "remind" ? variables.id : null,
    markPaid: (row: Row, paidBy: PaidByHand) =>
      change({ id: row.id, conversationId: row.conversation_id, action: "paid", paidBy }, () =>
        undoableToast({
          message: t("payments.markedPaid", { amount: formatMoney(row.amount_cents, row.currency, row.currency, locale) }),
          undoLabel: t("thread.undo"),
          onUndo: () => markUnpaid(row),
        })),
    markUnpaid,
    remind: plain("remind"),
    cancel: plain("cancel"),
  };
}
