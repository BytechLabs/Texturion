import { toast } from "sonner";

import { billingCurrencyOf, formatMoney } from "@loonext/shared";

import { paidWays } from "@/components/thread/payment-lines";
import type { LineAction } from "@/components/thread/use-money";
import { usePaymentActions } from "@/components/thread/use-payment-actions";
import type { Billable } from "@/components/thread/use-payment-actions";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { usePayoutAccount } from "@/lib/api/payments";
import { useSettleQuote } from "@/lib/api/quotes";
import { sendEach } from "@/lib/api/send-each";

/** "Done, $450 to bill": work they agreed a price for, which nobody asked for yet (D338). */
export function toBillTitle(quote: { currency: string }, cents: number, t: Translate): string {
  const currency = billingCurrencyOf(quote.currency);
  // An amount stays in one piece where the line has to wrap.
  return t("thread.leadToBill", { amount: formatMoney(cents, currency, currency, t.locale).replaceAll(" ", "\u00A0") });
}

/** Whether the customer can be texted a way to pay, or what they pay is only written down here. */
export function useCanCharge(enabled: boolean): boolean {
  return usePayoutAccount(enabled).data?.charges_enabled === true;
}

/** Nothing more has to be asked for about that quote: it was billed another way, or let go. Or there is after all. */
export function useSettle() {
  const t = useT();
  const change = useSettleQuote();
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : t("payments.changeFailed"));
  const putBack = (id: string) => sendEach(change, { id, settled: false }, { onError });
  return {
    settle: (id: string) => sendEach(change, { id, settled: true }, {
      onError,
      onSuccess: () => undoableToast({ message: t("quotes.settle"), undoLabel: t("thread.undo"), onUndo: () => putBack(id) }),
    }),
    putBack: (id: string): LineAction => ({ id: "unsettle", label: t("quotes.unsettle"), onSelect: () => putBack(id) }),
  };
}

/** What can be done about work to bill beside asking: they paid already, or nothing more has to be asked for. */
export function useBillWork() {
  const t = useT();
  const payments = usePaymentActions();
  const { settle, putBack } = useSettle();
  return {
    /** The quote whose payment is being written down. */
    busyId: payments.recordingId,
    ways: (work: Billable): LineAction[] => [
      ...paidWays(t, (way) => payments.paidForWork(work, way)),
      { id: "settle", label: t("quotes.settle"), onSelect: () => settle(work.quote_id) },
    ],
    putBack,
  };
}
