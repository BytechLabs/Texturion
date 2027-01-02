/**
 * What stands around the Allow page: the one prompt for a code, since a press
 * on Allow can ask for one, and nothing that lets a search engine list the page.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SECURITY_HEADERS } from "@/lib/observability/security-headers";

const layout = readFileSync(join(import.meta.dirname, "layout.tsx"), "utf8");

describe("around the Allow page", () => {
  it("can ask for the code a press needs", () => {
    expect(layout).toContain("<ProofPrompt />");
  });

  it("is kept out of search results", () => {
    expect(layout).toContain("robots: { index: false, follow: false }");
  });

  it("can be put in no frame of any site, and tells no other site where somebody came from", () => {
    // The one rule in next.config.ts that sends these headers, and the two paths it leaves out.
    const config = readFileSync(join(import.meta.dirname, "../../../next.config.ts"), "utf8");
    const everyPath = /source: "\/(?<rest>\(\(\?!\(\?:[a-z|-]+\)\$\)\.\*\))",\n\s+headers: \[\.\.\.SECURITY_HEADERS,/.exec(config)?.groups?.rest;
    expect(everyPath).toBe("((?!(?:widget-preview|widget-challenge)$).*)");
    expect(new RegExp(`^${everyPath}$`).test("connect")).toBe(true);

    const sent = new Map(SECURITY_HEADERS.map(({ key, value }) => [key, value]));
    expect(sent.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(sent.get("X-Frame-Options")).toBe("DENY");
    expect(sent.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });
});
