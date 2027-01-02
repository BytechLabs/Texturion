/**
 * #224 — text-to-pay, the web client's half.
 *
 * Two query keys because they have different lifetimes and different owners:
 * the connected ACCOUNT belongs to the workspace and changes on a settings
 * screen; the REQUESTS belong to one conversation and change when a customer
 * pays, which is a webhook we did not initiate. Sharing a key would mean
 * re-reading Stripe every time a thread opened.
 *
 * #607: both now live in the shared key factory rather than here. The realtime
 * provider has to name the requests key to make a landing deposit live, and a
 * private copy in this file would have been a second place to keep it right.
 * `keys.payments` also records why only ONE of the two is company-prefixed.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";

import { currencyForCountry, isBillingCurrency } from "@loonext/shared";
import type { BillingCurrency, PaidBy, PaidByHand, PaymentRequestState, PayoutReadiness } from "@loonext/shared";

import { useCompanyId } from "@/lib/company/provider";
import type { FailedText } from "@/lib/failed-text";

import { apiFetch } from "./client";
import { useCompany } from "./companies";
import { keys, moneyLeftKeys } from "./keys";
import type { Quote } from "./quotes";

export interface PayoutAccount {
  connected: boolean;
  readiness: PayoutReadiness;
  /**
   * Server-composed English, and what a client reads when talking to a Worker
   * that predates the keys below.
   *
   * #228: prefer `*_key`. These stay on the wire until every build that only
   * understands them is gone — see the note on `accountJson` in the API.
   */
  title: string;
  detail: string;
  action: string | null;
  /**
   * The same five states, named rather than written out, so the reader's own
   * language decides the words. Optional because an older Worker does not send
   * them; null on `action_key` means the state has nothing to press.
   */
  title_key?: string | null;
  detail_key?: string | null;
  action_key?: string | null;
  country: string | null;
  currency: string | null;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  disabled_reason: string | null;
  requirements_due: string[];
  requirements_deadline: string | null;
}

export interface PaymentRequest {
  id: string;
  /**
   * #722: what this member may do to it now (`mark_paid`, `remind`, `cancel`,
   * `mark_unpaid`, and for a dispute `answer_dispute` and `export_history`), from the shared machine. Absent from an older server.
   */
  allowed_actions?: readonly string[];
  conversation_id: string;
  contact_id: string;
  message_id: string | null;
  amount_cents: number;
  currency: "usd" | "cad";
  description: string;
  status: "requested" | "paid" | "cancelled" | "expired";
  state: PaymentRequestState;
  /** The text that asked for it never arrived, and whether sending it again can help. */
  failed_text?: FailedText | null;
  paid_at: string | null;
  /** How the money came. Absent from an older server. */
  paid_by?: PaidBy | null;
  /** Once it is paid: what to text them as a receipt, in their language. */
  receipt_text?: string | null;
  refunded_at: string | null;
  amount_refunded_cents: number | null;
  /** Null for one that was won: the payment is what it was before. */
  disputed_at: string | null;
  /** Their bank took the money back, or has decided since (D365). Absent from an older server. */
  dispute?: {
    /** Until when to answer in Stripe. Null once that is done, or too late. */
    answer_by: string | null;
    /** Won, the business keeps the money. Null while the bank decides. */
    outcome: "won" | "lost" | null;
    closed_at: string | null;
  } | null;
  cancelled_at: string | null;
  reminded_at?: string | null;
  expires_at: string;
  created_at: string;
  created_by: string | null;
}

/** What nobody has paid yet, with who owes it. */
export interface OwedPayment extends PaymentRequest {
  contact: { name: string | null; phone_e164: string } | null;
}

/** Finished work they agreed a price for, and how much of it nobody has asked for (D338). */
export interface WorkToBill {
  quote_id: string;
  conversation_id: string;
  amount_cents: number;
  currency: BillingCurrency;
  description: string;
  done_at: string;
  can_ask: boolean;
  contact: OwedPayment["contact"];
}

/** GET /v1/payments/account: every read is a Stripe call, so it is trusted for ten minutes. */
export function usePayoutAccount(
  enabled = true,
  { refetchOnMount }: { refetchOnMount?: "always" } = {},
) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.payments.account(companyId),
    queryFn: () => apiFetch<PayoutAccount>("/v1/payments/account", { companyId }),
    enabled,
    staleTime: 10 * 60_000,
    refetchOnMount,
  });
}

/** What a new quote or payment is written in: their Stripe account's currency, or their country's. */
export function useMoneyCurrency(enabled = true): BillingCurrency {
  const account = usePayoutAccount(enabled);
  const company = useCompany();
  const paidIn = account.data?.currency;
  return isBillingCurrency(paidIn) ? paidIn : currencyForCountry(company.data?.country);
}

/** POST /v1/payments/account/onboarding — the hosted flow, one link per click. */
export function useStartPayoutOnboarding() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ url: string }>("/v1/payments/account/onboarding", {
        method: "POST",
        companyId,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: keys.payments.account(companyId),
      });
    },
  });
}

/** GET /v1/payments/account/dashboard — where a refund is actually issued. */
export function useStripeDashboardLink() {
  const companyId = useCompanyId();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ url: string }>("/v1/payments/account/dashboard", { companyId }),
  });
}

export function usePaymentRequests(conversationId: string, enabled = true) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.payments.requests(companyId, conversationId),
    queryFn: () =>
      apiFetch<{
        payment_requests: PaymentRequest[];
        /** What a new payment is most likely for (D345). Absent from an older server. */
        work_done?: { task_id: string; title: string } | null;
      }>(
        `/v1/conversations/${conversationId}/payment-requests`,
        { companyId },
      ),
    enabled: enabled && conversationId.length > 0,
  });
}

/** The quote says what is left at once, or its line would ask for the same money until it is read again. */
function takeOffQuote(queryClient: QueryClient, queryKey: readonly unknown[], id: string | undefined, cents: number) {
  if (!id) return;
  queryClient.setQueryData<{ data: Quote[] }>(queryKey, (old) => old && {
    ...old,
    data: old.data.map((quote) => (quote.id === id && quote.to_bill_cents
      ? { ...quote, to_bill_cents: quote.to_bill_cents > cents ? quote.to_bill_cents - cents : null }
      : quote)),
  });
}

export function useCreatePaymentRequest(conversationId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      amountCents: number;
      description: string;
      quoteId?: string;
      taskId?: string;
      idempotencyKey: string;
    }) =>
      apiFetch<PaymentRequest>(
        `/v1/conversations/${conversationId}/payment-requests`,
        {
          method: "POST",
          companyId,
          idempotencyKey: args.idempotencyKey,
          body: { amount_cents: args.amountCents, description: args.description, quote_id: args.quoteId, task_id: args.taskId },
        },
      ),
    onSuccess: (_, { quoteId, amountCents }) => {
      takeOffQuote(queryClient, keys.quotes.forConversation(companyId, conversationId), quoteId, amountCents);
      void queryClient.invalidateQueries({
        queryKey: keys.payments.requests(companyId, conversationId),
      });
      for (const queryKey of [...moneyLeftKeys(companyId), keys.tasks.details(companyId)]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      // The request went out as an ordinary text, so the thread has a new
      // message the timeline does not know about yet.
      //
      // This was written as a literal `["messages", companyId, conversationId]`,
      // which is the thread key with its first two segments swapped and
      // therefore matches no query at all — the refetch it names has never once
      // run. It was invisible because the outbound message also arrives as a
      // `message.created` broadcast, which appends it live; the hole only opens
      // for a sender whose socket is down, who then sees the request they just
      // sent nowhere in the thread.
      void queryClient.invalidateQueries({
        queryKey: keys.thread(companyId, conversationId),
      });
    },
  });
}

/** Everything still owed to the business, oldest first. */
export function useMoneyOwed() {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.payments.owed(companyId),
    queryFn: () =>
      apiFetch<{
        data: OwedPayment[];
        total: number;
        totals: { currency: BillingCurrency; amount_cents: number }[];
        /** Absent from an older server, like the next. */
        to_bill?: WorkToBill[];
        /** Disputes to answer, for whoever can (D365). */
        to_answer?: OwedPayment[];
      }>("/v1/payment-requests", { companyId }),
    staleTime: 5 * 60_000,
  });
}

/** Money taken by hand, or an amount they still owe (`paidBy` null). No text goes out. */
export function useRecordPayment() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const refresh = useRefreshPayments();
  return useMutation({
    mutationFn: (args: { id: string; conversationId: string; amountCents: number; description: string; quoteId?: string; taskId?: string; paidBy: PaidByHand | null }) =>
      apiFetch<PaymentRequest>(`/v1/conversations/${args.conversationId}/payments`, {
        method: "POST",
        companyId,
        body: { id: args.id, amount_cents: args.amountCents, description: args.description, quote_id: args.quoteId, task_id: args.taskId, paid_by: args.paidBy },
      }),
    onSuccess: (_, { conversationId, quoteId, amountCents }) => {
      takeOffQuote(queryClient, keys.quotes.forConversation(companyId, conversationId), quoteId, amountCents);
      refresh(conversationId);
    },
  });
}

export type PaymentChange =
  | { id: string; conversationId: string; action: "paid"; paidBy: PaidByHand }
  | { id: string; conversationId: string; action: "unpaid" | "remind" | "cancel" };

export function useChangePayment() {
  const companyId = useCompanyId();
  const refresh = useRefreshPayments();
  return useMutation({
    mutationFn: (change: PaymentChange) =>
      apiFetch<PaymentRequest>(`/v1/payment-requests/${change.id}/${change.action}`, {
        method: "POST",
        companyId,
        body: change.action === "paid" ? { paid_by: change.paidBy } : {},
      }),
    // A refusal means somebody or the customer got there first, so show what is true now.
    onSettled: (_data, _error, change) => refresh(change.conversationId),
  });
}

/** The strip, the thread's own line about it, and the list of who owes. */
function useRefreshPayments() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return (conversationId: string) => {
    for (const queryKey of [
      keys.payments.requests(companyId, conversationId),
      ...moneyLeftKeys(companyId),
      keys.tasks.details(companyId),
      keys.conversations.events(companyId, conversationId),
      keys.thread(companyId, conversationId),
    ]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };
}
