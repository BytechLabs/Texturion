import { describe, expect, it, vi } from "vitest";

import { APP_LINKS, appLink, appLinkBase } from "./site";

/**
 * #115: app links must be absolute when the marketing/app host split is
 * active, or the Next router RSC-prefetches /signup and /login on loonext.com,
 * follows the cross-host 30x, and fails CORS on every marketing page.
 */
describe(appLinkBase, () => {
  it("returns the origin when the app origin is configured", () => {
    expect(appLinkBase("https://app.loonext.com")).toBe(
      "https://app.loonext.com",
    );
  });

  it("normalizes a trailing slash / path to the bare origin", () => {
    expect(appLinkBase("https://app.loonext.com/")).toBe(
      "https://app.loonext.com",
    );
    expect(appLinkBase("https://app.loonext.com/base")).toBe(
      "https://app.loonext.com",
    );
  });

  it("returns empty (relative links) when unset — dev, CI, previews", () => {
    expect(appLinkBase(undefined)).toBe("");
    expect(appLinkBase("")).toBe("");
  });

  it("returns empty on a malformed origin instead of breaking the nav", () => {
    expect(appLinkBase("not a url")).toBe("");
  });
});

describe("public links from the account form", () => {
  it.each(["", "https://app.loonext.com"])("uses the matching public page with app origin %s", async (origin) => {
    vi.stubEnv("NEXT_PUBLIC_APP_ORIGIN", origin);
    vi.resetModules();
    try {
      const { siteFromApp, SITE_URL } = await import("./site");
      const site = origin ? SITE_URL : "";
      expect(siteFromApp("/", "en")).toBe(site || "/");
      expect(siteFromApp("/", "fr-CA")).toBe(`${site}/fr`);
      expect(siteFromApp("/contact", "en")).toBe(`${site}/contact`);
      expect(siteFromApp("/contact", "fr-CA")).toBe(`${site}/fr/contact`);
      expect(siteFromApp("/legal/terms", "fr-CA")).toBe(`${site}/fr/conditions-utilisation`);
      expect(siteFromApp("/legal/aup", "fr-CA")).toBe(`${site}/fr/utilisation-acceptable`);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe("Application links", () => {
  it("carries the French locale alongside the checkout intent", () => {
    expect(appLink("/signup?plan=pro", "fr-CA")).toBe("/signup?plan=pro&lang=fr-CA");
    expect(appLink("https://app.loonext.com/login", "fr-CA"))
      .toBe("https://app.loonext.com/login?lang=fr-CA");
    expect(appLink("/signup?plan=pro", "en")).toBe("/signup?plan=pro");
  });

  it("always ends with the app paths, absolute or relative", () => {
    expect(APP_LINKS.login.endsWith("/login")).toBe(true);
    expect(APP_LINKS.signup.endsWith("/signup")).toBe(true);
  });
});
