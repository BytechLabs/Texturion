import { describe, expect, it } from "vitest";

import rows from "../data/app-scopes.json" with { type: "json" };
import { API_KEY_SCOPES } from "./api-keys";
import {
  APP_NEVER,
  APP_SCOPE_KINDS,
  APP_SCOPES,
  appMayHold,
  appScopeKind,
  appScopeProblems,
  grantableAppScopes,
  PERSON_APP_DRAFT_SCOPE,
} from "./app-scopes";
import type { AppHolder, AppScopeRow } from "./app-scopes";

const person: AppHolder = { kind: "person", subscribesWebhooks: false };
const ownBot: AppHolder = { kind: "company", subscribesWebhooks: false };
const subscribingBot: AppHolder = { kind: "company", subscribesWebhooks: true };
const everyone: AppHolder[] = [person, { kind: "person", subscribesWebhooks: true }, ownBot, subscribingBot];
const all = APP_SCOPES.map((row) => row.scope);
const CHANGES = ["messages:send", "messages:send_new", "contacts:write", "tasks:write", "planner:write", "webhooks:manage"];

const sample = (changes: Record<string, unknown> = {}) => ({
  scope: "tasks:write",
  person_app: false,
  company_app: true,
  ...changes,
});

describe("the list of permissions", () => {
  it("keeps to the floor", () => {
    expect(appScopeProblems(rows)).toEqual([]);
  });

  it("holds every permission an API key has today, so there is one vocabulary", () => {
    for (const scope of API_KEY_SCOPES) expect(all).toContain(scope);
  });

  it("lists only permissions that exist", () => {
    for (const scope of all) expect(Object.keys(APP_SCOPE_KINDS)).toContain(scope);
  });

  it("names nothing on the never list, and neither does the fixed list", () => {
    for (const scope of [...Object.keys(APP_SCOPE_KINDS), ...all]) {
      const [resource, verb] = scope.split(":");
      expect(APP_NEVER).not.toContain(resource);
      expect(APP_NEVER).not.toContain(verb);
    }
  });
});

describe("what a permission is comes from its name", () => {
  it.each([
    ["tasks:read", "read"],
    ["tasks:write", "write"],
    ["messages:send", "send"],
    ["messages:send_new", "send"],
    ["drafts:write", "draft"],
    ["webhooks:manage", "manage"],
  ])("%s is a %s", (scope, kind) => {
    expect(appScopeKind(scope)).toBe(kind);
  });

  it.each([
    "*", "tasks:*", "", "tasks", "tasks:read:write", "TASKS:READ", "tasks:read ", " tasks:read",
    "billing:write", "team:read", "numbers:write", "phone_numbers:write", "payment_requests:write",
    "api_keys:read", "users:write", "keys:read", "admin:write", "settings:write",
    "contacts:delete", "contacts:export", "contacts:erasure", "contacts:send", "tasks:manage",
    "messages:write", "drafts:read", "drafts:send", "webhooks:write", "webhooks:read",
    "quotes:write", "calls:write", "conversations:write", "toString", "hasOwnProperty",
    "__proto__:read", "constructor:write",
  ])("%j is no permission", (scope) => {
    expect(appScopeKind(scope)).toBeNull();
    for (const holder of everyone) expect(appMayHold(holder, scope)).toBe(false);
  });

  it("is no permission when it is not text", () => {
    for (const scope of [undefined, null, 5, {}, ["tasks:read"], true]) {
      expect(appScopeKind(scope)).toBeNull();
    }
  });
});

describe("what the floor refuses in the list", () => {
  it.each([
    ["nothing at all", undefined, /empty or unreadable/],
    ["an empty list", [], /empty or unreadable/],
    ["everything at once", [sample({ scope: "*" })], /not something an app can be allowed/],
    ["a pattern", [sample({ scope: "tasks:*" })], /not something an app can be allowed/],
    ["a field nobody defined", [sample({ admin: true })], /not a permission/],
    ["a kind the row gives itself", [sample({ scope: "webhooks:manage", kind: "write" })], /not a permission/],
    ["billing", [sample({ scope: "billing:write" })], /not something an app can be allowed/],
    ["phone numbers", [sample({ scope: "phone_numbers:write" })], /not something an app can be allowed/],
    ["keys", [sample({ scope: "api_keys:read" })], /not something an app can be allowed/],
    ["erasing", [sample({ scope: "contacts:delete" })], /not something an app can be allowed/],
    ["a send for an app for one person", [sample({ scope: "messages:send", person_app: true })], /one person change or send/],
    ["a write for an app for one person", [sample({ person_app: true })], /one person change or send/],
    ["webhooks for an app for one person", [sample({ scope: "webhooks:manage", person_app: true })], /one person change or send/],
    ["a write nobody decided on", [sample({ scope: "quotes:write" })], /not something an app can be allowed/],
    ["drafts for a bot", [sample({ scope: "drafts:write", person_app: true })], /a bot has no such person/],
    ["a permission nobody can hold", [sample({ company_app: false })], /held by nobody/],
    ["the same permission twice", [sample(), sample()], /listed twice/],
  ])("%s", (_name, list, problem) => {
    expect(appScopeProblems(list).join("; ")).toMatch(problem);
  });
});

describe("who may hold what", () => {
  it("an app for one person holds only reads and the one draft permission", () => {
    const held = all.filter((scope) => appMayHold(person, scope));
    expect(held.length).toBeGreaterThan(1);
    expect(held).toContain(PERSON_APP_DRAFT_SCOPE);
    for (const scope of held) {
      expect(scope.endsWith(":read") || scope === PERSON_APP_DRAFT_SCOPE, scope).toBe(true);
    }
    for (const scope of CHANGES) {
      for (const holder of everyone.filter((entry) => entry.kind === "person")) {
        expect(appMayHold(holder, scope), scope).toBe(false);
      }
    }
  });

  it("a bot never drafts, since nobody would confirm it", () => {
    const row = (APP_SCOPES as AppScopeRow[]).find((entry) => entry.scope === PERSON_APP_DRAFT_SCOPE)!;
    row.company_app = true;
    try {
      for (const holder of everyone) expect(appMayHold(holder, PERSON_APP_DRAFT_SCOPE)).toBe(false);
    } finally {
      row.company_app = false;
    }
    expect(appMayHold(ownBot, PERSON_APP_DRAFT_SCOPE)).toBe(false);
    expect(appMayHold(person, PERSON_APP_DRAFT_SCOPE)).toBe(true);
  });

  it("the fixed list cannot be added to while the program runs", () => {
    expect(Object.isFrozen(APP_SCOPE_KINDS)).toBe(true);
  });

  it("only an app whose record says so subscribes webhooks through the API", () => {
    expect(appMayHold(ownBot, "webhooks:manage")).toBe(false);
    expect(appMayHold(subscribingBot, "webhooks:manage")).toBe(true);
  });

  it("says no to a holder it does not know, whatever is asked", () => {
    const strangers = [
      undefined,
      null,
      {},
      { kind: "PERSON" },
      { kind: "Company", subscribesWebhooks: true },
      { kind: "bot", subscribesWebhooks: true },
      { subscribesWebhooks: true },
      { kind: ["company"], subscribesWebhooks: true },
    ] as unknown as AppHolder[];
    for (const holder of strangers) {
      for (const scope of all) expect(appMayHold(holder, scope), `${JSON.stringify(holder)} ${scope}`).toBe(false);
    }
  });

  it("takes only a plain yes for webhooks", () => {
    for (const yes of ["true", "false", 1, {}, [], null, undefined]) {
      const holder = { kind: "company", subscribesWebhooks: yes } as unknown as AppHolder;
      expect(appMayHold(holder, "webhooks:manage"), JSON.stringify(yes)).toBe(false);
    }
  });

  it("does not believe a row that breaks the floor, even once it is in the list", () => {
    const list = APP_SCOPES as AppScopeRow[];
    const broken = [
      { scope: "billing:write", person_app: true, company_app: true },
      { scope: "contacts:write", person_app: true, company_app: true },
      { scope: "messages:send", person_app: true, company_app: true },
      { scope: "webhooks:manage", person_app: true, company_app: true, kind: "read" },
      null,
    ] as unknown as AppScopeRow[];
    list.push(...broken);
    try {
      for (const holder of everyone) expect(appMayHold(holder, "billing:write")).toBe(false);
      // Listed twice now, so nobody holds them until the list is mended.
      for (const holder of everyone) {
        for (const scope of ["contacts:write", "messages:send", "webhooks:manage"]) {
          expect(appMayHold(holder, scope), scope).toBe(false);
        }
      }
      expect(appScopeProblems(APP_SCOPES)).not.toEqual([]);
    } finally {
      list.length -= broken.length;
    }
    expect(appScopeProblems(APP_SCOPES)).toEqual([]);
  });

  it("does not believe a row changed in place either", () => {
    const row = (APP_SCOPES as AppScopeRow[]).find((entry) => entry.scope === "messages:send")!;
    row.person_app = true;
    try {
      for (const holder of everyone) expect(appMayHold(holder, "messages:send")).toBe(false);
    } finally {
      row.person_app = false;
    }
    expect(appMayHold(ownBot, "messages:send")).toBe(true);
  });
});

describe("what an app ends up with", () => {
  it("is never more than it asked for, its kind may hold, or its record allows", () => {
    for (const holder of everyone) {
      const granted = grantableAppScopes(holder, all, all);
      for (const scope of granted) expect(appMayHold(holder, scope), scope).toBe(true);
    }
    expect(grantableAppScopes(ownBot, all, ["tasks:read", "tasks:write"])).toEqual(["tasks:read", "tasks:write"]);
    expect(grantableAppScopes(ownBot, ["tasks:read"], all)).toEqual(["tasks:read"]);
    expect(grantableAppScopes(person, ["messages:send", "tasks:read"], all)).toEqual(["tasks:read"]);
    expect(grantableAppScopes(ownBot, all, all)).not.toContain("webhooks:manage");
  });

  it("drops what it does not know, and a write never brings the read with it", () => {
    expect(
      grantableAppScopes(ownBot, ["tasks:write", "billing:write", "*"], [...all, "billing:write", "*"]),
    ).toEqual(["tasks:write"]);
  });

  it("is nothing when nothing is asked, nothing is allowed, or either is not a list", () => {
    expect(grantableAppScopes(subscribingBot, [], all)).toEqual([]);
    expect(grantableAppScopes(subscribingBot, all, [])).toEqual([]);
    expect(grantableAppScopes(subscribingBot, "tasks:read" as unknown as string[], all)).toEqual([]);
    expect(grantableAppScopes(subscribingBot, all, undefined as unknown as string[])).toEqual([]);
    expect(grantableAppScopes(subscribingBot, [5, null] as unknown as string[], all)).toEqual([]);
  });
});
