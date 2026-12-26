import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";

import { useCompanyId } from "@/lib/company/provider";
import { getAccessToken } from "@/lib/supabase/browser";

import { apiFetch, getApiBaseUrl } from "./client";
import { nextCursorParam } from "./pagination";
import type { AuditEntry, Page } from "./types";

/** The kinds of change the server can filter by, in the order they are offered. */
export const AUDIT_KINDS = [
  "team",
  "customers",
  "deletions",
  "numbers",
  "settings",
  "billing",
] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

export interface AuditLogFilters {
  /** A member's user id, or undefined for everyone. */
  actor?: string;
  kind?: AuditKind;
  /** ISO instants bounding the window. */
  since?: string;
  until?: string;
  /** The language the server writes each line in. */
  lang: string;
}

/**
 * GET /v1/audit-log (#231): the workspace's history of privileged changes.
 * Owner/admin only; the server enforces that, and a member's request 403s.
 */
export function useAuditLog(filters: AuditLogFilters) {
  const companyId = useCompanyId();
  return useInfiniteQuery({
    queryKey: [companyId, "audit-log", filters] as const,
    queryFn: ({ pageParam }) =>
      apiFetch<Page<AuditEntry>>("/v1/audit-log", {
        companyId,
        searchParams: { cursor: pageParam, ...filters },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextCursorParam,
    // A new filter keeps the list, and the button that changed it, until its answer is here.
    placeholderData: keepPreviousData,
  });
}

/** The same rows as a file. Fetched as a blob because a link cannot send the sign-in. */
export async function fetchAuditLogCsv(
  companyId: string,
  filters: AuditLogFilters,
): Promise<Blob> {
  const url = new URL(`${getApiBaseUrl()}/v1/audit-log`);
  url.searchParams.set("format", "csv");
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  const token = await getAccessToken();
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token ?? ""}`, "X-Company-Id": companyId },
  });
  if (!response.ok) throw new Error(`audit log export: ${response.status}`);
  return response.blob();
}
