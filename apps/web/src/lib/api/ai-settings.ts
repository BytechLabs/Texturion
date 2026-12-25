"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { keys } from "./keys";
import type { CompanyAiSettings } from "./types";

/** GET /v1/company/ai-settings — per-company enrichment opt-in (#214). */
export function useAiSettings(enabled = true) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.aiSettings(companyId),
    queryFn: () =>
      apiFetch<CompanyAiSettings>("/v1/company/ai-settings", { companyId }),
    enabled,
  });
}

/**
 * PATCH /v1/company/ai-settings: admin-only. Takes what changed; the request
 * carries every setting as it stands on screen, so two quick changes cannot
 * undo each other.
 */
export function useUpdateAiSettings() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const key = keys.aiSettings(companyId);
  return useMutation({
    mutationFn: (changes: Partial<CompanyAiSettings>) =>
      apiFetch<CompanyAiSettings>("/v1/company/ai-settings", {
        method: "PATCH",
        companyId,
        body: { ...queryClient.getQueryData<CompanyAiSettings>(key), ...changes },
      }),
    onMutate: async (changes) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<CompanyAiSettings>(key);
      queryClient.setQueryData(key, { ...before, ...changes });
      return { before };
    },
    onError: (_error, changes, context) => {
      const { before } = context ?? {};
      if (!before) return;
      const undone = Object.fromEntries(
        Object.keys(changes).map((name) => [name, before[name as keyof CompanyAiSettings]]),
      );
      queryClient.setQueryData<CompanyAiSettings>(key, (now) => ({ ...before, ...now, ...undone }));
    },
  });
}

// The enrichment call + its session cache live in ./task-enrichment (a leaf
// module with no provider imports) so they stay unit-testable in isolation.
export { enrichTaskFromMessage } from "./task-enrichment";
