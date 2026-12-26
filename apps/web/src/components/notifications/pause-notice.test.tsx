/**
 * #343 — "your notifications are paused", said to the crew.
 *
 * At the workspace's daily ceiling, alerts stop reaching every member while an
 * email goes to the owner alone. A tech's phone simply goes quiet, and the
 * reasonable inference from that side is that the business had a slow
 * afternoon. It is the same failure shape as #342 (a spam thread absorbing
 * messages) and #306 (a count that stopped at the page size): the product
 * stops reporting and says nothing about it.
 *
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { AlertPause } from "@/lib/api/types";

// The notice lives in its own file rather than inside the bell. Its panel sits
// behind a Radix popover trigger and renders nothing at all in a server pass,
// so a test routed through the bell would have asserted against an empty
// string and passed for the wrong reason — and the bell's module graph reaches
// the API client, which validates public env on import.
import { isAlertsPaused, NotificationPauseNotice } from "./pause-notice";

function paused(overrides: Partial<AlertPause> = {}): AlertPause {
  return {
    email_paused: true,
    push_paused: false,
    // Far enough out that the relative rendering is stable whenever this runs.
    resets_at: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

function render(pause: AlertPause): string {
  return renderToStaticMarkup(<NotificationPauseNotice pause={pause} />);
}

describe(isAlertsPaused, () => {
  it("is not so on an ordinary day, or when an older server doesn't say", () => {
    expect(isAlertsPaused(paused({ email_paused: false }))).toBe(false);
    expect(isAlertsPaused(undefined)).toBe(false);
  });

  it("is so when either way of telling people is used up", () => {
    expect(isAlertsPaused(paused())).toBe(true);
    expect(isAlertsPaused(paused({ email_paused: false, push_paused: true }))).toBe(true);
  });
});

describe("the notification pause notice (#343)", () => {
  it("speaks only of emails while push still arrives", () => {
    const html = render(paused());
    expect(html).toContain("a lot of email alerts today, so the emails stop until");
  });

  it("says the rest waits here once push is used up, with or without email", () => {
    for (const email_paused of [true, false]) {
      const html = render(paused({ email_paused, push_paused: true }));
      expect(html).toContain("a lot of alerts today, so the rest wait here until");
      expect(html).not.toContain("email");
    }
  });
});
