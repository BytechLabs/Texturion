/**
 * Which scripts a page may run.
 *
 * Every script in a page carries a value made for that one response, and the
 * browser runs only those and whatever they load themselves. Most pages are
 * built ahead of time, so the value can't be part of the build: worker.mjs, the
 * Worker's entry, writes it into the HTML on its way out together with the
 * header that names it. The two can't come apart, because nothing else sends
 * the header. `next start` and `next dev` send none.
 *
 * On the product, where the session cookie lives, the browser enforces it. The
 * marketing site only reports: its HTML sits in a shared cache with the value
 * in it, and the tags its tag manager loads change outside this repository.
 * Reports from both go to PostHog's CSP endpoint (D147), sampled.
 *
 * To stop enforcing without a release, set the Worker variable `SCRIPT_POLICY`
 * to `report-only` in the Cloudflare dashboard. The next deploy clears it.
 */
import { isAppSurfacePath } from "@/lib/app-surface";

import { REPORT_GROUP } from "./security-headers";

/** 128 random bits in base64. */
export function createNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/**
 * - `'strict-dynamic'` lets a script the page trusts load more: Next's chunks,
 *   Turnstile, PostHog and the tag manager's own tags.
 * - `'self'` and the Turnstile host are for browsers that don't know
 *   `'strict-dynamic'`. All the others ignore both.
 * - `worker-src` falls back to `script-src` when it is absent, which would
 *   refuse the service worker that brings notifications.
 */
function scriptPolicy(nonce: string, endpoints: string | null): string {
  const directives = [
    `script-src 'self' https://challenges.cloudflare.com 'nonce-${nonce}' 'strict-dynamic'`,
    "worker-src 'self'",
  ];
  const reportUri = /^posthog="([^"]+)"$/.exec(endpoints ?? "")?.[1];
  // Safari and older Chrome read only the first of these, the rest the second.
  if (reportUri) directives.push(`report-uri ${reportUri}`, `report-to ${REPORT_GROUP}`);
  return directives.join("; ");
}

/**
 * The page's response with the policy on it, and the value its scripts need.
 * Null leaves the response alone: it is no page, or it brings its own policy.
 */
export function withScriptPolicy(
  request: Request,
  response: Response,
  mode: string | undefined,
): { response: Response; nonce: string } | null {
  const own = response.headers.get("Content-Security-Policy") ?? "";
  if (
    response.body === null ||
    !/^text\/html\b/i.test(response.headers.get("Content-Type") ?? "") ||
    own.includes("script-src")
  ) {
    return null;
  }

  const nonce = createNonce();
  const headers = new Headers(response.headers);
  const enforced = isAppSurfacePath(new URL(request.url).pathname) && mode !== "report-only";
  headers.append(
    enforced ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only",
    scriptPolicy(nonce, headers.get("Reporting-Endpoints")),
  );
  // A browser asking whether its copy is still good would be told yes, and
  // could keep that copy's scripts beside a newer header.
  headers.delete("ETag");
  headers.delete("Last-Modified");
  return {
    nonce,
    response: new Response(response.body, {
      headers,
      status: response.status,
      statusText: response.statusText,
    }),
  };
}
