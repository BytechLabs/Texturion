import { describe, expect, it } from "vitest";

import { MEMBER_ROLES, roleHasCapability } from "@loonext/shared";

import { LOU_ACTIONS_AT_ONCE, louActionAreas, louActionList, louActionsTool, louElsewhere } from "./lou-actions";
import { louProposable } from "./lou-card";
import { LOU_TOOL_RESULT_CHARS, LouToolRefusalError } from "./lou-loop";
import { LOU_KEPT_OUT_WHY, LOU_NEVER, LOU_OPERATIONS, louOperationsFor } from "./lou-operations";

interface Told {
  actions: { name: string; does: string; press: string; path_ids: Record<string, unknown>; body: unknown; query: unknown }[];
  refused: { name: string; why: string }[];
}

async function ask(names: unknown, role: (typeof MEMBER_ROLES)[number] = "owner") {
  return (await louActionsTool.run({ names }, { role })) as Told;
}

describe("the list in Lou's instructions", () => {
  it("names every operation an owner may be offered, once", () => {
    const list = louActionList("owner");
    for (const operation of louProposable("owner")) {
      expect(list.split(`${operation.op}: `), operation.op).toHaveLength(2);
    }
  });

  it("names nothing a card cannot show to the person in full", () => {
    const list = louActionList("owner");
    const unlisted = LOU_OPERATIONS.filter((operation) => !list.includes(`${operation.op}: `)).map((operation) => operation.op);
    expect(unlisted).toContain("PUT /v1/planner/bookings");
    expect(unlisted).toContain("POST /v1/trash/restore");
    expect(unlisted).toHaveLength(LOU_OPERATIONS.length - louProposable("owner").length);
    expect(louOperationsFor("owner")).toHaveLength(LOU_OPERATIONS.length);
  });

  it("names nothing Lou never touches", () => {
    const lines = new Set(louActionList("owner").split("\n").map((line) => line.split(": ")[0]));
    expect(LOU_NEVER.filter((op) => lines.has(op))).toEqual([]);
  });

  it("gives each role only what that role may do", () => {
    for (const role of MEMBER_ROLES) {
      const list = louActionList(role);
      const named = LOU_OPERATIONS.filter((operation) => list.includes(`${operation.op}: `));
      expect(named.map((operation) => operation.op), role).toEqual(
        louProposable(role).map((operation) => operation.op),
      );
      expect(list.includes("reaches a customer"), role).toBe(roleHasCapability(role, "conversations.send"));
    }
  });

  it("says what a press means once for each kind, not on every line", () => {
    const list = louActionList("owner");
    expect(list.split("Each of these ")).toHaveLength(4);
    expect(list.length).toBeLessThan(7000);
  });
});

describe("asking what there is in one area", () => {
  it("lists that area's operations and no other's", async () => {
    const told = (await louActionsTool.run({ about: "tags" }, { role: "owner" })) as { about: string; operations: string };
    expect(told.about).toBe("tags");
    expect(told.operations).toContain("PATCH /v1/tags/:id: ");
    expect(told.operations).not.toContain("/v1/tasks");
    expect(told.operations.length).toBeLessThan(louActionList("owner").length / 4);
  });

  it("says which areas there are when the area is not one, and only those of the role", async () => {
    await expect(louActionsTool.run({ about: "billing" }, { role: "member" })).rejects.toThrow(/^Give about, one of: .*tasks.*\. Or give one to three operation names\. For what is in none of these, give about: elsewhere\.$/u);
    await expect(louActionsTool.run({}, { role: "member" })).rejects.toThrow(LouToolRefusalError);
    expect(louActionAreas("owner")).toContain("templates");
    expect(louActionAreas("member")).not.toContain("templates");
    // Somebody who keeps the books reads no conversation. Theirs is only what is anybody's own.
    expect(louActionAreas("bookkeeper")).toEqual(["notifications"]);
    // Every operation is in exactly one area, so nothing can be proposed that no list shows.
    expect(louActionAreas("owner").map((area) => louActionList("owner", area).split("\n").filter((line) => /^[A-Z]+ \/v1\//u.test(line)).length).reduce((sum, count) => sum + count, 0)).toBe(
      louProposable("owner").length,
    );
  });
});

describe("asking what an operation takes", () => {
  it("gives the path ids, the body and what a press means", async () => {
    const { actions, refused } = await ask(["PATCH /v1/tasks/:id"]);
    expect(refused).toEqual([]);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      name: "PATCH /v1/tasks/:id",
      path_ids: { id: { row_of: "tasks" } },
      query: null,
      body: { type: "object" },
    });
    // Nothing Lou is told calls for an id: a record is a row it looked up.
    const told = JSON.stringify(actions[0]);
    expect(told).not.toContain("uuid");
    expect(told).toContain('"assigned_user_id":{"row_of":"person"}');
    expect(told).toContain('"assignee_ids":{"rows_of":"person"}');
    expect(told).toContain('"contact_id":{"row_of":"contacts"}');
    expect(actions[0]?.press).toContain("can be undone");
    expect(JSON.stringify(actions[0]?.body)).toContain("assignee_ids");
  });

  it("says when the same operation takes a press for each one", async () => {
    const { actions } = await ask(["PATCH /v1/tasks/:id", "PATCH /v1/messages/:id", "POST /v1/tasks/:id/tags"]);
    for (const varies of [actions[0], actions[1]]) {
      expect(varies?.press).toMatch(/^stays inside the crew: one press covers a set, and it can be undone\. Where what it holds can end in a text to a customer.*the person presses for each one$/u);
    }
    expect(actions[2]?.press).toBe("stays inside the crew: one press covers a set, and it can be undone");
    // One that always reaches a customer says so once.
    const { actions: always } = await ask(["DELETE /v1/tasks/:id"]);
    expect(always[0]?.press).toBe("reaches a customer or records money: the person presses for each one");
  });

  it("tells of no field that is a person's own word or not Lou's to send", async () => {
    const { actions } = await ask(["POST /v1/conversations", "PATCH /v1/contacts/:id", "POST /v1/messages/send"]);
    expect(actions).toHaveLength(3);
    expect(JSON.stringify(actions)).not.toMatch(/consent_attested|quiet_hours_confirmed|confirm_address|"phone_e164"|"timezone"/u);
    expect(JSON.stringify(actions)).toContain("contact_id");
  });

  it("gives every id a path asks for", async () => {
    const { actions } = await ask(["DELETE /v1/contacts/:id/addresses/:addressId"]);
    expect(actions[0]).toMatchObject({ path_ids: { id: { row_of: "contacts" }, addressId: { row_of: "contact_addresses" } }, body: null, query: null });
  });

  it("tells of no field a card cannot show, and gives no shape for an operation it cannot show", async () => {
    const { actions, refused } = await ask(["PATCH /v1/tasks/:id", "POST /v1/conversations", "DELETE /v1/planner/time-off/:id"]);
    expect(actions.map((one) => one.name)).toEqual(["PATCH /v1/tasks/:id", "POST /v1/conversations"]);
    const told = JSON.stringify(actions);
    expect(told).toContain('"title"');
    expect(told).toContain('"scope"');
    expect(told).not.toMatch(/"address"|"repeat"|"media"|"template_edited"/u);
    expect(refused).toEqual([{ name: "DELETE /v1/planner/time-off/:id", why: "Loonext cannot show this change to the person in full yet, so it is theirs to do in the app." }]);
  });

  it("says a text to a customer needs a press for each one", async () => {
    const { actions } = await ask(["POST /v1/messages/send"]);
    expect(actions[0]?.press).toContain("the person presses for each one");
    expect(actions[0]?.press).toContain("customer");
  });

  it("says Lou never does what is on the never list, and gives no shape for it", async () => {
    const { actions, refused } = await ask(["POST /v1/billing/change-plan", "PATCH /v1/members/:id"]);
    expect(actions).toEqual([]);
    expect(refused.map((entry) => entry.why)).toEqual([
      "Lou never does this. The plan and what Loonext charges for it. The person does it themselves: Settings, Billing.",
      "Lou never does this. Who is let in and what they may do: invitations, roles, who may use which number. The person does it themselves: Settings, Team.",
    ]);
  });

  it("says apart what nobody would propose, what is only owed and what a card cannot show yet", async () => {
    const { actions, refused } = await ask(["POST /v1/tasks/enrich", "PATCH /v1/company", "DELETE /v1/members/:id"]);
    expect(actions).toEqual([]);
    expect(refused.map((entry) => entry.why)).toEqual([
      "This is nothing to propose. Answer from what you looked up.",
      "Lou cannot do this yet, so it is the person's to do in the app.",
      "Loonext cannot show this change to the person in full yet, so it is theirs to do in the app.",
    ]);
  });

  it("says what only the person does and where, so that Lou never only says no", async () => {
    const told = (await louActionsTool.run({ about: "elsewhere" }, { role: "member" })) as { about: string; not_lous: string };
    expect(told.about).toBe("elsewhere");
    const lines = told.not_lous.split("\n");
    expect(lines[0]).toBe("Lou never does these. The person does them themselves in the app, and you may say where.");
    expect(lines.slice(1)).toHaveLength(Object.keys(LOU_KEPT_OUT_WHY).length);
    for (const line of lines.slice(1)) expect(line).toMatch(/\. Where: .+\.$/u);
    expect(told.not_lous).toContain("Where: Settings, Team.");
    // Words of the list alone: no route, no address, and short enough to read in one go.
    expect(told.not_lous).not.toMatch(/\/v1\/|https?:/u);
    expect(told.not_lous.length).toBeLessThan(2000);
    expect(louElsewhere()).toBe(told.not_lous);
  });

  it("refuses an operation the person's role may not do", async () => {
    const role = MEMBER_ROLES.find((candidate) => !roleHasCapability(candidate, "settings.manage"));
    expect(role, "a role without settings.manage").toBeDefined();
    const { actions, refused } = await ask(["DELETE /v1/templates/:id"], role);
    expect(actions).toEqual([]);
    expect(refused).toEqual([{ name: "DELETE /v1/templates/:id", why: "This person's role may not do this." }]);
  });

  it("refuses a made-up name without repeating a long one back", async () => {
    const long = `POST /v1/${"x".repeat(500)}`;
    const { actions, refused } = await ask([long]);
    expect(actions).toEqual([]);
    expect(refused[0]?.name).toHaveLength(80);
    expect(refused[0]?.why).toContain("no such operation");
  });

  it("answers for at most three names, each once", async () => {
    const { actions } = await ask([
      "POST /v1/tasks",
      "POST /v1/tasks",
      "PATCH /v1/tasks/:id",
      "POST /v1/contacts",
      "PATCH /v1/contacts/:id",
    ]);
    expect(actions.map((action) => action.name)).toEqual([
      "POST /v1/tasks",
      "PATCH /v1/tasks/:id",
      "POST /v1/contacts",
    ]);
    expect(actions).toHaveLength(LOU_ACTIONS_AT_ONCE);
  });

  it("asks for names when given none", async () => {
    for (const names of [undefined, [], "PATCH /v1/tasks/:id", [1, 2]]) {
      await expect(louActionsTool.run({ names }, { role: "owner" })).rejects.toBeInstanceOf(
        LouToolRefusalError,
      );
    }
  });

  it("keeps each name and its line short", () => {
    const sizes = LOU_OPERATIONS.map(
      (operation) => JSON.stringify({ name: operation.op, does: operation.says }).length,
    );
    expect(Math.max(...sizes)).toBeLessThan(400);
  });

  it("never returns more than Lou reads at once, whichever three are asked", async () => {
    const lengths = await Promise.all(
      LOU_OPERATIONS.map(async (operation) => JSON.stringify(await ask([operation.op])).length),
    );
    const longestThree = lengths.toSorted((a, b) => b - a).slice(0, LOU_ACTIONS_AT_ONCE);
    expect(longestThree.reduce((sum, length) => sum + length, 0)).toBeLessThan(LOU_TOOL_RESULT_CHARS);
  });
});
