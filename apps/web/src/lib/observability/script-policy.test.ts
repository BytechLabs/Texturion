import { describe, expect, it } from "vitest";

import { createNonce, withScriptPolicy } from "./script-policy";
import { reportingEndpoints, SECURITY_HEADERS } from "./security-headers";

const ENFORCED = "Content-Security-Policy";
const REPORTED = "Content-Security-Policy-Report-Only";

function answer(
  path: string,
  { headers, mode, body = "<html></html>", status = 200 }: {
    headers?: Record<string, string>;
    mode?: string;
    body?: string | null;
    status?: number;
  } = {},
) {
  return withScriptPolicy(
    new Request(`https://app.loonext.test${path}`),
    new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8", ...headers } }),
    mode,
  );
}

describe("the script policy", () => {
  it.each(["/login", "/inbox/25e4f67a", "/settings/billing", "/onboarding/plan", "/auth/switch-account", "/native-captcha"])(
    "is enforced on the product: %s",
    (path) => {
      const page = answer(path)!;
      const policy = page.response.headers.get(ENFORCED)!;
      expect(policy).toContain(`'nonce-${page.nonce}' 'strict-dynamic'`);
      // The service worker brings notifications.
      expect(policy).toContain("worker-src 'self'");
      expect(policy).not.toMatch(/unsafe-inline|unsafe-eval| https:[;\s]/);
      expect(page.response.headers.has(REPORTED)).toBe(false);
    },
  );

  it.each(["/", "/pricing", "/blog/a-post", "/no-such-page"])("only reports elsewhere: %s", (path) => {
    const { response, nonce } = answer(path)!;
    expect(response.headers.get(REPORTED)).toContain(nonce);
    expect(response.headers.has(ENFORCED)).toBe(false);
  });

  it("only reports everywhere while the switch says so", () => {
    const { response } = answer("/login", { mode: "report-only" })!;
    expect(response.headers.has(REPORTED)).toBe(true);
    expect(response.headers.has(ENFORCED)).toBe(false);
  });

  it("comes on top of the policy every page has", () => {
    const fixed = SECURITY_HEADERS.find(({ key }) => key === ENFORCED)!.value;
    const { response } = answer("/login", { headers: { [ENFORCED]: fixed } })!;
    // A comma separates two policies, and a browser enforces both.
    expect(response.headers.get(ENFORCED)!.split(", ")).toEqual([
      fixed,
      expect.stringContaining("script-src"),
    ]);
  });

  it("reports to PostHog in both spellings, and nowhere without a key", () => {
    const [endpoints] = reportingEndpoints("phc_example");
    const policy = answer("/login", { headers: { [endpoints.key]: endpoints.value } })!
      .response.headers.get(ENFORCED);
    expect(policy).toContain("report-uri https://us.i.posthog.com/report/?token=phc_example&sample_rate=0.1;");
    expect(policy).toContain("report-to posthog");
    expect(reportingEndpoints(undefined)).toEqual([]);
    expect(answer("/login")!.response.headers.get(ENFORCED)).not.toContain("report-");
  });

  it("leaves a page nothing to compare an old copy with", () => {
    const { response } = answer("/for-you", { headers: { ETag: '"a"', "Last-Modified": "x", "X-Frame-Options": "DENY" } })!;
    expect(response.headers.has("ETag")).toBe(false);
    expect(response.headers.has("Last-Modified")).toBe(false);
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it.each([
    ["data", { headers: { "Content-Type": "text/x-component" } }],
    ["an answer with no body", { body: null, status: 304 }],
    ["a page with a script policy of its own", { headers: { [ENFORCED]: "default-src 'none'; script-src 'self'" } }],
  ])("leaves %s alone", (_name, options) => {
    expect(answer("/login", options)).toBeNull();
  });

  it("makes a new value for every response", () => {
    const made = new Set(Array.from({ length: 200 }, createNonce));
    expect(made.size).toBe(200);
    for (const nonce of made) expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});
