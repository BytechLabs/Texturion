"use client";

/**
 * #244 — the rota, and claiming an alert.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";

import { apiFetch } from "./client";
import { keys } from "./keys";
import { useCompanyId } from "@/lib/company/provider";
import { useCanSeeCustomers } from "@/lib/hooks/use-may";

export interface OnCallShift {
  id: string;
  user_id: string;
  /** Null = the whole workspace, which is what a one-number crew means. */
  phone_number_id: string | null;
  starts_at: string;
  ends_at: string;
  created_by: string | null;
}

export function useOnCallShifts() {
  const companyId = useCompanyId();
  const enabled = useCanSeeCustomers();
  return useQuery({
    queryKey: keys.onCall(companyId),
    queryFn: () =>
      apiFetch<{ data: OnCallShift[] }>("/v1/on-call", { companyId }).then(
        (response: { data: OnCallShift[] }) => response.data,
      ),
    enabled,
  });
}

/** Settings lists who is on call, and the Planner says it on their day. */
const refreshOnCall = (client: QueryClient, companyId: string) => Promise.all(
  [keys.onCall(companyId), keys.tasks.plannerWeeks(companyId)].map((queryKey) => client.invalidateQueries({ queryKey })),
);

export function useCreateOnCallShift() {
  const companyId = useCompanyId();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      user_id: string;
      starts_at: string;
      ends_at: string;
      phone_number_id?: string | null;
    }) =>
      apiFetch<{ data: OnCallShift }>("/v1/on-call", {
        companyId,
        method: "POST",
        body,
      }),
    onSuccess: () => refreshOnCall(client, companyId),
  });
}

export function useEndOnCallShift() {
  const companyId = useCompanyId();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<null>(`/v1/on-call/${id}`, { companyId, method: "DELETE" }),
    onSuccess: () => refreshOnCall(client, companyId),
  });
}

/**
 * #244 — "I have this."
 *
 * Invalidates the THREAD, not the rota: the banner rides the conversation
 * detail, so that is the cache entry whose answer just changed.
 */
export interface AcknowledgeResult {
  outcome: "acknowledged" | "already_acknowledged";
  conversation_id?: string;
  kind?: string;
  acknowledged_by?: string;
  acknowledged_at?: string;
}

export function useAcknowledgeAlert(conversationId: string) {
  const companyId = useCompanyId();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (alertId: string) =>
      apiFetch<AcknowledgeResult>(`/v1/on-call/alerts/${alertId}/acknowledge`, {
        companyId,
        method: "POST",
      }),
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: keys.conversations.detail(companyId, conversationId),
      }),
  });
}
