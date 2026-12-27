import { describe, expect, it } from "vitest";

import rows from "../data/app-scopes.json" with { type: "json" };
import { API_KEY_SCOPES } from "./api-keys";
import {
  APP_NEVER,
  APP_SCOPES,
  appMayHold,
  appScopeProblems,
  grantableAppScopes,
  PERSON_APP_DRAFT_SCOPE,
} from "./app-scopes";
import type { AppHolder, AppScopeRow } from "./app-scopes";

const person: AppHolder = { kind: "person", registered: true };
const ownBot: AppHolder = { kind: "company", registered: false };
const registeredBot: AppHolder = { kind: "company", registered: true };
const everyone = [person, { kind: "person", registered: false } as AppHolder, ownBot, registeredBot];
const all = APP_SCOPES.map((row) => row.scope);

const sample = (changes: Record<string, unknown> = {}) => ({
  scope: "tasks:write",
  kind: "write",
  person_app: false,
  company_app: true,
  asks_proof: false,
  registered_apps_only: false,
  ...changes,
});

describe("the list of permissions", () => {
  it("keeps to the floor", () => {
    expect(appScopeProblems(rows)).toEqual([]);
  });

  it("holds every permission an API key has today, so there is one vocabulary", () => {
    for (const scope of API_KEY_SCOPES) expect(all).toContain(scope);
  });

  it("has no permission for anything on the never list", () => {
    for (const scope of all) {
      const [resource, verb] = scope.split(":");
      expect(APP_NEVER).not.toContain(resource);
      expect(APP_NEVER).not.toContain(verb);
    }
  });
});

describe("what the floor refuses in the list", () => {
  it.each([
    ["nothing at all", undefined, /empty or unreadable/],
    ["an empty list", [], /empty or unreadable/],
    ["everything at once", [sample({ scope: "*" })], /not a permission/],
    ["a pattern", [sample({ scope: "tasks:*" })], /not a permission/],
    ["a field nobody defined", [sample({ admin: true })], /not a permission/],
    ["billing", [sample({ scope: "billing:write" })], /no app reaches/],
    ["the team", [sample({ scope: "team:read", kind: "read" })], /no app reaches/],
    ["phone numbers", [sample({ scope: "numbers:write" })], /no app reaches/],
    ["keys", [sample({ scope: "keys:read", kind: "read" })], /no app reaches/],
    ["permanent erasure", [sample({ scope: "contacts:erasure" })], /no app reaches/],
    ["an admin permission", [sample({ scope: "admin:write" })], /no app reaches/],
    ["a write dressed as a read", [sample({ scope: "tasks:read", kind: "write" })], /if and only if it says read/],
    ["a read that writes", [sample({ kind: "read" })], /if and only if it says read/],
    ["a second draft permission", [sample({ kind: "draft" })], /one draft permission/],
    ["a send for an app for one person", [sample({ scope: "messages:send", kind: "send", person_app: true })], /one person change or send/],
    ["a write for an app for one person", [sample({ person_app: true })], /one person change or send/],
    ["a permission nobody can hold", [sample({ company_app: false })], /held by nobody/],
    ["webhooks for a company's own app", [sample({ scope: "webhooks:manage", kind: "manage" })], /registered apps if and only if/],
    ["a registered-only permission that does not manage", [sample({ registered_apps_only: true })], /registered apps if and only if/],
    ["proof for a read", [sample({ scope: "tasks:read", kind: "read", asks_proof: true })], /asks for proof/],
    ["the same permission twice", [sample(), sample()], /listed twice/],
  ])("%s", (_name, list, problem) => {
    expect(appScopeProblems(list).join("; ")).toMatch(problem);
  });
});

describe("who may hold what", () => {
  it("an app for one person holds only reads and the one draft permission", () => {
    const held = all.filter((scope) => appMayHold(person, scope));
    expect(held.length).toBeGreaterThan(1);
    for (const scope of held) {
      expect(scope.endsWith(":read") || scope === PERSON_APP_DRAFT_SCOPE, scope).toBe(true);
    }
    for (const scope of ["messages:send", "messages:send_new", "contacts:write", "tasks:write", "planner:write", "webhooks:manage"]) {
      expect(appMayHold(person, scope), scope).toBe(false);
    }
  });

  it("only an app we register subscribes webhooks through the API", () => {
    expect(appMayHold(ownBot, "webhooks:manage")).toBe(false);
    expect(appMayHold(registeredBot, "webhooks:manage")).toBe(true);
  });

  it("a permission that is not in the list is held by nobody", () => {
    for (const holder of everyone) {
      for (const scope of ["billing:write", "*", "tasks:*", "", "TASKS:READ", "tasks:read "]) {
        expect(appMayHold(holder, scope), scope).toBe(false);
      }
    }
  });

  it("does not believe a row that breaks the floor, even once it is in the list", () => {
    const list = APP_SCOPES as AppScopeRow[];
    const broken: AppScopeRow[] = [
      { scope: "billing:write", kind: "write", person_app: true, company_app: true, asks_proof: false, registered_apps_only: false },
      { scope: "texts:send", kind: "send", person_app: true, company_app: true, asks_proof: false, registered_apps_only: false },
      { scope: "hooks:manage", kind: "manage", person_app: false, company_app: true, asks_proof: false, registered_apps_only: false },
    ];
    list.push(...broken);
    try {
      expect(appMayHold(person, "billing:write")).toBe(false);
      expect(appMayHold(registeredBot, "billing:write")).toBe(false);
      expect(appMayHold(person, "texts:send")).toBe(false);
      expect(appMayHold(ownBot, "hooks:manage")).toBe(false);
    } finally {
      list.length -= broken.length;
    }
    expect(appScopeProblems(APP_SCOPES)).toEqual([]);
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
  });

  it("drops what it does not know, and a write never brings the read with it", () => {
    expect(grantableAppScopes(ownBot, ["tasks:write", "billing:write", "*"], [...all, "billing:write", "*"])).toEqual(["tasks:write"]);
  });

  it("is nothing when nothing is asked or nothing is allowed", () => {
    expect(grantableAppScopes(registeredBot, [], all)).toEqual([]);
    expect(grantableAppScopes(registeredBot, all, [])).toEqual([]);
  });
});
