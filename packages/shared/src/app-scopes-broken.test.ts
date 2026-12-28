/**
 * The list of permissions is checked in the build. This is the second line:
 * what the code answers if a broken list reached it anyway.
 */
import { describe, expect, it, vi } from "vitest";

import { APP_SCOPES, appMayHold, appScopeProblems, grantableAppScopes } from "./app-scopes";
import type { AppHolder } from "./app-scopes";

vi.mock("../data/app-scopes.json", () => ({
  default: [
    { scope: "tasks:read", person_app: true, company_app: true },
    { scope: "billing:write", person_app: true, company_app: true },
    { scope: "quotes:write", person_app: false, company_app: true },
    { scope: "contacts:write", person_app: true, company_app: true },
    { scope: "messages:send", person_app: true, company_app: true },
    { scope: "drafts:write", person_app: true, company_app: true },
    { scope: "webhooks:manage", person_app: true, company_app: true, kind: "read" },
    { scope: "tasks:write", person_app: false, company_app: true },
    { scope: "tasks:write", person_app: false, company_app: true },
    { scope: "planner:write", person_app: false, company_app: "yes" },
    null,
  ],
}));


const everyone: AppHolder[] = [
  { kind: "person", subscribesWebhooks: false },
  { kind: "person", subscribesWebhooks: true },
  { kind: "company", subscribesWebhooks: false },
  { kind: "company", subscribesWebhooks: true },
];

describe("a broken list of permissions", () => {
  it("is what this file is reading", () => {
    expect(APP_SCOPES).toHaveLength(11);
    expect(appScopeProblems(APP_SCOPES).length).toBeGreaterThan(5);
  });

  it("gives nobody a row that breaks the floor, is listed twice, or cannot be read", () => {
    const refused = [
      "billing:write",
      "quotes:write",
      "contacts:write",
      "messages:send",
      "drafts:write",
      "webhooks:manage",
      "tasks:write",
      "planner:write",
    ];
    for (const holder of everyone) {
      for (const scope of refused) expect(appMayHold(holder, scope), `${holder.kind} ${scope}`).toBe(false);
      expect(grantableAppScopes(holder, refused, refused)).toEqual([]);
    }
  });

  it("still gives the one sound row to those who may hold it", () => {
    for (const holder of everyone) expect(appMayHold(holder, "tasks:read")).toBe(true);
  });
});
