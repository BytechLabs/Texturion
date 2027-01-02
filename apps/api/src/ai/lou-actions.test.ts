import { describe, expect, it } from "vitest";

import { MEMBER_ROLES, roleHasCapability } from "@loonext/shared";

import { LOU_ACTIONS_AT_ONCE, louActionAreas, louActionList, louActionsTool, louElsewhere, louTheirs } from "./lou-actions";
import { louProposable } from "./lou-card";
import { LOU_TOOL_RESULT_CHARS, LouToolRefusalError } from "./lou-loop";
import { LOU_KEPT_OUT_THINGS, LOU_NEVER, LOU_OPERATIONS, LOU_UNDO_WORDS, louMayBeSetBack, louOperationsFor } from "./lou-operations";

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
    expect(actions[0]?.press).toContain(LOU_UNDO_WORDS);
    expect(JSON.stringify(actions[0]?.body)).toContain("assignee_ids");
  });

  it("says when the same operation takes a press for each one", async () => {
    const { actions } = await ask(["PATCH /v1/tasks/:id", "PATCH /v1/messages/:id", "POST /v1/tasks/:id/tags"]);
    for (const varies of [actions[0], actions[1]]) {
      expect(varies?.press).toMatch(/^stays inside the crew: one press covers a set\. After the press there is an Undo where Loonext can set it back\. Where what it holds can end in a text to a customer.*the person presses for each one$/u);
    }
    // A tag is added, not set: it has no Undo, so none is said.
    expect(actions[2]?.press).toBe("stays inside the crew: one press covers a set");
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
    const { actions, refused } = await ask(["PATCH /v1/tasks/:id", "POST /v1/conversations", "DELETE /v1/on-call/:id"]);
    expect(actions.map((one) => one.name)).toEqual(["PATCH /v1/tasks/:id", "POST /v1/conversations"]);
    const told = JSON.stringify(actions);
    expect(told).toContain('"title"');
    expect(told).toContain('"scope"');
    expect(told).not.toMatch(/"address"|"repeat"|"media"|"template_edited"/u);
    expect(refused).toEqual([{ name: "DELETE /v1/on-call/:id", why: "Loonext cannot show this change to the person in full yet, so it is theirs to do in the app." }]);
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
      'Lou never does this. T9 Changing the plan: Settings, Billing, "Plan". To tell the person, write [[where T9]] on a line of its own.',
      'Lou never does this. T26 Changing somebody\'s role: Settings, Team, "Members". To tell the person, write [[where T26]] on a line of its own.',
    ]);
    // Somebody whose role cannot do it is told who can, and in their own language where the server writes.
    const member = await louActionsTool.run({ names: ["POST /v1/billing/change-plan", "POST /v1/attachments/:id/release"] }, { role: "member", locale: "fr" });
    expect((member as { refused: { why: string }[] }).refused.map((entry) => entry.why)).toEqual([
      "Lou never does this. T9 Changing the plan: only le propriétaire, un administrateur ou un comptable can, in Paramètres, Facturation, « Forfait ». To tell the person, write [[where T9]] on a line of its own.",
      // No app has a place for this one, so none is named.
      "Lou never does this. Letting a file through again that somebody reported as harmful.",
    ]);
  });

  it("says an Undo only of a change that can have one", async () => {
    for (const operation of louProposable("owner")) {
      const { actions } = await ask([operation.op]);
      expect(actions[0]?.press.includes("Undo"), operation.op).toBe(louMayBeSetBack(operation));
      expect(actions[0]?.press, operation.op).not.toMatch(/undone/u);
    }
    expect(louActionList("owner")).not.toMatch(/an Undo|undone/u);
    // One item of a checklist is no record of its own, and what it held is not kept: no Undo is said of it.
    const [item] = (await ask(["PATCH /v1/tasks/:id/checklist/:lineId"])).actions;
    expect(item?.press).toBe("stays inside the crew: one press covers a set");
    const [renamed] = (await ask(["PATCH /v1/tasks/:id"])).actions;
    expect(renamed?.press).toContain("Undo");
    // Marking read, following and muting are a person's own marks, and nothing sets them back.
    const { actions } = await ask(["POST /v1/conversations/:id/read", "PUT /v1/conversations/:id/follow", "PUT /v1/conversations/:id/mute"]);
    expect(actions.map((one) => one.press)).toEqual(Array.from({ length: 3 }, () => "stays inside the crew: one press covers a set"));
  });

  it("says apart what nobody would propose, what is only owed and what a card cannot show yet", async () => {
    const { actions, refused } = await ask(["POST /v1/tasks/enrich", "PATCH /v1/company", "DELETE /v1/on-call/:id"]);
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
    expect(lines.slice(0, 2)).toEqual([
      "Lou never does these. The person does each in the app. To tell them where, write the number of the line that fits on a line of its own, as in [[where T9]].",
      "Loonext writes the sentence: what it is, where, and who can do it where this person cannot. Do not name the place in words of your own.",
    ]);
    // One line for each thing that has a place, and each says where.
    expect(lines.slice(2)).toHaveLength(LOU_KEPT_OUT_THINGS.filter((thing) => thing.setting !== null || thing.place !== null).length);
    // Each with the number it is pointed at by, which is its place in the whole list, so a thing keeps its number for every role.
    for (const line of lines.slice(2)) expect(line).toMatch(/^T[1-9]\d? [A-Z][^:]+: .+\.$/u);
    expect(new Set(lines.slice(2).map((line) => line.split(" ")[0])).size).toBe(lines.length - 2);
    expect(told.not_lous).toContain('T4 Signing one of their own devices out: Settings, Devices, "Your devices".');
    expect(louElsewhere("owner")).toContain('T9 Changing the plan: Settings, Billing, "Plan".');
    expect(told.not_lous).toContain('T9 Changing the plan: only the owner, an admin or a bookkeeper can, in Settings, Billing, "Plan".');
    expect(told.not_lous).toContain('Inviting somebody, and changing or sending an invitation again: only the owner or an admin can, in Settings, Team, "Invite a teammate".');
    expect(told.not_lous).not.toContain("reported as harmful");
    // Words of the list alone: no route, no address, and short enough to read in one go.
    expect(told.not_lous).not.toMatch(/\/v1\/|https?:/u);
    // Whole for every role and language: a tool's answer past the limit is cut, and a cut list would leave places out.
    for (const role of MEMBER_ROLES) {
      for (const locale of ["en", "fr"] as const) {
        expect(JSON.stringify({ about: "elsewhere", not_lous: louElsewhere(role, locale) }).length, `${role} ${locale}`).toBeLessThan(LOU_TOOL_RESULT_CHARS);
      }
    }
    expect(louElsewhere("member")).toBe(told.not_lous);
    // An owner is told no "only", and somebody who reads French gets the names their screen has.
    expect(louElsewhere("owner")).not.toMatch(/: only /u);
    // What owning the workspace closes is said to the owner with what comes first, and to nobody else.
    expect(louElsewhere("owner")).toContain('Leaving the workspace: the owner hands the workspace over or closes it first, then Settings, Account, "Leave workspace".');
    expect(louElsewhere("owner")).toContain("Deleting their account: the owner hands the workspace over or closes it first, then Settings, Account, ");
    expect(louElsewhere("owner").match(/ first, then /gu)).toHaveLength(2);
    for (const role of MEMBER_ROLES.filter((each) => each !== "owner")) expect(louElsewhere(role), role).not.toMatch(/ first, then /u);
    expect(told.not_lous).toContain('Leaving the workspace: Settings, Account, "Leave workspace".');
    // Only the owner cancels, and only an owner or an admin lets an app in, whoever else is shown the page.
    expect(louElsewhere("bookkeeper")).toMatch(/Cancelling the subscription: only the owner can, in Settings, Billing, /u);
    expect(louElsewhere("admin")).toMatch(/Cancelling the subscription: only the owner can, in /u);
    expect(louElsewhere("owner")).toMatch(/Cancelling the subscription: Settings, Billing, /u);
    expect(told.not_lous).toMatch(/Letting another app connect: only the owner or an admin can, in /u);
    expect(louElsewhere("admin")).toMatch(/Letting another app connect: (?!only)/u);
    expect(louElsewhere("owner", "fr")).toContain("Changing the plan: Paramètres, Facturation, « Forfait ».");
    const french = (await louActionsTool.run({ about: "elsewhere" }, { role: "owner", locale: "fr" })) as { not_lous: string };
    expect(french.not_lous).toBe(louElsewhere("owner", "fr"));
  });

  describe("what the person reads where Lou points at one of them", () => {
    const keeping = () => {
      const kept = new Map<number, string>();
      return { kept, told: (number: number, sentence: string) => void kept.set(number, sentence) };
    };

    it("keeps the server's sentence for every line of the list, for that person's role and language", async () => {
      for (const role of MEMBER_ROLES) {
        for (const locale of ["en", "fr"] as const) {
          const { kept, told } = keeping();
          const listed = (await louActionsTool.run({ about: "elsewhere" }, { role, locale, told })) as { not_lous: string };
          const numbers = listed.not_lous.split("\n").slice(2).map((line) => Number(line.split(" ")[0]?.slice(1)));
          // Exactly the lines Lou was shown, each with the sentence for this person.
          expect([...kept.keys()], `${role} ${locale}`).toEqual(numbers);
          expect(kept).toEqual(louTheirs(role, locale));
        }
      }
      const { kept, told } = keeping();
      await louActionsTool.run({ about: "elsewhere" }, { role: "member", locale: "fr", told });
      expect(kept.get(9)).toBe("Changer de forfait, c'est pour le propriétaire, un administrateur ou un comptable : Paramètres, Facturation, « Forfait ».");
      expect(louTheirs("owner").get(9)).toBe('Changing the plan: Settings, Billing, "Plan".');
      expect(louTheirs("member").get(9)).toBe('Changing the plan is for the owner, an admin or a bookkeeper: Settings, Billing, "Plan".');
      expect(louTheirs("owner").get(21)).toBe('Leaving the workspace: the owner hands the workspace over or closes it first. Then: Settings, Account, "Leave workspace".');
      expect(louTheirs("owner", "fr").get(21)).toBe("Quitter l'espace de travail : le propriétaire transmet ou ferme d'abord l'espace de travail. Ensuite : Paramètres, Compte, « Quitter l'espace de travail ».");
      expect(louTheirs("member").get(21)).toBe('Leaving the workspace: Settings, Account, "Leave workspace".');
      // A person is spoken to as you, never of as they.
      expect(louTheirs("owner").get(1)).toBe('Your name, language and theme: Settings, Account, "Name".');
    });

    it("keeps the one sentence where a thing is asked for by its route, and nothing for a thing with no place", async () => {
      const { kept, told } = keeping();
      await louActionsTool.run({ names: ["POST /v1/billing/change-plan", "POST /v1/attachments/:id/release", "PATCH /v1/tasks/:id"] }, { role: "owner", told });
      expect([...kept]).toEqual([[9, 'Changing the plan: Settings, Billing, "Plan".']]);
      // Asked about an area, nothing is kept: Lou was told of none of them.
      const none = keeping();
      await louActionsTool.run({ about: "tasks" }, { role: "owner", told: none.told });
      expect(none.kept.size).toBe(0);
      // And with nobody keeping, the tool answers as ever.
      await expect(louActionsTool.run({ about: "elsewhere" }, { role: "owner" })).resolves.toMatchObject({ about: "elsewhere" });
    });

    it("says nothing in a sentence but the list's own words, for every thing, role and language", () => {
      for (const role of MEMBER_ROLES) {
        for (const locale of ["en", "fr"] as const) {
          const told = louTheirs(role, locale);
          expect(told.size).toBe(LOU_KEPT_OUT_THINGS.filter((thing) => thing.setting !== null || thing.place !== null).length);
          for (const [number, sentence] of told) {
            expect(sentence, `${role} ${locale} T${number}`).toMatch(/^\p{Lu}.*\.$/u);
            expect(sentence).not.toMatch(/\/v1\/|https?:|undefined|null/u);
            // The person is "you". "Their" is said of one thing alone, and there it is a colleague's account.
            expect(/\b(?:their|them|they)\b/u.test(sentence), `${role} ${locale} T${number}`).toBe(locale === "en" && number === 6);
          }
        }
      }
      expect(louTheirs("owner").get(6)).toBe("Confirming a colleague who is getting their account back: the link Loonext emailed for it.");
    });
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

  describe("one call answers the list and what an operation takes", () => {
    interface Both extends Told {
      about?: string;
      operations?: string;
      operations_left_out?: string;
    }
    const both = async (input: Record<string, unknown>, role: (typeof MEMBER_ROLES)[number] = "owner") => (await louActionsTool.run(input, { role })) as Both;

    it("lists the area that was asked about beside what the named operation takes", async () => {
      const told = await both({ about: "conversations", names: ["PATCH /v1/conversations/:id"] });
      expect(told.about).toBe("conversations");
      expect(told.operations).toBe(louActionList("owner", "conversations"));
      // What a model that asked only for the one it guessed would never have seen.
      expect(told.operations).toContain("POST /v1/conversations/:id/notes: ");
      expect(told.operations).toContain("POST /v1/conversations/:id/read: ");
      expect(told.operations).toContain("PUT /v1/conversations/:id/follow: ");
      expect(told.actions.map((one) => one.name)).toEqual(["PATCH /v1/conversations/:id"]);
      expect(told.refused).toEqual([]);
    });

    it("lists the area a wrong name points at, so that the right one is one turn away", async () => {
      const told = await both({ about: "messages", names: ["POST /v1/messages"] });
      expect(told.actions).toEqual([]);
      expect(told.refused).toEqual([{ name: "POST /v1/messages", why: "There is no such operation. Use a name from the list exactly as written." }]);
      expect(told.about).toBe("messages");
      expect(told.operations).toBe(louActionList("owner", "messages"));
      // With no area asked about, the name's own beginning says which list.
      const bare = await both({ names: ["POST /v1/conversations/:id/note"] });
      expect(bare.about).toBe("conversations");
      expect(bare.operations).toContain("POST /v1/conversations/:id/notes: ");
      // The area that was asked about wins over the one a wrong name points at.
      const other = await both({ about: "tasks", names: ["POST /v1/conversations/:id/note"] });
      expect(other.about).toBe("tasks");
      expect(other.operations).toBe(louActionList("owner", "tasks"));
    });

    it("adds no list where none was asked for and every name was right, or where a wrong name points nowhere", async () => {
      expect(Object.keys(await both({ names: ["PATCH /v1/tasks/:id"] }))).toEqual(["actions", "refused"]);
      expect(Object.keys(await both({ names: ["POST /v1/billing/change-plan"] }))).toEqual(["actions", "refused"]);
      expect(Object.keys(await both({ about: "nowhere", names: ["make it so"] }))).toEqual(["actions", "refused"]);
      // The list is the role's own: somebody who may change nothing in an area is shown no list of it.
      const viewer = await both({ about: "templates", names: ["DELETE /v1/templates/:id"] }, "read_only");
      expect(viewer.operations).toBeUndefined();
      expect(viewer.refused).toEqual([{ name: "DELETE /v1/templates/:id", why: "This person's role may not do this." }]);
    });

    it("is never cut: where the list and the shapes are too long together, the list is left out and said so", async () => {
      /** Each answer as what it is: whole with its list, or the list left out because the whole would have been cut. */
      const seen: { where: string; kind: "whole" | "left_out" | "wrong"; long: number; withList: number; said: string | undefined; holds: number }[] = [];
      for (const role of MEMBER_ROLES) {
        const offered = louProposable(role);
        for (const area of louActionAreas(role)) {
          const names = offered.filter((operation) => operation.op.split("/")[2] === area).map((operation) => operation.op);
          for (let from = 0; from < names.length; from += 1) {
            for (const some of [names.slice(from, from + 3), names.slice(from, from + 1)]) {
              const answer = await both({ about: area, names: some }, role);
              const withList = JSON.stringify({ ...answer, operations: louActionList(role, area) }).length;
              const whole = answer.operations === louActionList(role, area);
              const kind = whole ? "whole" : (answer.operations === undefined ? "left_out" : "wrong");
              seen.push({ where: `${role} ${area} ${from}`, kind, long: JSON.stringify(answer).length, withList, said: answer.operations_left_out, holds: answer.actions.length + answer.refused.length });
            }
          }
        }
      }
      expect(seen.filter((one) => one.kind === "wrong")).toEqual([]);
      expect(seen.filter((one) => one.holds === 0)).toEqual([]);
      // Whole means under the limit, and a list is left out only where it would not have fitted, and says so.
      expect(seen.filter((one) => one.kind === "whole" && (one.long > LOU_TOOL_RESULT_CHARS || one.said !== undefined))).toEqual([]);
      expect(seen.filter((one) => one.kind === "left_out" && (one.withList <= LOU_TOOL_RESULT_CHARS || one.said !== "Ask about this area alone for its list."))).toEqual([]);
      // One operation with its area's list nearly always fits: that is the call a model makes.
      expect(seen.filter((one) => one.kind === "whole").length).toBeGreaterThan(seen.length / 2);
      // The list alone always fits, so asking again gets it.
      const lists = MEMBER_ROLES.flatMap((role) => louActionAreas(role).map((area) => JSON.stringify({ about: area, operations: louActionList(role, area) }).length));
      expect(Math.max(...lists)).toBeLessThan(LOU_TOOL_RESULT_CHARS);
    });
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
