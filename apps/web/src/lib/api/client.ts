import { publicEnv } from "@/env";
import { readerTranslate } from "@/i18n/reader";
import { leaveEndedSession } from "@/lib/auth/end-session";
import { getAccessToken, renewAccessToken } from "@/lib/supabase/browser";
import { tryFetch } from "@/lib/try/fetch";
import { isTrying } from "@/lib/try/host";

import { createApiClient } from './core';
import { askForProof } from "./proof";

export { type RequestOptions } from './core';
export const apiFetch = createApiClient({
  baseUrl: publicEnv.NEXT_PUBLIC_API_URL,
  getAccessToken,
  renewAccessToken: (refused) => renewAccessToken(refused),
  onSessionEnded: () => void leaveEndedSession(),
  askForProof,
  fetch: isTrying() ? tryFetch : undefined,
  t: readerTranslate,
});

/**
 * The API origin, for the rare caller that needs the raw Response rather than
 * a parsed body — the #231 history CSV export downloads a file, so it cannot
 * go through the JSON client. Trailing slash stripped, exactly as the client
 * does it, so both build the same URLs.
 */
export function getApiBaseUrl(): string {
  return publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
}


