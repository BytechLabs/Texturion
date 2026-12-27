import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { QUOTE_EXPIRY_DAYS } from "@loonext/shared";
import type { QuoteStatus } from "@loonext/shared";

import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { keys, taskMetadataInvalidationKeys } from "./keys";

/**
 * #287 — quotes, from the crew's side.
 *
 * `effective_status` is the field to render. The server sends both it and the
 * stored `status`, and the difference is not cosmetic: nothing writes
 * `expired`, so a quote that lapsed an hour ago still says `sent` in the
 * database. Rendering the stored one would show a live offer on a price the
 * business has already withdrawn.
 */

export interface Quote {
  id: string;
  /**
   * #722: what this member may do to it now (`edit`, `send`), from the shared
   * machine. Absent from an older server.
   */
  allowed_actions?: readonly string[];
  conversation_id: string;
  contact_id: string;
  amount_cents: number;
  currency: string;
  description: string;
  /** What a person DID. Compared against when a transition is checked. */
  status: QuoteStatus;
  /** What to SHOW. Folds in an expiry that nothing wrote. */
  effective_status: QuoteStatus;
  expires_at: string;
  sent_at: string | null;
  viewed_at: string | null;
  decided_at: string | null;
  created_at: string;
  /** The text with it never arrived, and whether sending it again can help. */
  failed_text?: { message_id: string; send_again: boolean } | null;
  /** D223: when the customer was last texted a reminder. */
  reminded_at?: string | null;
  /** Who it is for. Only the list answers it. */
  contact?: { name: string | null; phone_e164: string } | null;
  /** The task an accepted quote became, and whether it has a day yet. */
  task?: { id: string; booked: boolean } | null;
}

export function useQuotes(conversationId: string, enabled = true) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.quotes.forConversation(companyId, conversationId),
    queryFn: () =>
      apiFetch<{ data: Quote[] }>(
        `/v1/quotes?conversation_id=${encodeURIComponent(conversationId)}`,
        { companyId },
      ),
    enabled: enabled && conversationId.length > 0,
  });
}

/**
 * The queue an owner opens every morning: asked for, not yet answered.
 *
 * Filtered SERVER-side, and that is load-bearing rather than tidy. "Still
 * outstanding" includes an expiry derived at read time, so a client filtering
 * a full list would have to re-implement that rule — and the list is capped at
 * 500 rows, so it would also start silently dropping quotes on the first busy
 * workspace.
 */
export function useOutstandingQuotes(enabled = true) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.quotes.outstanding(companyId),
    queryFn: () =>
      apiFetch<{ data: Quote[]; total?: number }>("/v1/quotes?status=outstanding", { companyId }),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useCreateQuote(conversationId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      amountCents: number;
      description: string;
      expiresAt: string;
      /** The quote this one stands in for. */
      replaces?: string;
    }) =>
      apiFetch<Quote>("/v1/quotes", {
        method: "POST",
        companyId,
        body: {
          conversation_id: conversationId,
          // No contact either: the conversation knows whose number it is, and
          // the server reads it. See the note on the route's schema.
          amount_cents: args.amountCents,
          // No currency: the server resolves it from the workspace. See the
          // note on the route's schema — asking a crew which currency they
          // bill in, at the moment they are naming a price, invites a quote
          // the business cannot take payment for.
          description: args.description,
          expires_at: args.expiresAt,
          replaces_quote_id: args.replaces,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: keys.quotes.forConversation(companyId, conversationId),
      });
      void queryClient.invalidateQueries({
        queryKey: keys.quotes.outstanding(companyId),
      });
    },
  });
}

/**
 * D233: a quote from the customer's own page. The server picks the conversation,
 * or starts one. A price that was saved but could not be texted comes back with
 * the reason, since it waits in that conversation with its Send button.
 */
export function useQuoteCustomer(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (args: { amountCents: number; description: string; sendNow: boolean }) => {
      const quote = await apiFetch<Quote>("/v1/quotes", {
        method: "POST",
        companyId,
        body: {
          contact_id: contactId,
          amount_cents: args.amountCents,
          description: args.description,
          expires_at: new Date(Date.now() + QUOTE_EXPIRY_DAYS * 24 * 60 * 60 * 1000).toISOString(),
        },
      });
      if (!args.sendNow) return { quote, sendError: null };
      try {
        await apiFetch<Quote>(`/v1/quotes/${quote.id}/send`, { method: "POST", companyId });
        return { quote, sendError: null };
      } catch (error) {
        return { quote, sendError: error };
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.quotes.all(companyId) });
      void queryClient.invalidateQueries({ queryKey: keys.conversations.lists(companyId) });
    },
  });
}

/** Puts the customer's text in the thread, and the quote where its new state belongs. */
function useQuoteText(action: "send" | "remind") {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (quoteId: string) =>
      apiFetch<Quote>(`/v1/quotes/${quoteId}/${action}`, { method: "POST", companyId }),
    // Returned, so the button waits until the quote says what became of it.
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.quotes.all(companyId) }),
  });
}

export function useSendQuote() {
  return useQuoteText("send");
}

/** D223: text the customer again about a quote they have not answered. */
export function useRemindAboutQuote() {
  return useQuoteText("remind");
}

export function useChangeQuoteDraft(conversationId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: { id: string; draft?: { amount_cents: number; description: string; expires_at: string } }) =>
      apiFetch<Quote | { deleted: true }>(`/v1/quotes/${action.id}`, {
        method: action.draft ? "PATCH" : "DELETE",
        companyId,
        body: action.draft,
      }),
    onSuccess: () => queryClient.invalidateQueries({
      queryKey: keys.quotes.forConversation(companyId, conversationId),
    }),
  });
}

export type QuoteDecisionAction = "accept" | "withdraw" | "decline" | "undo-acceptance";

export function useQuoteDecision() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, reason }: { id: string; conversationId: string; action: QuoteDecisionAction; reason?: string }) =>
      apiFetch<unknown>(`/v1/quotes/${id}/${action}`, {
        method: "POST",
        companyId,
        body: reason === undefined ? undefined : { reason },
      }),
    onSuccess: async (_, { action, conversationId }) => {
      // A yes makes a task, and taking it back removes it.
      const changed = action === "accept" || action === "undo-acceptance"
        ? [...taskMetadataInvalidationKeys(companyId), ["source-tasks", companyId, conversationId], keys.pipelines(companyId)]
        : [];
      await Promise.all([
        keys.quotes.forConversation(companyId, conversationId),
        keys.quotes.outstanding(companyId),
        ...changed,
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
  });
}
