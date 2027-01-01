import { describe, expect, it } from "vitest";

import { withBuiltPageCaching } from "./built-page-cache";

const answer = (headers: Record<string, string>) => new Response("body", { headers });
const cacheOf = (headers: Record<string, string>) =>
  withBuiltPageCaching(answer(headers)).headers.get("cache-control");

describe("pages built ahead of time", () => {
  it("never lets a page from the files be shown from an old copy for weeks", () => {
    expect(
      cacheOf({
        "x-opennext-cache": "HIT",
        "content-type": "text/html; charset=utf-8",
        "cache-control": "s-maxage=31536000, stale-while-revalidate=2592000",
      }),
    ).toBe("s-maxage=31536000");
  });

  it("keeps the website's own rule from next.config.ts", () => {
    const rule = "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400";
    expect(
      cacheOf({ "x-opennext-cache": "HIT", "content-type": "text/html", "cache-control": rule }),
    ).toBe(rule);
  });

  it("lets nothing keep a page's data, which shares the page's address", async () => {
    const data = withBuiltPageCaching(
      answer({
        "x-opennext-cache": "HIT",
        "content-type": "text/x-component",
        "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
        "set-cookie": "session=fresh",
      }),
    );
    expect(data.headers.get("cache-control")).toBe("private, no-store");
    expect(data.headers.get("set-cookie")).toBe("session=fresh");
    await expect(data.text()).resolves.toBe("body");
  });

  it("leaves every answer the Worker made itself alone", () => {
    const made = answer({ "content-type": "text/x-component", "cache-control": "no-store" });
    expect(withBuiltPageCaching(made)).toBe(made);
  });
});
