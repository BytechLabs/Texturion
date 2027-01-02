/**
 * The ticket on its way into the Allow page: only what the server writes is
 * taken for one, it is kept for one tab and one read, and the browser is sent
 * nowhere but the place the page named.
 */
import { describe, expect, it } from "vitest";

import { keepThroughSignIn, readArrival, takeKept, wayBack } from "./ticket";

const TICKET = `1.${"a".repeat(40)}.${"b".repeat(43)}`;

function store() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, value: string) => void kept.set(name, value),
    removeItem: (name: string) => void kept.delete(name),
  };
}

describe("what an address carries", () => {
  it("is the ticket after the hash", () => {
    expect(readArrival({ hash: `#ticket=${TICKET}`, search: "" })).toEqual({ ticket: TICKET });
  });

  it("is never a ticket from the part a server sees", () => {
    expect(readArrival({ hash: "", search: `?ticket=${TICKET}` })).toBeNull();
  });

  it.each([
    "nothing-like-one",
    `0.${"a".repeat(40)}.${"b".repeat(43)}`,
    `1.${"a".repeat(40)}.${"b".repeat(42)}`,
    `1.${"a".repeat(40)}.${"b".repeat(43)}.more`,
    `1.a b.${"b".repeat(43)}`,
    `1.<script>.${"b".repeat(43)}`,
    "",
  ])("calls a ticket of another shape a link that is not right: %s", (handed) => {
    expect(readArrival({ hash: `#ticket=${encodeURIComponent(handed)}`, search: "?problem=wait" })).toEqual({ problem: "link" });
  });

  it("takes the ticket before a problem, since the server sends one or the other", () => {
    expect(readArrival({ hash: `#ticket=${TICKET}`, search: "?problem=wait" })).toEqual({ ticket: TICKET });
  });

  it("knows the server's two words and no other", () => {
    expect(readArrival({ hash: "", search: "?problem=link" })).toEqual({ problem: "link" });
    expect(readArrival({ hash: "", search: "?problem=wait" })).toEqual({ problem: "wait" });
    expect(readArrival({ hash: "", search: "?problem=%3Cb%3Ehello" })).toBeNull();
    expect(readArrival({ hash: "#problem=wait", search: "" })).toBeNull();
    expect(readArrival({ hash: "", search: "" })).toBeNull();
  });

  it("reads nothing else an address names", () => {
    const arrival = readArrival({ hash: `#ticket=${TICKET}&go_to=https://elsewhere.example&app=Bank`, search: "?go_to=https://elsewhere.example" });
    expect(arrival).toEqual({ ticket: TICKET });
  });
});

describe("the trip through sign-in", () => {
  it("gives the ticket back once", () => {
    const tab = store();
    keepThroughSignIn(tab, TICKET, 1000);
    expect(takeKept(tab, 2000)).toBe(TICKET);
    expect(tab.kept.size).toBe(0);
    expect(takeKept(tab, 2000)).toBeNull();
  });

  it("gives back nothing once the link's ten minutes are over, and keeps it no longer", () => {
    const tab = store();
    keepThroughSignIn(tab, TICKET, 1000);
    expect(takeKept(tab, 1000 + 10 * 60 * 1000)).toBeNull();
    expect(tab.kept.size).toBe(0);
    keepThroughSignIn(tab, TICKET, 1000);
    expect(takeKept(tab, 1000 + 10 * 60 * 1000 - 1)).toBe(TICKET);
  });

  it("gives back nothing that was written from a later time than now", () => {
    const tab = store();
    keepThroughSignIn(tab, TICKET, 5000);
    expect(takeKept(tab, 4999)).toBeNull();
  });

  it.each([
    "not json",
    "null",
    "[]",
    JSON.stringify({ ticket: "nothing-like-one", at: 1 }),
    JSON.stringify({ ticket: TICKET }),
    JSON.stringify({ ticket: TICKET, at: "1" }),
    JSON.stringify({ at: 1 }),
  ])("gives back nothing for what this page did not write, and takes it out: %s", (written) => {
    const tab = store();
    tab.kept.set("loonext:connect-ticket", written);
    expect(takeKept(tab, 2)).toBeNull();
    expect(tab.kept.size).toBe(0);
  });

  it("does without a browser that keeps nothing", () => {
    const refuses = {
      getItem: () => { throw new Error("no storage"); },
      setItem: () => { throw new Error("no storage"); },
      removeItem: () => { throw new Error("no storage"); },
    };
    expect(() => keepThroughSignIn(refuses, TICKET, 1)).not.toThrow();
    expect(takeKept(refuses, 1)).toBeNull();
  });
});

describe("the way back to the app", () => {
  const goTo = "https://sample-assistant.com/api/mcp/auth_callback?code=shown-once&state=abc&iss=https%3A%2F%2Fapi.loonext.test";

  it("is the server's address, letter for letter, at the host the page named", () => {
    expect(wayBack(goTo, "sample-assistant.com")).toBe(goTo);
  });

  it.each([
    ["another host", goTo, "sample-assistant.co"],
    ["a host that only ends the same", "https://evil-sample-assistant.com/x", "sample-assistant.com"],
    ["a port the page did not name", "https://sample-assistant.com:8443/x", "sample-assistant.com"],
    ["a name and a password in front", "https://sample-assistant.com@elsewhere.example/x", "sample-assistant.com"],
    ["no https", "http://sample-assistant.com/x", "sample-assistant.com"],
    ["a script", ["javascript", "alert(1)"].join(":"), "sample-assistant.com"],
    ["a path of our own", "/settings", "sample-assistant.com"],
    ["no address", "", "sample-assistant.com"],
    ["no text", { href: goTo }, "sample-assistant.com"],
    ["nothing", undefined, "sample-assistant.com"],
  ])("is nowhere for %s", (_what, answered, named) => {
    expect(wayBack(answered, named)).toBeNull();
  });
});
