/**
 * Service-worker suite (G9): evaluates the REAL public/sw.js in a VM sandbox
 * with a stubbed worker global, then asserts the push payload → notification
 * mapping (the pure formatter the file factors out), the deep-link
 * normalization, and the notificationclick focus/open behavior. What ships
 * is what's tested — no parallel reimplementation.
 */
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

import { afterEach, describe, expect, it, vi } from "vitest";

const SW_SOURCE = readFileSync(
  new URL("../../../public/sw.js", import.meta.url),
  "utf8",
);

const ORIGIN = "https://app.loonext.com";

/** The worker's timers, looked up per call so vi.useFakeTimers reaches them. */
const WORKER_TIMERS = {
  setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
  clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
};

interface WindowClientStub {
  url: string;
  focused?: boolean;
  focus?: ReturnType<typeof vi.fn>;
  navigate?: ReturnType<typeof vi.fn>;
  postMessage?: ReturnType<typeof vi.fn>;
}

/** A displayed notification the harness can hand back from getNotifications. */
interface NotificationStub {
  tag: string;
  close: ReturnType<typeof vi.fn>;
  title?: string;
  body?: string;
  data?: { kind: string; url: string };
}

function loadServiceWorker(
  clients: WindowClientStub[] = [],
  notifications: NotificationStub[] = [],
  { messageChannel = true }: { messageChannel?: boolean } = {},
) {
  const listeners = new Map<string, (event: unknown) => void>();
  const showNotification = vi.fn(() => Promise.resolve());
  const openWindow = vi.fn(() => Promise.resolve(null));
  const getNotifications = vi.fn((filter?: { tag?: string }) =>
    Promise.resolve(
      notifications.filter((n) => !filter?.tag || n.tag === filter.tag),
    ),
  );
  const pushSubscribe = vi.fn(() =>
    Promise.resolve({
      toJSON: () => ({
        endpoint: "https://push.example.net/renewed",
        keys: { p256dh: "P256DH", auth: "AUTH" },
      }),
    }),
  );

  const self: Record<string, unknown> = {
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    },
    location: { origin: ORIGIN },
    registration: {
      showNotification,
      getNotifications,
      pushManager: { subscribe: pushSubscribe },
    },
    clients: {
      matchAll: vi.fn(() => Promise.resolve(clients)),
      openWindow,
      claim: vi.fn(() => Promise.resolve()),
    },
    skipWaiting: vi.fn(() => Promise.resolve()),
  };

  const sandbox = {
    self,
    console,
    URL,
    ...WORKER_TIMERS,
    ...(messageChannel ? { MessageChannel } : {}),
    Response,
    caches: {
      open: vi.fn(() =>
        Promise.resolve({
          addAll: vi.fn(async () => {}),
          match: vi.fn(async () => undefined),
        }),
      ),
      keys: vi.fn(() => Promise.resolve([])),
      delete: vi.fn(() => Promise.resolve(true)),
    },
    fetch: vi.fn(),
  };
  createContext(sandbox);
  runInContext(SW_SOURCE, sandbox);

  const exposed = (self as { __loonextSw?: Record<string, unknown> }).__loonextSw;
  if (!exposed) throw new Error("sw.js did not expose its test seam");
  return {
    listeners,
    showNotification,
    getNotifications,
    openWindow,
    pushSubscribe,
    formatPushNotification: exposed.formatPushNotification as (
      rawText: string | null,
      origin: string,
    ) => { title: string; options: Record<string, unknown> },
    normalizeNotificationUrl: exposed.normalizeNotificationUrl as (
      rawUrl: unknown,
      origin: string,
    ) => string,
    callEndNotification: exposed.callEndNotification as (
      rawText: string | null,
      origin: string,
    ) => { tag: string; title: string; options: Record<string, unknown> } | null,
    subscriptionSaveBody: exposed.subscriptionSaveBody as (json: unknown) => {
      endpoint: string;
      keys: { p256dh: string; auth: string };
      caps: string[];
    } | null,
  };
}

/** Run a listener with a waitUntil-capturing event and settle its work. */
async function dispatch(
  listeners: Map<string, (event: unknown) => void>,
  type: string,
  event: Record<string, unknown>,
) {
  const pending: Promise<unknown>[] = [];
  const listener = listeners.get(type);
  if (!listener) throw new Error(`no ${type} listener registered`);
  listener({
    ...event,
    waitUntil: (work: Promise<unknown>) => {
      pending.push(work);
    },
  });
  await Promise.all(pending);
}

describe("push payload → notification mapping (SPEC §8 payload)", () => {
  const sw = loadServiceWorker();

  it("maps the server payload to contact name + snippet + thread link", () => {
    // Exact payload shape sent by apps/api/src/notifications/inbound.ts.
    const raw = JSON.stringify({
      title: "Dana Miller",
      body: "Can you come by Tuesday morning instead?",
      url: `${ORIGIN}/conversations/7c9e6679-7425-40de-944b-e07fc1f90ae7`,
    });
    const { title, options } = sw.formatPushNotification(raw, ORIGIN);
    expect(title).toBe("Dana Miller");
    expect(options).toMatchObject({
      body: "Can you come by Tuesday morning instead?",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-72.png",
      renotify: true,
      data: { url: "/inbox/7c9e6679-7425-40de-944b-e07fc1f90ae7" },
    });
    // Same-thread pushes collapse into one notification. A payload with no
    // server tag (an older API) still falls back to the deep link.
    expect(options.tag).toBe(
      "loonext:/inbox/7c9e6679-7425-40de-944b-e07fc1f90ae7",
    );
    // A message is not persistent and does not buzz.
    expect(options.requireInteraction).toBe(false);
    expect(options.vibrate).toBeUndefined();
  });

  it("renders a kind:'call' push as an urgent, persistent, buzzing alert (#135 push-to-wake)", () => {
    // Exact payload shape sent by apps/api/src/notifications/incoming-call.ts.
    const raw = JSON.stringify({
      kind: "call",
      title: "Incoming call",
      body: "+16135551000",
      url: "/calls",
    });
    const { title, options } = sw.formatPushNotification(raw, ORIGIN);
    expect(title).toBe("Incoming call");
    expect(options).toMatchObject({
      body: "+16135551000",
      tag: "loonext:call", // no session in the url → the constant fallback
      requireInteraction: true, // stays on screen until acted on
      data: { url: "/calls" },
    });
    expect(Array.isArray(options.vibrate)).toBe(true);
  });

  it("scopes a call notification's tag to its session so concurrent calls don't collapse (#149)", () => {
    const one = sw.formatPushNotification(
      JSON.stringify({ kind: "call", title: "Call", url: "/calls?call=sess-A" }),
      ORIGIN,
    );
    const two = sw.formatPushNotification(
      JSON.stringify({ kind: "call", title: "Call", url: "/calls?call=sess-B" }),
      ORIGIN,
    );
    expect(one.options.tag).toBe("loonext:call:sess-A");
    expect(two.options.tag).toBe("loonext:call:sess-B");
    // Two live calls on two numbers render as DISTINCT notifications.
    expect(one.options.tag).not.toBe(two.options.tag);
    // A repeat push for the SAME call still coalesces (same tag).
    const repeat = sw.formatPushNotification(
      JSON.stringify({ kind: "call", title: "Call", url: "/calls?call=sess-A" }),
      ORIGIN,
    );
    expect(repeat.options.tag).toBe(one.options.tag);
  });

  it("coalesces on the server's tag, so a mention is not erased by the thread (#266)", () => {
    // apps/api/src/notifications/mention.ts keys a mention on the NOTE: two
    // asks in one thread are two separate asks. Deriving the tag from the deep
    // link collapsed them onto the conversation, so the second replaced the
    // first — and a customer's text replaced the mention entirely.
    const url = `${ORIGIN}/inbox/t-1`;
    const first = sw.formatPushNotification(
      JSON.stringify({ title: "Sam mentioned you", url, tag: "mention:note-1" }),
      ORIGIN,
    );
    const second = sw.formatPushNotification(
      JSON.stringify({ title: "Sam mentioned you", url, tag: "mention:note-2" }),
      ORIGIN,
    );
    const customerText = sw.formatPushNotification(
      JSON.stringify({ title: "Dana", url, tag: "conversation:t-1" }),
      ORIGIN,
    );

    expect(first.options.tag).toBe("loonext:mention:note-1");
    expect(second.options.tag).toBe("loonext:mention:note-2");
    expect(first.options.tag).not.toBe(second.options.tag);
    expect(customerText.options.tag).not.toBe(first.options.tag);
    // Repeat texts in one thread still collapse — that key is per conversation.
    const repeatText = sw.formatPushNotification(
      JSON.stringify({ title: "Dana", url, tag: "conversation:t-1" }),
      ORIGIN,
    );
    expect(repeatText.options.tag).toBe(customerText.options.tag);
  });

  it("keeps a call's tag on its session even when the server sends one", () => {
    // `loonext:call:<session>` is the key the call_end revocation cancels by;
    // nothing may override it or the ring outlives the call.
    const { options } = sw.formatPushNotification(
      JSON.stringify({
        kind: "call",
        title: "Call",
        url: "/calls?call=sess-A",
        tag: "conversation:t-1",
      }),
      ORIGIN,
    );
    expect(options.tag).toBe("loonext:call:sess-A");
  });

  it("still shows a calm generic notification for empty or garbage payloads", () => {
    for (const raw of [null, "", "not-json", "{}"]) {
      const { title, options } = sw.formatPushNotification(raw, ORIGIN);
      expect(title).toBe("Loonext");
      expect(options.body).toBe("You have a new message.");
      expect((options.data as { url: string }).url).toBe("/inbox");
    }
  });

  it("never deep-links off-origin from a push payload", () => {
    const raw = JSON.stringify({
      title: "x",
      body: "y",
      url: "https://evil.example.com/inbox/123",
    });
    const { options } = sw.formatPushNotification(raw, ORIGIN);
    expect((options.data as { url: string }).url).toBe("/inbox");
  });
});

describe("normalizeNotificationUrl", () => {
  const sw = loadServiceWorker();

  it("rewrites the API's /conversations/:id link to the app's thread route (G3)", () => {
    expect(
      sw.normalizeNotificationUrl(`${ORIGIN}/conversations/abc-123`, ORIGIN),
    ).toBe("/inbox/abc-123");
    expect(
      sw.normalizeNotificationUrl(`${ORIGIN}/conversations/abc-123/`, ORIGIN),
    ).toBe("/inbox/abc-123");
  });

  it("preserves the query on the incoming-call push URL (#135 push-to-wake)", () => {
    expect(
      sw.normalizeNotificationUrl("/calls?call=sess-abc-123", ORIGIN),
    ).toBe("/calls?call=sess-abc-123");
  });

  it("keeps already-correct same-origin paths", () => {
    expect(sw.normalizeNotificationUrl(`${ORIGIN}/inbox/abc`, ORIGIN)).toBe(
      "/inbox/abc",
    );
    expect(sw.normalizeNotificationUrl("/inbox/abc", ORIGIN)).toBe(
      "/inbox/abc",
    );
  });

  it("falls back to /inbox for foreign, missing, or malformed URLs", () => {
    expect(
      sw.normalizeNotificationUrl("https://evil.example.com/x", ORIGIN),
    ).toBe("/inbox");
    for (const path of ["/.//evil.example.com", "/inbox/..//evil.example.com", "/%2e//evil.example.com", "/%2f/evil.example.com"]) {
      expect(sw.normalizeNotificationUrl(path, ORIGIN), path).toBe("/inbox");
    }
    expect(sw.normalizeNotificationUrl(undefined, ORIGIN)).toBe("/inbox");
    expect(sw.normalizeNotificationUrl("", ORIGIN)).toBe("/inbox");
    expect(sw.normalizeNotificationUrl(42, ORIGIN)).toBe("/inbox");
  });
});

describe("push event listener", () => {
  it("silently retires the push for the thread in the focused tab", async () => {
    const tag = "conversation:thread-1";
    const notification = { tag: `loonext:${tag}`, close: vi.fn() };
    const other = { tag: "loonext:conversation:thread-2", close: vi.fn() };
    const sw = loadServiceWorker(
      [{ url: `${ORIGIN}/inbox/thread-1?message=m-1`, focused: true }],
      [notification, other],
    );
    const raw = JSON.stringify({ url: "/inbox/thread-1", tag });

    await dispatch(sw.listeners, "push", { data: { text: () => raw } });

    expect(sw.showNotification).toHaveBeenCalledExactlyOnceWith(
      "Loonext", expect.objectContaining({ silent: true, renotify: false }),
    );
    expect(notification.close).toHaveBeenCalledOnce();
    expect(other.close).not.toHaveBeenCalled();
  });

  it("clears thread alerts on open and keeps a separate mention", async () => {
    const message = { tag: "loonext:conversation:thread-1", close: vi.fn() };
    const emergency = { tag: "loonext:emergency:thread-1", close: vi.fn() };
    const mention = { tag: "loonext:mention:note-1", close: vi.fn() };
    const missed = {
      tag: "loonext:call:sess-1", close: vi.fn(),
      data: { kind: "missed_call", url: "/inbox/thread-1" },
    };
    const sw = loadServiceWorker([], [message, emergency, mention, missed]);

    await dispatch(sw.listeners, "message", {
      data: { type: "loonext:thread-opened", conversationId: "thread-1" },
    });

    expect(message.close).toHaveBeenCalledOnce();
    expect(emergency.close).toHaveBeenCalledOnce();
    expect(missed.close).toHaveBeenCalledOnce();
    expect(mention.close).not.toHaveBeenCalled();
  });

  it("shows the formatted notification from the event payload", async () => {
    const sw = loadServiceWorker();
    const raw = JSON.stringify({
      title: "Dana Miller",
      body: "On my way.",
      url: `${ORIGIN}/conversations/thread-1`,
    });
    await dispatch(sw.listeners, "push", { data: { text: () => raw } });
    expect(sw.showNotification).toHaveBeenCalledExactlyOnceWith(
      "Dana Miller",
      expect.objectContaining({
        body: "On my way.",
        data: { url: "/inbox/thread-1" },
      }),
    );
  });

  it("shows the generic notification when the push carries no data", async () => {
    const sw = loadServiceWorker();
    await dispatch(sw.listeners, "push", { data: null });
    expect(sw.showNotification).toHaveBeenCalledExactlyOnceWith(
      "Loonext",
      expect.objectContaining({ body: "You have a new message." }),
    );
  });
});

describe("kind:'call_end' retirement push (#170 CALLS-V3 §9.2/§10.3)", () => {
  const callEndRaw = (url: string) =>
    JSON.stringify({
      kind: "call_end",
      url,
      reason: "answered",
      title: "Call answered",
      body: "Sam picked it up.",
    });

  it("replaces the ring with a missed-call alert on the same tag", async () => {
    const ring = { tag: "loonext:call:sess-A", close: vi.fn() };
    const sw = loadServiceWorker([], [ring]);
    await dispatch(sw.listeners, "push", {
      data: {
        text: () => JSON.stringify({
          kind: "missed_call",
          call_session_id: "sess-A",
          url: "/inbox/thread-1",
          title: "Missed call",
        }),
      },
    });
    expect(ring.close).toHaveBeenCalledOnce();
    expect(sw.showNotification).toHaveBeenCalledExactlyOnceWith(
      "Missed call",
      expect.objectContaining({ tag: ring.tag, data: { url: "/inbox/thread-1", kind: "missed_call" } }),
    );
  });

  it("preserves the missed-call details when the call-end update arrives later", async () => {
    const missed = {
      tag: "loonext:call:sess-A", close: vi.fn(), title: "Dana called", body: "We texted back.",
      data: { kind: "missed_call", url: "/inbox/thread-1" },
    };
    const sw = loadServiceWorker([], [missed]);
    await dispatch(sw.listeners, "push", { data: { text: () => callEndRaw("/calls?call=sess-A") } });
    expect(missed.close).toHaveBeenCalledOnce();
    expect(sw.showNotification).toHaveBeenCalledExactlyOnceWith(missed.title, expect.objectContaining({
      tag: missed.tag, body: missed.body, data: missed.data, silent: true, renotify: false,
    }));
  });

  it("replaces the ring with the outcome on the same tag", async () => {
    const ringing = { tag: "loonext:call:sess-A", close: vi.fn() };
    const otherCall = { tag: "loonext:call:sess-B", close: vi.fn() };
    const thread = { tag: "loonext:/inbox/t-1", close: vi.fn() };
    const sw = loadServiceWorker([], [ringing, otherCall, thread]);

    await dispatch(sw.listeners, "push", {
      data: { text: () => callEndRaw("/calls?call=sess-A") },
    });

    // The retired session's ring is gone; a CONCURRENT live call's alert and
    // message notifications are untouched.
    expect(ringing.close).toHaveBeenCalled();
    expect(otherCall.close).not.toHaveBeenCalled();
    expect(thread.close).not.toHaveBeenCalled();
    expect(sw.getNotifications).toHaveBeenCalledWith({
      tag: "loonext:call:sess-A",
    });
    // #265: something MUST be shown. A Web Push that displays nothing spends
    // the subscription's userVisibleOnly budget, and Firefox eventually
    // unsubscribes the endpoint — the member loses every alert we send.
    expect(sw.showNotification).toHaveBeenCalledExactlyOnceWith(
      "Call answered",
      expect.objectContaining({
        body: "Sam picked it up.",
        // Same tag as the ring, so this replaces it rather than stacking.
        tag: "loonext:call:sess-A",
        // It replaces an alert already heard: no second buzz, no sticking.
        silent: true,
        renotify: false,
        requireInteraction: false,
      }),
    );
  });

  it("derives the tag through the SAME pipeline as the ring push, so they always match", () => {
    const sw = loadServiceWorker();
    const ring = sw.formatPushNotification(
      JSON.stringify({ kind: "call", title: "Call", url: "/calls?call=sess-X" }),
      ORIGIN,
    );
    expect(
      sw.callEndNotification(callEndRaw("/calls?call=sess-X"), ORIGIN)?.tag,
    ).toBe(ring.options.tag);
    // Session-less urls fall back to the SAME constant tag the ring used.
    const fallbackRing = sw.formatPushNotification(
      JSON.stringify({ kind: "call", title: "Call", url: "/calls" }),
      ORIGIN,
    );
    expect(sw.callEndNotification(callEndRaw("/calls"), ORIGIN)?.tag).toBe(
      fallbackRing.options.tag,
    );
  });

  it("still shows the outcome when the ring was already gone (tapped/timed out)", async () => {
    // The common case: the member tapped the ring to answer, so there is
    // nothing left to close. This is exactly when a silent push would have
    // been spent for nothing.
    const sw = loadServiceWorker([], []);
    await dispatch(sw.listeners, "push", {
      data: { text: () => callEndRaw("/calls?call=sess-A") },
    });
    expect(sw.showNotification).toHaveBeenCalledOnce();
  });

  it("falls back to calm copy when the server sends no words", async () => {
    const sw = loadServiceWorker([], []);
    await dispatch(sw.listeners, "push", {
      data: {
        text: () => JSON.stringify({ kind: "call_end", url: "/calls?call=s" }),
      },
    });
    expect(sw.showNotification).toHaveBeenCalledExactlyOnceWith(
      "Call ended",
      expect.objectContaining({ body: "The call is over." }),
    );
  });

  it("never treats other kinds (or garbage) as a call_end", () => {
    const sw = loadServiceWorker();
    for (const raw of [
      JSON.stringify({ kind: "call", url: "/calls?call=sess-A" }),
      JSON.stringify({ title: "Dana", body: "hi", url: "/conversations/t-1" }),
      "not-json",
      "",
      null,
    ]) {
      expect(sw.callEndNotification(raw, ORIGIN)).toBeNull();
    }
  });
});

describe("notificationclick listener", () => {
  const clickEvent = (url: string) => ({
    notification: { close: vi.fn(), data: { url } },
  });

  it("focuses a tab already on the thread", async () => {
    const onThread = {
      url: `${ORIGIN}/inbox/thread-1`,
      focus: vi.fn(() => Promise.resolve()),
      navigate: vi.fn(),
    };
    const elsewhere = {
      url: `${ORIGIN}/contacts`,
      focus: vi.fn(() => Promise.resolve()),
      navigate: vi.fn(),
    };
    const sw = loadServiceWorker([elsewhere, onThread]);
    const event = clickEvent("/inbox/thread-1");
    await dispatch(sw.listeners, "notificationclick", event);

    expect(event.notification.close).toHaveBeenCalled();
    expect(onThread.focus).toHaveBeenCalled();
    expect(elsewhere.navigate).not.toHaveBeenCalled();
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  it("falls back to navigating a tab it cannot message", async () => {
    const elsewhere = {
      url: `${ORIGIN}/contacts`,
      focus: vi.fn(() => Promise.resolve()),
      navigate: vi.fn(() => Promise.resolve()),
    };
    const sw = loadServiceWorker([elsewhere]);
    await dispatch(sw.listeners, "notificationclick", clickEvent("/inbox/t-2"));

    expect(elsewhere.focus).toHaveBeenCalled();
    expect(elsewhere.navigate).toHaveBeenCalledWith("/inbox/t-2");
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  /** A tab whose in-app router answers the worker's message, or stays silent. */
  function appTab(url: string, answers: boolean) {
    return {
      url,
      focus: vi.fn(() => Promise.resolve()),
      navigate: vi.fn(() => Promise.resolve()),
      postMessage: vi.fn((_message: unknown, ports: MessagePort[]) => {
        if (answers) ports[0]?.postMessage({ ok: true });
      }),
    };
  }

  it("focuses an open tab first, then routes it in place when its router answers", async () => {
    // A full navigate would reload the app and hang up a call ringing in it.
    const tab = appTab(`${ORIGIN}/contacts`, true);
    const sw = loadServiceWorker([tab]);
    await dispatch(sw.listeners, "notificationclick", clickEvent("/inbox/t-2"));

    expect(tab.postMessage).toHaveBeenCalledWith(
      { type: "loonext:navigate", path: "/inbox/t-2" },
      [expect.anything()],
    );
    expect(tab.focus.mock.invocationCallOrder[0]).toBeLessThan(
      tab.postMessage.mock.invocationCallOrder[0] ?? 0,
    );
    expect(tab.navigate).not.toHaveBeenCalled();
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  describe("with no answer", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("navigates the tab after 1.5 s", async () => {
      vi.useFakeTimers();
      const tab = appTab(`${ORIGIN}/contacts`, false);
      const sw = loadServiceWorker([tab]);
      const clicked = dispatch(
        sw.listeners,
        "notificationclick",
        clickEvent("/inbox/t-2"),
      );

      await vi.advanceTimersByTimeAsync(1499);
      expect(tab.postMessage).toHaveBeenCalledOnce();
      expect(tab.navigate).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await clicked;
      expect(tab.navigate).toHaveBeenCalledWith("/inbox/t-2");
    });
  });

  it("does not wait on a tab with no in-app router, like the sign-in page", async () => {
    const tab = appTab(`${ORIGIN}/login`, true);
    const sw = loadServiceWorker([tab]);
    await dispatch(sw.listeners, "notificationclick", clickEvent("/inbox/t-2"));

    expect(tab.postMessage).not.toHaveBeenCalled();
    expect(tab.navigate).toHaveBeenCalledWith("/inbox/t-2");
  });

  it("navigates without asking when the worker has no MessageChannel", async () => {
    const tab = appTab(`${ORIGIN}/contacts`, true);
    const sw = loadServiceWorker([tab], [], { messageChannel: false });
    await dispatch(sw.listeners, "notificationclick", clickEvent("/inbox/t-2"));

    expect(tab.postMessage).not.toHaveBeenCalled();
    expect(tab.navigate).toHaveBeenCalledWith("/inbox/t-2");
  });

  it("counts the query, so a ring for another call is routed rather than only focused", async () => {
    const onCalls = appTab(`${ORIGIN}/calls`, true);
    const sw = loadServiceWorker([onCalls]);
    await dispatch(
      sw.listeners,
      "notificationclick",
      clickEvent("/calls?call=sess-A"),
    );
    expect(onCalls.postMessage).toHaveBeenCalledWith(
      { type: "loonext:navigate", path: "/calls?call=sess-A" },
      [expect.anything()],
    );

    const onThatCall = appTab(`${ORIGIN}/calls?call=sess-A`, true);
    const again = loadServiceWorker([onThatCall]);
    await dispatch(
      again.listeners,
      "notificationclick",
      clickEvent("/calls?call=sess-A"),
    );
    expect(onThatCall.focus).toHaveBeenCalled();
    expect(onThatCall.postMessage).not.toHaveBeenCalled();
    expect(onThatCall.navigate).not.toHaveBeenCalled();
  });

  it("opens a new window when no tab exists", async () => {
    const sw = loadServiceWorker([]);
    await dispatch(sw.listeners, "notificationclick", clickEvent("/inbox/t-3"));
    expect(sw.openWindow).toHaveBeenCalledWith("/inbox/t-3");
  });

  it("falls back to the inbox when the notification carries no URL", async () => {
    const sw = loadServiceWorker([]);
    await dispatch(sw.listeners, "notificationclick", {
      notification: { close: vi.fn(), data: null },
    });
    expect(sw.openWindow).toHaveBeenCalledWith("/inbox");
  });
});

describe("offline fallback wiring", () => {
  it("precaches offline.html on install", async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const addAll = vi.fn(() => Promise.resolve());
    const sandboxSelf: Record<string, unknown> = {
      addEventListener: (type: string, listener: (event: unknown) => void) =>
        listeners.set(type, listener),
      location: { origin: ORIGIN },
      registration: {},
      clients: { claim: vi.fn() },
      skipWaiting: vi.fn(() => Promise.resolve()),
    };
    const sandbox = {
      self: sandboxSelf,
      console,
      URL,
      Response,
      caches: {
        open: vi.fn(() => Promise.resolve({ addAll })),
        keys: vi.fn(() => Promise.resolve([])),
        delete: vi.fn(() => Promise.resolve(true)),
      },
      fetch: vi.fn(),
    };
    createContext(sandbox);
    runInContext(SW_SOURCE, sandbox);
    await dispatch(listeners, "install", {});
    expect(addAll).toHaveBeenCalledWith(
      expect.arrayContaining(["/offline.html"]),
    );
  });

  it("serves the cached offline page when a navigation fetch fails", async () => {
    const sw = loadServiceWorker();
    const offlinePage = { offline: true };
    const cache = {
      addAll: vi.fn(() => Promise.resolve()),
      match: vi.fn(() => Promise.resolve(offlinePage)),
    };

    // Re-evaluate with a failing network + a stocked cache.
    const listeners = new Map<string, (event: unknown) => void>();
    const sandbox = {
      self: {
        addEventListener: (type: string, listener: (event: unknown) => void) =>
          listeners.set(type, listener),
        location: { origin: ORIGIN },
        registration: {},
        clients: { claim: vi.fn() },
        skipWaiting: vi.fn(() => Promise.resolve()),
      },
      console,
      URL,
      Response,
      caches: {
        open: vi.fn(() => Promise.resolve(cache)),
        keys: vi.fn(() => Promise.resolve([])),
        delete: vi.fn(() => Promise.resolve(true)),
      },
      fetch: vi.fn(() => Promise.reject(new Error("offline"))),
    };
    createContext(sandbox);
    runInContext(SW_SOURCE, sandbox);

    let responded: unknown = null;
    const listener = listeners.get("fetch");
    if (!listener) throw new Error("no fetch listener");
    listener({
      request: { mode: "navigate", url: `${ORIGIN}/inbox` },
      respondWith: (value: Promise<unknown>) => {
        responded = value;
      },
    });
    await expect(responded).resolves.toBe(offlinePage);
    expect(cache.match).toHaveBeenCalledWith("/offline.html");
    void sw; // first instance only proves double-evaluation is safe
  });

  it("answers a page load with the browser's preloaded response, without a second fetch", async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const fetch = vi.fn();
    const sandbox = {
      self: {
        addEventListener: (type: string, listener: (event: unknown) => void) =>
          listeners.set(type, listener),
        location: { origin: ORIGIN },
        registration: {},
        clients: { claim: vi.fn() },
        skipWaiting: vi.fn(() => Promise.resolve()),
      },
      console,
      URL,
      Response,
      caches: { open: vi.fn(), keys: vi.fn(() => Promise.resolve([])), delete: vi.fn() },
      fetch,
    };
    createContext(sandbox);
    runInContext(SW_SOURCE, sandbox);
    const page = { page: true };
    let responded: unknown = null;
    listeners.get("fetch")?.({
      request: { mode: "navigate", url: `${ORIGIN}/inbox` },
      preloadResponse: Promise.resolve(page),
      respondWith: (value: Promise<unknown>) => {
        responded = value;
      },
    });
    await expect(responded).resolves.toBe(page);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("turns navigation preload on when it activates", async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const enable = vi.fn(() => Promise.resolve());
    const claim = vi.fn(() => Promise.resolve());
    const sandbox = {
      self: {
        addEventListener: (type: string, listener: (event: unknown) => void) =>
          listeners.set(type, listener),
        location: { origin: ORIGIN },
        registration: { navigationPreload: { enable } },
        clients: { claim },
        skipWaiting: vi.fn(() => Promise.resolve()),
      },
      console,
      URL,
      Response,
      caches: {
        open: vi.fn(),
        keys: vi.fn(() => Promise.resolve(["loonext-shell-v2"])),
        delete: vi.fn(() => Promise.resolve(true)),
      },
      fetch: vi.fn(),
    };
    createContext(sandbox);
    runInContext(SW_SOURCE, sandbox);
    await dispatch(listeners, "activate", {});
    expect(enable).toHaveBeenCalledOnce();
    expect(claim).toHaveBeenCalledOnce();
    expect(sandbox.caches.delete).toHaveBeenCalledWith("loonext-shell-v2");
  });

  describe("a page load while the network comes back", () => {
    const OFFLINE_PAGE = { offline: true };
    const PAGE = { page: true };

    afterEach(() => {
      vi.useRealTimers();
    });

    /** Evaluates sw.js with this fetch and returns a page-load dispatcher. */
    function navigationWorker(fetch: ReturnType<typeof vi.fn>) {
      const listeners = new Map<string, (event: unknown) => void>();
      const cache = { match: vi.fn(() => Promise.resolve(OFFLINE_PAGE)) };
      const sandbox = {
        self: {
          addEventListener: (type: string, listener: (event: unknown) => void) =>
            listeners.set(type, listener),
          location: { origin: ORIGIN },
          registration: {},
          clients: { claim: vi.fn() },
          skipWaiting: vi.fn(() => Promise.resolve()),
        },
        console,
        URL,
        ...WORKER_TIMERS,
        Response,
        caches: {
          open: vi.fn(() => Promise.resolve(cache)),
          keys: vi.fn(() => Promise.resolve([])),
          delete: vi.fn(() => Promise.resolve(true)),
        },
        fetch,
      };
      createContext(sandbox);
      runInContext(SW_SOURCE, sandbox);
      return function navigate(method: string, preloadResponse?: Promise<unknown>) {
        let responded: Promise<unknown> | null = null;
        listeners.get("fetch")?.({
          request: { mode: "navigate", method, url: `${ORIGIN}/inbox` },
          preloadResponse,
          respondWith: (value: Promise<unknown>) => {
            responded = value;
          },
        });
        if (!responded) throw new Error("the page load was not answered");
        return responded as Promise<unknown>;
      };
    }

    it("retries after 1, 2 and 3 s before serving the offline page", async () => {
      vi.useFakeTimers();
      const fetch = vi.fn(() => Promise.reject(new Error("offline")));
      const response = navigationWorker(fetch)("GET");

      await vi.advanceTimersByTimeAsync(999);
      expect(fetch).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);
      expect(fetch).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(2000);
      expect(fetch).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(3000);
      expect(fetch).toHaveBeenCalledTimes(4);
      await expect(response).resolves.toBe(OFFLINE_PAGE);
    });

    it("serves the page as soon as a retry gets through", async () => {
      vi.useFakeTimers();
      const fetch = vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(PAGE);
      const response = navigationWorker(fetch)("GET");

      await vi.advanceTimersByTimeAsync(1000);
      await expect(response).resolves.toBe(PAGE);
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("goes to the network when the preload itself failed", async () => {
      const fetch = vi.fn(() => Promise.resolve(PAGE));
      const response = navigationWorker(fetch)(
        "GET",
        Promise.reject(new Error("preload failed")),
      );
      await expect(response).resolves.toBe(PAGE);
      expect(fetch).toHaveBeenCalledOnce();
    });

    it("never sends a form post twice", async () => {
      const fetch = vi.fn(() => Promise.reject(new Error("offline")));
      await expect(navigationWorker(fetch)("POST")).resolves.toBe(OFFLINE_PAGE);
      expect(fetch).toHaveBeenCalledOnce();
    });
  });

  it("never intercepts non-navigation requests (API, realtime, assets)", () => {
    const sw = loadServiceWorker();
    const respondWith = vi.fn();
    const listener = sw.listeners.get("fetch");
    if (!listener) throw new Error("no fetch listener");
    listener({
      request: { mode: "cors", url: `${ORIGIN}/v1/conversations` },
      respondWith,
    });
    expect(respondWith).not.toHaveBeenCalled();
  });
});

describe("offline.html", () => {
  const OFFLINE_HTML = readFileSync(
    new URL("../../../public/offline.html", import.meta.url),
    "utf8",
  );

  /** Runs the page's own script against a stubbed window. */
  function loadOfflinePage(fetch: ReturnType<typeof vi.fn>, pathname = "/inbox") {
    const script = /<script>([\s\S]*?)<\/script>/.exec(OFFLINE_HTML)?.[1];
    if (!script) throw new Error("offline.html has no script");
    const listeners = new Map<string, () => void>();
    const intervals: { callback: () => void; ms: number }[] = [];
    const reload = vi.fn();
    const sandbox = {
      window: {
        addEventListener: (type: string, listener: () => void) =>
          listeners.set(type, listener),
      },
      location: { pathname, reload },
      fetch,
      setInterval: (callback: () => void, ms: number) => intervals.push({ callback, ms }),
    };
    createContext(sandbox);
    runInContext(script, sandbox);
    return { listeners, intervals, reload };
  }

  const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

  it("asks the app every 3 s and reloads once it answers", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ ok: true });
    const page = loadOfflinePage(fetch);
    expect(page.intervals.map((interval) => interval.ms)).toEqual([3000]);

    page.intervals[0]?.callback();
    await settle();
    expect(page.reload).not.toHaveBeenCalled();

    page.intervals[0]?.callback();
    await settle();
    expect(page.reload).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith("/app-version.json", { cache: "no-store" });
  });

  it("asks at once when the browser says it is back online", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true });
    const page = loadOfflinePage(fetch);
    page.listeners.get("online")?.();
    await settle();
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it("stays put while the app still answers with an error", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false });
    const page = loadOfflinePage(fetch);
    page.intervals[0]?.callback();
    await settle();
    expect(page.reload).not.toHaveBeenCalled();
  });

  it("never reloads itself when opened at its own address", async () => {
    // A reload there only brings the offline page back, every 3 s forever.
    const fetch = vi.fn().mockResolvedValue({ ok: true });
    const page = loadOfflinePage(fetch, "/offline.html");
    page.listeners.get("online")?.();
    for (const interval of page.intervals) interval.callback();
    await settle();
    expect(page.reload).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("subscriptionSaveBody", () => {
  const sw = loadServiceWorker();

  it("shapes a complete subscription into the POST body, declaring this build's caps", () => {
    expect(
      sw.subscriptionSaveBody({
        endpoint: "https://push.example.net/x",
        keys: { p256dh: "P", auth: "A" },
      }),
    ).toEqual({
      endpoint: "https://push.example.net/x",
      keys: { p256dh: "P", auth: "A" },
      // #170 CALLS-V3 §9.2: this worker build handles kind:'call_end', so the
      // body it shapes attests it.
      caps: ["call_end"],
    });
  });

  it("returns null for missing endpoint or keys", () => {
    expect(sw.subscriptionSaveBody(null)).toBeNull();
    expect(sw.subscriptionSaveBody({ keys: { p256dh: "P", auth: "A" } })).toBeNull();
    expect(
      sw.subscriptionSaveBody({ endpoint: "https://x", keys: { p256dh: "P" } }),
    ).toBeNull();
    expect(sw.subscriptionSaveBody({ endpoint: "https://x" })).toBeNull();
  });
});

describe("pushsubscriptionchange listener (#143)", () => {
  it("re-subscribes with the old VAPID key and messages every open tab to re-save", async () => {
    const tab = { url: `${ORIGIN}/calls`, postMessage: vi.fn() };
    const sw = loadServiceWorker([tab]);
    const applicationServerKey = new Uint8Array([4, 1, 2, 3]);

    await dispatch(sw.listeners, "pushsubscriptionchange", {
      oldSubscription: { options: { applicationServerKey } },
      newSubscription: null,
    });

    // Renewed with the SAME key the browser used before.
    expect(sw.pushSubscribe).toHaveBeenCalledExactlyOnceWith({
      userVisibleOnly: true,
      applicationServerKey,
    });
    // Open tabs are told to re-save through the authenticated client.
    expect(tab.postMessage).toHaveBeenCalledWith({
      type: "loonext:push-subscription-changed",
    });
  });

  it("uses the browser-provided newSubscription without re-subscribing", async () => {
    const tab = { url: `${ORIGIN}/inbox`, postMessage: vi.fn() };
    const sw = loadServiceWorker([tab]);

    await dispatch(sw.listeners, "pushsubscriptionchange", {
      newSubscription: {
        toJSON: () => ({
          endpoint: "https://push.example.net/new",
          keys: { p256dh: "P", auth: "A" },
        }),
      },
    });

    expect(sw.pushSubscribe).not.toHaveBeenCalled();
    expect(tab.postMessage).toHaveBeenCalledWith({
      type: "loonext:push-subscription-changed",
    });
  });

  it("no-ops when there is no key to renew with (reconcile is the backstop)", async () => {
    const tab = { url: `${ORIGIN}/inbox`, postMessage: vi.fn() };
    const sw = loadServiceWorker([tab]);

    await dispatch(sw.listeners, "pushsubscriptionchange", {
      oldSubscription: { options: {} },
      newSubscription: null,
    });

    expect(sw.pushSubscribe).not.toHaveBeenCalled();
    expect(tab.postMessage).not.toHaveBeenCalled();
  });
});
