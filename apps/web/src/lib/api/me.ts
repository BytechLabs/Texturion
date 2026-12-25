import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import type { Locale } from "@loonext/shared";

import { apiFetch } from "./client";
import { ApiError } from "./error";
import { keys } from "./keys";
import type { CompanyView, Me } from "./types";

/** GET /v1/me — profile + memberships. Company-exempt (no X-Company-Id). */
export function fetchMe(): Promise<Me> {
  return apiFetch<Me>("/v1/me");
}

/**
 * PATCH /v1/me — set your own display name (#112). Company-exempt: the invite
 * flow collects the name BEFORE the caller belongs to any workspace.
 */
export function useUpdateDisplayName() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (display_name: string) =>
      apiFetch<{ display_name: string }>("/v1/me", {
        method: "PATCH",
        body: { display_name },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.me });
    },
  });
}

/** PATCH /v1/me: the language this person reads the app in. Null follows the browser. */
export function useUpdateLocale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (locale: Locale | null) =>
      apiFetch<{ locale: Locale | null }>("/v1/me", { method: "PATCH", body: { locale } }),
    // Every screen changes language at once, so it changes before the server answers.
    onMutate: async (locale) => {
      await queryClient.cancelQueries({ queryKey: keys.me });
      const before = queryClient.getQueriesData<Me>({ queryKey: keys.me });
      queryClient.setQueriesData<Me>({ queryKey: keys.me }, (me) => me && { ...me, locale });
      return before;
    },
    onError: (_error, _locale, before) => {
      for (const [key, me] of before ?? []) queryClient.setQueryData(key, me);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.me }),
  });
}

/**
 * GET /v1/me with the optional X-Company-Id hydration: the response embeds
 * the active company view (subscription, numbers, registration) so the shell
 * hydrates in one round trip (routes/me.ts).
 */
export function fetchMeWithCompany(companyId: string): Promise<Me> {
  return apiFetch<Me>("/v1/me", { companyId });
}

/**
 * Seed the company cache from /v1/me. AAL1 omits the embedded company so
 * /v1/company can report the MFA challenge.
 */
export function meCompanyQueryOptions(
  queryClient: QueryClient,
  companyId: string,
) {
  return queryOptions({
    queryKey: ["me", "company", companyId] as const,
    queryFn: async () => {
      const startedAt = Date.now();
      const me = await fetchMeWithCompany(companyId);
      if (me.company) {
        const current = queryClient.getQueryState(keys.company(companyId));
        // A settings save that landed while this was in flight is newer.
        if (!current || current.dataUpdatedAt <= startedAt) {
          queryClient.setQueryData<CompanyView>(
            keys.company(companyId),
            me.company,
          );
        }
      }
      return me;
    },
    staleTime: 60_000,
  });
}

/**
 * GET /v1/me. `enabled` gates the fetch on the Supabase session being resolved
 * (default true for callers inside the shell, where it always is): right after
 * an OAuth redirect the browser client hydrates the session a beat after mount,
 * so firing before then sends a tokenless request that 401s (the CompanyProvider
 * "couldn't load your workspace" flash). CompanyProvider passes its session-ready
 * flag so the first call always carries a token.
 * Signed-in gates also scope the cache to the current user.
 */
export function useMe(enabled = true, userId?: string) {
  return useQuery({
    queryKey: userId ? [...keys.me, "user", userId] : keys.me,
    queryFn: async () => {
      const me = await fetchMe();
      if (userId && me.user_id !== userId) {
        throw new Error("authenticated_user_mismatch");
      }
      return me;
    },
    staleTime: 5 * 60_000,
    enabled,
    // The first /me after a brand-new signup can hit a cold api Worker isolate
    // that briefly returns a CORS-less runtime error (a raw fetch TypeError,
    // not an ApiError) or a transient 5xx; the isolate warms server-side over
    // ~60-90s, which a manual refresh can't hurry. Ride through it with backoff
    // instead of dead-ending after the global 2 retries and forcing the user to
    // refresh by hand. Auth/permission failures (non-retryable ApiError) still
    // fail fast — a second attempt can't succeed.
    retry: (failureCount, error) => {
      if (error instanceof ApiError && !error.retryable) return false;
      return failureCount < 8;
    },
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 15_000),
  });
}
