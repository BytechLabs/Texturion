/**
 * #129 Calls feature — the /calls data hook. GET /v1/calls is
 * cursor-paginated on (started_at, id); the server applies the #106
 * number-access deny list, so this hook never filters client-side. Pure
 * display helpers live in lib/format/call.ts (no client import chain).
 *
 * D43: the cell bridge + verification hooks are DELETED — the browser is
 * the phone (softphone provider); these hooks are the data plane only.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { keys } from "./keys";
import { nextCursorParam } from "./pagination";
import type { Call, CallDetail, Page } from "./types";

export type CallOutcomeFilter = "missed" | "answered" | "voicemail";

type CallPages = InfiniteData<Page<Call>, string | undefined>;

function isCallPages(data: unknown): data is CallPages {
  return (
    typeof data === "object" &&
    data !== null &&
    Array.isArray((data as { pages?: unknown }).pages)
  );
}

/** The cached All list narrowed by outcome as the server does, or nothing when older pages may hold the matches. */
export function outcomePlaceholder(
  queryClient: QueryClient,
  companyId: string,
  outcome: CallOutcomeFilter,
  reason = "any",
  contactId = "any",
  lineId?: string,
): CallPages | undefined {
  const all = queryClient.getQueryData<CallPages>(
    keys.calls(companyId, "all", reason, contactId, lineId),
  );
  if (!isCallPages(all)) return undefined;
  const rows = all.pages
    .flatMap((page) => page.data)
    .filter((call) => call.outcome === outcome);
  const complete = all.pages[all.pages.length - 1]?.next_cursor == null;
  if (rows.length === 0 && !complete) return undefined;
  // One page with no cursor: "Load more" waits for the real list.
  return { pages: [{ data: rows, next_cursor: null }], pageParams: [undefined] };
}

/** The list row the user just clicked, as a detail the page can paint from. */
export function cachedCallDetail(
  queryClient: QueryClient,
  companyId: string,
  sessionId: string,
): CallDetail | undefined {
  for (const [, data] of queryClient.getQueriesData({
    queryKey: [companyId, "calls"],
  })) {
    if (!isCallPages(data)) continue;
    for (const page of data.pages) {
      const call = page.data?.find((row) => row.call_session_id === sessionId);
      if (call) {
        return {
          ...call,
          ended_at: null,
          has_voicemail: (call.voicemail_seconds ?? 0) > 0,
          voicemail_transcript_attempted_at: null,
        };
      }
    }
  }
  return undefined;
}

/** #725: calls per reason over the last `days`, for settings (settings.manage). */
export function useCallEffects(enabled: boolean) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.callEffects(companyId),
    queryFn: () =>
      apiFetch<{ days: number; counts: Record<string, number> }>("/v1/calls/effects", {
        companyId,
      }),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useCalls(
  outcome?: CallOutcomeFilter,
  reason?: string,
  contactId?: string,
  lineId?: string,
) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useInfiniteQuery({
    queryKey: keys.calls(companyId, outcome ?? "all", reason ?? "any", contactId ?? "any", lineId),
    queryFn: ({ pageParam, signal }) =>
      apiFetch<Page<Call>>("/v1/calls", {
        companyId,
        signal,
        searchParams: { cursor: pageParam, outcome, reason, contact_id: contactId, phone_number_id: lineId },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextCursorParam,
    // Not the previous filter's rows: those would put answered calls under Missed.
    placeholderData: outcome
      ? () => outcomePlaceholder(queryClient, companyId, outcome, reason, contactId, lineId)
      : undefined,
  });
}

/**
 * #205: one contact's call history — GET /v1/calls?contact_id=<uuid>. The
 * server composes the contact filter with the #106 number-access deny list
 * and the same (started_at, id) keyset cursor, so this hook never filters
 * client-side either. Keyed under the [companyId, "calls"] prefix so the
 * realtime call-change invalidation refreshes it exactly like the /calls log.
 */
/**
 * #336: one call, by its session id — the permalink's data.
 *
 * Keyed under the [companyId, "calls"] prefix like the log and the per-contact
 * history, so the realtime call-change invalidation refreshes an open detail
 * page exactly as it refreshes the list behind it.
 */
export function useCall(sessionId: string | null) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useQuery<CallDetail>({
    queryKey: [companyId, "calls", "detail", sessionId] as const,
    enabled: sessionId !== null,
    queryFn: ({ signal }) =>
      apiFetch<CallDetail>(`/v1/calls/${encodeURIComponent(sessionId ?? "")}`, {
        companyId,
        signal,
      }),
    placeholderData: () => (sessionId === null ? undefined : cachedCallDetail(queryClient, companyId, sessionId)),
  });
}

/** D43 (#135): what the softphone needs to place a browser call — the number
 *  to present, the number to dial, and the leg tag Telnyx echoes on webhooks. */
export interface BrowserCallAuth {
  from: string;
  to: string;
  client_state: string;
  /** #211 outbound parity: the server-minted, nonce-bound call session id (S),
   *  echoed verbatim inside client_state part-4 and returned here so the client
   *  seeds sessionId at placement instead of waiting on the SDK's telnyx session
   *  id. Nullable for old-server tolerance (a pre-#211 worker, or a call the
   *  server left on the 3-part legacy tag); its absence is never an error. */
  call_session_id?: string;
}

/**
 * D43: authorize a browser-placed call. The server runs the outbound gates +
 * line-busy guard and returns the origination parameters; the softphone then
 * dials via the WebRTC SDK. Never dials server-side.
 */
/** A browser call can start from a thread, a contact (no thread yet), or a raw
 *  number (the dialer). Exactly one origin is set; phone_number_id optionally
 *  picks the caller-ID number when the company owns several. */
export interface BrowserCallRequest {
  contact_phone_e164?: string;
  conversation_id?: string;
  contact_id?: string;
  to?: string;
  phone_number_id?: string;
}

export function useAuthorizeBrowserCall() {
  const companyId = useCompanyId();
  return useMutation({
    mutationFn: (request: BrowserCallRequest) =>
      apiFetch<BrowserCallAuth>("/v1/calls/browser", {
        companyId,
        method: "POST",
        body: request,
      }),
  });
}

/** D43: mint a short-lived WebRTC login token for this member's softphone. */
export function useWebrtcToken() {
  const companyId = useCompanyId();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ token: string; sip_username: string; expires_in_hours: number }>(
        "/v1/webrtc/token",
        { companyId, method: "POST", body: {} },
      ),
  });
}

/**
 * D43: resolve a member RING leg's call_control_id to the CUSTOMER inbound
 * session id. An answered inbound call's SDK session is the ring leg's own
 * session (the engine Dials without link_to), not the customer session the
 * calls row + all live-call ops key on — the softphone resolves it here.
 */
export function useResolveLiveSession() {
  const companyId = useCompanyId();
  return useMutation({
    mutationFn: (legCcid: string) =>
      apiFetch<{ call_session_id: string }>(
        `/v1/calls/live/by-leg/${encodeURIComponent(legCcid)}`,
        { companyId },
      ),
  });
}

/**
 * D43 push-to-wake (#135): after opening the app from an incoming-call push,
 * ask the server to (re-)ring this member's now-awake browser for the still-live
 * call, so the ringing call surfaces and can be answered.
 *
 * #170 CALLS-V3 §8.5.2/§6: v3 clients ALWAYS send `no_local_leg: true` — the
 * §10.1.3 rule makes calling ring-me at all the attestation "no live leg is
 * presenting this session on this device", which is what licenses the server
 * to dial a fresh leg. The ONE call site (CallsView's push-tap effect) guards
 * that rule before firing. Response fields are additive (§8.3) and currently
 * unread; the old "not ringing anymore" 409 is now a 200 `{rang:false}`.
 */
export function useRingMe() {
  const companyId = useCompanyId();
  return useMutation({
    mutationFn: ({ sessionId, transferId }: { sessionId: string; transferId: string | null }) => {
      const action = transferId ? "transfer/ring-me" : "ring-me";
      return apiFetch<{ ok: boolean; rang?: boolean; state?: string; reason?: string }>(
        `/v1/calls/live/${encodeURIComponent(sessionId)}/${action}`,
        { companyId, method: "POST", body: { no_local_leg: true, ...(transferId ? { transfer_id: transferId } : {}) } },
      );
    },
  });
}

/** What the server says a call is doing, such as "answered" or "ended_missed". */
export async function readCallState(companyId: string, sessionId: string): Promise<string> {
  const call = await apiFetch<{ state: string }>(
    `/v1/calls/live/${encodeURIComponent(sessionId)}/state`,
    { companyId },
  );
  return call.state;
}

export async function declineIncomingCall(companyId: string, sessionId: string) {
  await apiFetch(
    `/v1/calls/live/${encodeURIComponent(sessionId)}/decline`,
    { companyId, method: "POST" },
  );
}

/** D43 phase 3: the live call's server-side facts (notes link). */
export function useLiveCall(sessionId: string | null) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: [companyId, "calls", "live", sessionId] as const,
    queryFn: () =>
      apiFetch<{ conversation_id: string | null; caller_e164: string | null }>(
        `/v1/calls/live/${encodeURIComponent(sessionId ?? "")}`,
        { companyId },
      ),
    enabled: sessionId !== null,
    // The conversation link appears once answer-time threading lands — a
    // couple of quick retries beat a dead "Open conversation" affordance.
    retry: 2,
    // #516: `retry` only covers a FAILED read. The read that succeeds and
    // reports `conversation_id: null` is the common case right after answer —
    // threading lands a beat later — and it used to end the story: the query
    // was fresh for 30s, nothing refetched it, and the Messages button stayed
    // missing for the rest of the call. So poll while the answer is still
    // pending, 4 reads at 1.2s, which is the same window InCallScreen.kt and
    // InCallView.swift already gave it. Both phones had this; the web client
    // never did.
    refetchInterval: (query) =>
      query.state.data?.conversation_id != null ||
      query.state.dataUpdateCount >= LIVE_NOTE_LOOKUP_ATTEMPTS
        ? false
        : LIVE_NOTE_LOOKUP_INTERVAL_MS,
    staleTime: 30_000,
  });
}

/**
 * #516 — how long the notes link is allowed to be "still coming".
 *
 * Exported because two things need the SAME window and must not drift: this
 * hook, which stops polling when it elapses, and the call bar, which stops
 * saying "Finding…" when it elapses. A button that promises to keep looking
 * after the lookup gave up is the failure this pair exists to prevent — it is
 * the same lie as the missing button, just more patient.
 *
 * The values match InCallScreen.kt and InCallView.swift, which both do four
 * reads 1.2s apart.
 */
export const LIVE_NOTE_LOOKUP_ATTEMPTS = 4;
export const LIVE_NOTE_LOOKUP_INTERVAL_MS = 1200;

/** D43 phase 3: who can take this call (credentialed, #106-cleared, busy flag). */
export function useTransferTargets(sessionId: string | null, enabled: boolean) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: [companyId, "calls", "targets", sessionId] as const,
    queryFn: () =>
      apiFetch<{ targets: { user_id: string; busy: boolean; has_push_channel?: boolean }[] }>(
        `/v1/calls/live/${encodeURIComponent(sessionId ?? "")}/targets`,
        { companyId },
      ),
    enabled: enabled && sessionId !== null,
    staleTime: 10_000,
  });
}

/** D43 phase 3: blind transfer — the customer re-rings at the target. */
export function useTransferCall() {
  const companyId = useCompanyId();
  return useMutation({
    mutationFn: (input: { sessionId: string; targetUserId: string }) =>
      apiFetch<{ status: string }>(
        `/v1/calls/live/${encodeURIComponent(input.sessionId)}/transfer`,
        {
          companyId,
          method: "POST",
          body: { target_user_id: input.targetUserId },
        },
      ),
  });
}

export function requestConsult(companyId: string, sessionId: string, targetUserId: string) {
  return apiFetch<{ status: string }>(`/v1/calls/live/${encodeURIComponent(sessionId)}/consult`, {
    companyId, method: "POST", body: { target_user_id: targetUserId },
  });
}

export function settleConsult(companyId: string, sessionId: string, action: "complete" | "cancel") {
  return apiFetch<{ status: string }>(`/v1/calls/live/${encodeURIComponent(sessionId)}/consult/${action}`, {
    companyId, method: "POST",
  });
}

/**
 * D43: fetch a voicemail's signed playback URL on demand (the player mounts
 * it into an <audio>). Signed for an hour; the query cache mirrors that.
 * Keyed outside the [companyId] prefix that call.updated invalidates, since a fresh URL restarts an open player.
 */
export function useVoicemailUrl(callSessionId: string, enabled: boolean) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: ["voicemail-url", companyId, callSessionId] as const,
    queryFn: () =>
      apiFetch<{
        url: string;
        seconds: number;
        // Filled in on first open for a recording that never got words.
        transcript: string | null;
      }>(
        `/v1/calls/${encodeURIComponent(callSessionId)}/voicemail`,
        { companyId },
      ),
    enabled,
    staleTime: 50 * 60_000, // just under the URL's 60-min signature
    // As long as it is trusted, so reopening the player inside the hour reuses it.
    gcTime: 50 * 60_000,
    retry: false,
  });
}
