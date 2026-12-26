import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { completeEnv, stubFetch } from "../test/support";
import { calendarFeedRoutes } from "./calendar-feed";

const app = new Hono<AppEnv>().route("/", calendarFeedRoutes);

afterEach(() => {
  vi.unstubAllGlobals();
});

function fetchFeed(token: string, limit = vi.fn(async () => ({ success: true }))) {
  return app.request(
    `/calendar/${token}/schedule.ics`,
    { headers: { "CF-Connecting-IP": "2001:db8:1:2::9" } },
    { ...completeEnv(), CALENDAR_FEED_RATE_LIMITER: { limit } },
  );
}

describe("GET /calendar/:token/schedule.ics", () => {
  it("asks a busy connection to come back, before reading the database", async () => {
    stubFetch();
    const limit = vi.fn(async () => ({ success: false }));
    const res = await fetchFeed("a".repeat(43), limit);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: "calendar-feed:2001:db8:1:2::/64" });
  });

  it.each([19, 65])("refuses a %i-character token without reading the database", async (length) => {
    stubFetch();
    expect((await fetchFeed("a".repeat(length))).status).toBe(404);
  });
});
