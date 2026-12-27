"use client";

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { useRef } from "react";

import { ServiceWorkerRegistrar } from "@/components/notifications/service-worker-registrar";
import { PointerFocus } from "@/components/ui/pointer-focus";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api/error";
import { isNetworkError, reportClientError } from "@/lib/observability/errors";

/**
 * A client-side failure worth reporting to PostHog (D146): an unexpected server
 * 5xx, or a genuine unexpected exception. Expected 4xx (auth, conflict,
 * validation, not-found) are normal UX, and transient network drops are the
 * device's connectivity; both stay out of error tracking.
 */
function isReportable(error: unknown): boolean {
  if (error instanceof ApiError) return error.status >= 500;
  return !isNetworkError(error);
}

/**
 * One QueryClient per browser tab. Defaults follow G12: realtime keeps data
 * fresh, so queries stay quiet unless explicitly invalidated; auth/permission
 * failures never retry (a second attempt cannot succeed).
 */
function makeQueryClient(): QueryClient {
  return new QueryClient({
    // Surface unexpected query/mutation failures to PostHog so a client 5xx or a
    // blocked/CORS request is observable, not just swallowed by a toast.
    queryCache: new QueryCache({
      onError: (error) => {
        if (isReportable(error)) reportClientError(error, { source: "query" });
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (isReportable(error)) {
          reportClientError(error, { source: "mutation" });
        }
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // A revisit paints from cache and revalidates behind it.
        gcTime: 30 * 60_000,
        refetchOnWindowFocus: false,
        // Realtime's online handler and gap backfill decide what a drop missed.
        refetchOnReconnect: false,
        retry: (failureCount, error) => {
          if (error instanceof ApiError && !error.retryable) return false;
          return failureCount < 2;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}

/**
 * The signed-in-product provider stack: TanStack Query, tooltips, toasts, and
 * the service-worker registrar. Mounted only by the app-facing route groups
 * ((app), (auth), onboarding, dashboard) — never by the (marketing) group, so
 * public pages ship none of this client weight above the fold (BLUEPRINT §11.4).
 *
 * ThemeProvider is deliberately NOT here: it stays global in the root layout so
 * dark mode works on marketing pages too (the dark band, the theme toggle).
 */
export function AppProviders({
  children,
  showToaster = true,
}: {
  children: React.ReactNode;
  showToaster?: boolean;
}) {
  const queryClient = useRef<QueryClient | null>(null);
  queryClient.current ??= makeQueryClient();

  return (
    <QueryClientProvider client={queryClient.current}>
      <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
      {/* Sonner, quiet, bottom-left (G9/G12) — only for async outcomes not
          visible in place. */}
      {showToaster && <Toaster position="bottom-left" />}
      {/* /sw.js registration (G9: push + offline shell). Render-null and
          prompt-free — permission requests stay in settings (G8). PWA is an
          app concern; marketing pages don't register a worker. */}
      <ServiceWorkerRegistrar />
      <PointerFocus />
    </QueryClientProvider>
  );
}
