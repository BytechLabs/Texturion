// @vitest-environment happy-dom
/**
 * The first thing the Allow page runs: what it was handed leaves the address
 * before analytics or the router can read it, and is handed to the page once.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { arrivalTaken, takeArrivalOffTheAddress } from "./arrival";

const TICKET = `1.${"a".repeat(40)}.${"b".repeat(43)}`;

/**
 * The real posthog-js, as in lib/analytics/posthog-landing.test.ts: it writes
 * the address it starts on into localStorage. Nothing reaches the network.
 */
vi.mock(import("@/lib/perf/after-lcp-and-load"), () => ({ whenPageSettles: () => Promise.resolve() }));

function stubTransports() {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 200 }))));
  vi.stubGlobal(
    "XMLHttpRequest",
    class {
      open = vi.fn();
      setRequestHeader = vi.fn();
      send = vi.fn();
    },
  );
  Object.defineProperty(navigator, "sendBeacon", { value: () => true, configurable: true });
  // The SDK drops events from what it takes for a bot, and writes its first touch with its first event.
  Object.defineProperty(navigator, "webdriver", { value: false, configurable: true });
  Object.defineProperty(navigator, "userAgent", {
    value:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    configurable: true,
  });
}

/** Everything a page can write down and find again later. */
const writtenDown = () =>
  [
    ...Object.entries(localStorage).map(([name, value]) => `${name}=${String(value)}`),
    ...Object.entries(sessionStorage).map(([name, value]) => `${name}=${String(value)}`),
    document.cookie,
  ].join("\n");

afterEach(() => {
  arrivalTaken();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  localStorage.clear();
  sessionStorage.clear();
});

describe("what the Allow page is handed", () => {
  it("is read and gone from the address in one step, in the same history entry", () => {
    history.replaceState({ kept: true }, "", `/connect#ticket=${TICKET}`);
    const entries = history.length;
    takeArrivalOffTheAddress();
    expect(location.pathname + location.search + location.hash).toBe("/connect");
    expect(history).toHaveLength(entries);
    expect(arrivalTaken()).toEqual({ arrival: { ticket: TICKET } });
  });

  it("is handed over once", () => {
    history.replaceState(null, "", `/connect#ticket=${TICKET}`);
    takeArrivalOffTheAddress();
    expect(arrivalTaken()).not.toBeNull();
    expect(arrivalTaken()).toBeNull();
  });

  it("takes a problem's word and anything else off the address too", () => {
    history.replaceState(null, "", "/connect?problem=wait&app=Your%20Bank");
    takeArrivalOffTheAddress();
    expect(location.search).toBe("");
    expect(arrivalTaken()).toEqual({ arrival: { problem: "wait" } });

    history.replaceState(null, "", "/connect");
    takeArrivalOffTheAddress();
    expect(arrivalTaken()).toEqual({ arrival: null });
  });

  it.each(["/login", "/connect/more", "/connecting", "/"])("is nothing of this page's on %s, whose address it leaves alone", (path) => {
    history.replaceState(null, "", `${path}?next=%2Fconnect#top`);
    takeArrivalOffTheAddress();
    expect(location.pathname + location.search + location.hash).toBe(`${path}?next=%2Fconnect#top`);
    expect(arrivalTaken()).toBeNull();
  });
});

describe("the page as it starts, with analytics on", () => {
  it("writes the ticket down nowhere: it is off the address before analytics reads where it started", async () => {
    stubTransports();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcdefghijkl.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_0123456789abcdef");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.loonext.com");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_placeholder_not_a_project");
    history.replaceState(null, "", `/connect?ticket=${TICKET}#ticket=${TICKET}`);

    // The browser's own first file, which starts analytics.
    await import("@/instrumentation-client");
    const { initPostHog } = await import("@/lib/analytics/posthog");
    const posthog = await initPostHog();
    expect(posthog).not.toBeNull();
    posthog!.capture("$pageview");

    // The SDK did write down where this visit started, so the check below is not an empty one.
    expect(writtenDown()).toContain('"$initial_person_info":{"r":"$direct","u":"http://localhost:3000/connect"}');
    expect(writtenDown()).not.toContain(TICKET);
    expect(JSON.stringify(posthog!.persistence!.props)).not.toContain(TICKET);
    expect(JSON.stringify(posthog!.sessionPropsManager!.getSessionProps())).not.toContain(TICKET);
  });
});
