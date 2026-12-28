/**
 * @vitest-environment happy-dom
 *
 * The flush suite at the bottom needs real `window`/`document` events; the
 * pure save/load tests above are indifferent to the environment.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  addUnansweredText,
  clearDraft,
  clearFailedSend,
  closeComposerDrafts,
  flushDraftOnExit,
  lastUnsent,
  loadDraft,
  loadDraftMode,
  loadDraftStartedAt,
  loadFailedSend,
  loadUnansweredTexts,
  markTextFailed,
  NEW_CONVERSATION_DRAFT,
  openComposerDraftsFor,
  putBackUnansweredText,
  removeUnansweredText,
  saveDraft,
  saveFailedSend,
} from "./composer-drafts";

/** A minimal localStorage. The suite runs in node, so there is no real one. */
function fakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
    map,
  };
}

beforeEach(() => {
  openComposerDraftsFor("u1");
});

describe("composer drafts", () => {
  let store: ReturnType<typeof fakeStorage>;

  beforeEach(() => {
    store = fakeStorage();
    vi.stubGlobal("window", { localStorage: store });
  });

  it("round-trips a draft for one conversation", () => {
    saveDraft("c1", "on my way");
    expect(loadDraft("c1")).toBe("on my way");
  });

  it("round-trips the mode and treats an old draft without one as a text", () => {
    saveDraft("old", "written before modes were stored");
    expect(loadDraftMode("old")).toBe("sms");

    saveDraft("c1", "private note", "note");
    expect(loadDraftMode("c1")).toBe("note");
  });

  it("keeps conversations apart", () => {
    // The whole point: the reply you were writing to one customer must never
    // appear in the box for the next one.
    saveDraft("c1", "for Dana");
    saveDraft("c2", "for Marco");
    expect(loadDraft("c1")).toBe("for Dana");
    expect(loadDraft("c2")).toBe("for Marco");
  });

  it("an empty or whitespace draft is removed, not stored", () => {
    saveDraft("c1", "half a thought");
    saveDraft("c1", "   ");
    expect(loadDraft("c1")).toBe("");
    expect(store.map.has("loonext:composer-draft:c1")).toBe(false);
  });

  it("clearDraft removes it", () => {
    saveDraft(NEW_CONVERSATION_DRAFT, "hello", "note");
    clearDraft(NEW_CONVERSATION_DRAFT);
    expect(loadDraft(NEW_CONVERSATION_DRAFT)).toBe("");
    expect(loadDraftMode(NEW_CONVERSATION_DRAFT)).toBe("sms");
  });

  it("an unknown conversation reads as empty", () => {
    expect(loadDraft("never-typed")).toBe("");
  });

  it("keeps the draft start time until the body clears", () => {
    const startedAt = "2026-11-17T15:00:00.000Z";
    saveDraft("c1", "hello", "sms", startedAt);
    expect(loadDraftStartedAt("c1")).toBe(startedAt);
    clearDraft("c1");
    expect(loadDraftStartedAt("c1")).toBeNull();
  });

  it("survives storage that throws", () => {
    // Private mode and quota refusals throw on write. Losing a draft is fine;
    // taking the composer down with it is not.
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
        removeItem: () => {
          throw new Error("SecurityError");
        },
      },
    });
    expect(() => saveDraft("c1", "text")).not.toThrow();
    expect(() => clearDraft("c1")).not.toThrow();
    expect(loadDraft("c1")).toBe("");
  });

  it("reads as empty on the server, where there is no window", () => {
    vi.stubGlobal("window", undefined);
    expect(loadDraft("c1")).toBe("");
    expect(() => saveDraft("c1", "text")).not.toThrow();
  });
});

describe("#299 — the failed send's key survives with the draft it restored", () => {
  let store: ReturnType<typeof fakeStorage>;

  beforeEach(() => {
    store = fakeStorage();
    vi.stubGlobal("window", { localStorage: store });
  });

  it("round-trips the signature and key", () => {
    saveFailedSend("c1", { signature: "on my way |", key: "key-1" });
    expect(loadFailedSend("c1")).toEqual({
      signature: "on my way |",
      key: "key-1",
    });
  });

  it("keeps threads apart, like the drafts it rides with", () => {
    saveFailedSend("c1", { signature: "for Dana", key: "key-1" });
    saveFailedSend("c2", { signature: "for Marco", key: "key-2" });
    expect(loadFailedSend("c1")?.key).toBe("key-1");
    expect(loadFailedSend("c2")?.key).toBe("key-2");
  });

  it("is null when nothing failed, and after a success clears it", () => {
    expect(loadFailedSend("c1")).toBeNull();
    saveFailedSend("c1", { signature: "sent", key: "key-1" });
    clearFailedSend("c1");
    expect(loadFailedSend("c1")).toBeNull();
  });

  it("refuses a half-written marker rather than sending with an empty key", () => {
    // Reusing "" would send with no key at all, which is worse than minting a
    // fresh one: the server would have nothing to dedupe on.
    store.setItem("loonext:composer-failed-send:c1", JSON.stringify({ key: "" }));
    expect(loadFailedSend("c1")).toBeNull();
    store.setItem("loonext:composer-failed-send:c2", JSON.stringify({ signature: "x" }));
    expect(loadFailedSend("c2")).toBeNull();
    store.setItem("loonext:composer-failed-send:c3", "not json");
    expect(loadFailedSend("c3")).toBeNull();
  });

  it("survives the reload, which is the whole point", () => {
    // The sequence #299 describes: a blip fails the send, the draft is restored
    // AND persisted, the user refreshes because the app looked broken, then
    // presses send on the text that came back. Without this the retry mints a
    // fresh key and a first attempt that actually reached the server is
    // delivered — and billed — twice.
    saveDraft("c1", "running 20 late");
    saveFailedSend("c1", { signature: "running 20 late |", key: "key-1" });

    // A reload is a new page reading the storage the old one left behind.
    const survived = fakeStorage();
    for (const [k, v] of store.map) survived.setItem(k, v);
    vi.stubGlobal("window", { localStorage: survived });

    expect(loadDraft("c1")).toBe("running 20 late");
    expect(loadFailedSend("c1")?.key).toBe("key-1");
  });
});

describe("texts without an answer", () => {
  let store: ReturnType<typeof fakeStorage>;
  const first = { key: "key-1", body: "On my way", media: [] };
  const second = { key: "key-2", body: "Do you have a dog?", media: [] };
  const keys = () => loadUnansweredTexts("u1", "c1").map(({ key }) => key);

  beforeEach(() => {
    closeComposerDrafts();
    store = fakeStorage();
    vi.stubGlobal("window", { localStorage: store });
    openComposerDraftsFor("u1");
    addUnansweredText("u1", "c1", first);
    addUnansweredText("u1", "c1", second);
  });

  it("belong to one person and one conversation, and go one by one", () => {
    expect(loadUnansweredTexts("u2", "c1")).toEqual([]);
    expect(loadUnansweredTexts("u1", "c2")).toEqual([]);
    expect(keys()).toEqual(["key-1", "key-2"]);
    removeUnansweredText("u1", "c1", "key-1");
    expect(keys()).toEqual(["key-2"]);
    putBackUnansweredText("u1", "c1", first, 0);
    expect(keys()).toEqual(["key-1", "key-2"]);
  });

  it("count as stuck only once they failed, or while they are on their way here", () => {
    expect(lastUnsent("c1")).toBeNull();
    expect(lastUnsent("c1", ["key-2"])?.body).toBe("Do you have a dog?");
    markTextFailed("u1", "c1", "key-1", "You can't text them.");
    expect(lastUnsent("c1")?.body).toBe("On my way");
    expect(loadUnansweredTexts("u1", "c1")[0]).toEqual({ ...first, failed: true, reason: "You can't text them." });
  });

  it("reads one that an older version stored on its own", () => {
    store.setItem("loonext:composer-send-attempt:u1:c1", JSON.stringify({ ...first, signature: "On my way " }));
    expect(keys()).toEqual(["key-1"]);
  });

  it("stay for as long as the page is open when the browser has no room for them", () => {
    store.setItem = () => { throw new Error("QuotaExceededError"); };
    markTextFailed("u1", "c1", "key-2");
    expect(keys()).toEqual(["key-1", "key-2"]);
    expect(lastUnsent("c1")?.body).toBe("Do you have a dog?");
    closeComposerDrafts();
    openComposerDraftsFor("u1");
    expect(keys()).toEqual([]);
  });
});

describe("#299/#269 — the draft survives the way out", () => {
  /**
   * The debounce that writes one entry per idle moment cancels a pending write
   * on cleanup. Every test here is a way somebody leaves inside that window,
   * which is the one case the draft feature exists for and the one it lost.
   */
  function setup() {
    const store = fakeStorage();
    vi.stubGlobal("localStorage", store);
    let current = {
      conversationId: "conv-1",
      text: "",
      mode: "sms" as const,
      mentions: [] as never[],
    };
    const stop = flushDraftOnExit(() => current);
    return {
      store,
      stop,
      type: (text: string) => {
        current = { ...current, text };
      },
      switchTo: (conversationId: string) => {
        current = { ...current, conversationId };
      },
    };
  }

  it("saves what was typed when the tab is closed or reloaded", () => {
    // THE REPORTED CASE. The app looks broken during a drop, the user reloads,
    // and the reload lands inside the 400ms window they were still typing in.
    const s = setup();
    s.type("can you do Thursday");
    window.dispatchEvent(new Event("pagehide"));

    expect(loadDraft("conv-1")).toBe("can you do Thursday");
    s.stop();
  });

  it("saves when the app is backgrounded on a phone", () => {
    // A tab that is backgrounded and then killed never fires `pagehide` with a
    // visible page, so hiding has to count as leaving.
    const s = setup();
    s.type("on my way");
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));

    expect(loadDraft("conv-1")).toBe("on my way");
    s.stop();
  });

  it("saves when the composer moves to another thread", () => {
    // The third exit, and the quietest: switching threads unmounts the
    // composer, and the half-typed reply to the FIRST customer has to stay
    // with that customer.
    const s = setup();
    s.type("quote is attached");
    s.stop();

    expect(loadDraft("conv-1")).toBe("quote is attached");
  });

  it("writes to the thread that was open, not the one being opened", () => {
    // A flush that read the NEW conversation id would file the previous
    // customer's half-typed reply under the next one — worse than losing it.
    const s = setup();
    s.type("see you at nine");
    s.switchTo("conv-2");
    window.dispatchEvent(new Event("pagehide"));

    expect(loadDraft("conv-2")).toBe("see you at nine");
    expect(loadDraft("conv-1")).toBe("");
    s.stop();
  });

  it("stops listening once the composer is gone", () => {
    // Otherwise every composer ever mounted keeps writing on every page hide.
    const s = setup();
    s.stop();
    s.type("typed after teardown");
    window.dispatchEvent(new Event("pagehide"));

    expect(loadDraft("conv-1")).toBe("");
  });
});

describe("drafts on a shared browser", () => {
  let store: ReturnType<typeof fakeStorage>;

  beforeEach(() => {
    closeComposerDrafts();
    store = fakeStorage();
    vi.stubGlobal("window", { localStorage: store });
    openComposerDraftsFor("u1");
  });

  const attempt = { key: "k", body: "b", media: [] };

  it("removes drafts and unfinished sends on sign-out, and nothing else", () => {
    store.setItem("theme", "dark");
    saveDraft("c1", "half a thought", "note", "2026-12-01T00:00:00Z");
    saveFailedSend("c1", { signature: "s", key: "k" });
    addUnansweredText("u1", "c1", attempt);
    closeComposerDrafts();
    expect([...store.map.keys()]).toEqual(["theme"]);
  });

  it("keeps nothing that is written after sign-out", () => {
    closeComposerDrafts();
    saveDraft("c1", "still in the box");
    addUnansweredText("u1", "c1", attempt);
    expect(store.map.size).toBe(0);
  });

  it("shows the next person none of the last one's drafts", () => {
    saveDraft("c1", "from the first person");
    openComposerDraftsFor("u2");
    expect(loadDraft("c1")).toBe("");
    expect(store.map.size).toBe(0);
  });

  it("removes drafts that name nobody", () => {
    closeComposerDrafts();
    store.setItem("loonext:composer-draft:c1", "whose is this");
    openComposerDraftsFor("u1");
    expect(store.map.size).toBe(0);
  });

  it("keeps a person's own drafts through a reload", () => {
    saveDraft("c1", "on my way");
    const kept = new Map(store.map);
    closeComposerDrafts();
    for (const [key, value] of kept) store.setItem(key, value);
    openComposerDraftsFor("u1");
    expect(loadDraft("c1")).toBe("on my way");
  });
});
