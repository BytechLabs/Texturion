import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import type { DataExport, Page } from "./types";

const FAST_POLL_MS = 3000;
const SLOW_POLL_MS = 15_000;

/**
 * Recent exports of one kind, with fresh download links. Read again while one is being
 * built: most take seconds, so often at first and then less.
 */
export function useDataExports(kind: "workspace" | "usage_summary") {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: [companyId, "exports", kind] as const,
    queryFn: () => apiFetch<Page<DataExport>>(`/v1/exports?kind=${kind}`, { companyId }),
    // Download links are signed for an hour, so ten minutes leaves them most of it.
    staleTime: 10 * 60_000,
    refetchInterval: (query) => {
      const building = query.state.data?.data.find(isBuilding);
      if (!building) return false;
      return Date.now() - Date.parse(building.requested_at) < 60_000 ? FAST_POLL_MS : SLOW_POLL_MS;
    },
  });
}

export function isBuilding(row: DataExport): boolean {
  return row.status === "pending" || row.status === "running";
}

/** POST /v1/exports (#227) — enqueue one. Admin only; the server enforces it. */
export function useRequestDataExport() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ export_id: string; already_building: boolean }>("/v1/exports", {
        method: "POST",
        companyId,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [companyId, "exports"] });
    },
  });
}

/**
 * POST /v1/exports/history (#304) — one customer's messages, as a document.
 *
 * A different endpoint rather than a flag on the one above, because it is a
 * different act: the workspace dump answers a legal right and this answers an
 * adjuster. They share a queue and a bucket, which is where sharing belongs.
 *
 * Both dates are optional, and empty means the whole history — the API's own
 * contract, so a caller that wants everything sends nothing rather than
 * working out a range that covers it.
 */
export function useExportContactHistory(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (range: { from?: string; to?: string }) =>
      apiFetch<{ export_id: string; already_building: boolean }>(
        "/v1/exports/history",
        {
          method: "POST",
          companyId,
          body: { contact_id: contactId, ...range },
        },
      ),
    onSuccess: () => {
      // It lands on the same list the workspace dump does, so the settings
      // screen shows it without knowing this endpoint exists.
      void queryClient.invalidateQueries({ queryKey: [companyId, "exports"] });
    },
  });
}

/**
 * #304 — the bookkeeper's usage export.
 *
 * `from` is required, unlike the history export where an absent range means
 * "everything". A period is what a bookkeeper works in, and a usage document
 * with no stated period is not one.
 */
export function useExportUsage() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (range: { from: string; to?: string }) =>
      apiFetch<{ export_id: string; already_building: boolean }>(
        "/v1/exports/usage",
        { method: "POST", companyId, body: range },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [companyId, "exports"] });
    },
  });
}
