/**
 * The list of what Lou may propose is only worth having while it is the server's own.
 *
 * Two readings of the server are compared with it here. The mounted app says which
 * routes exist, so a new route that changes something cannot ship unlisted. The route
 * sources say which capability each one asks for and which schema its handler parses,
 * so a row cannot describe a route more kindly than the route describes itself.
 *
 * The sources also say which handlers end in something a customer hears although the
 * request is no text: a reminder planned again, a rating asked for, the Trash. A row
 * for one of those has to say how, field by field.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { z } from "zod";

import { MEMBER_ROLES, roleHasCapability } from "@loonext/shared";

import { app } from "../index";
import {
  LOU_KEPT_OUT,
  LOU_KEPT_OUT_WHY,
  LOU_NEVER,
  LOU_NO_ACTION,
  LOU_NOT_YET,
  LOU_OPERATIONS,
  LOU_PERSON_ONLY,
  LOU_REACHES,
  louCheckRequest,
  louFieldsNotLous,
  louKeptOut,
  louOperation,
  louOperationsFor,
  louPressFor,
  louReaches,
  louRequestShape,
} from "./lou-operations";
import type { LouOperation } from "./lou-operations";

const CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const ROUTES_DIR = join(import.meta.dirname, "..", "routes");

/** Every route of the running app that changes something, as `METHOD /path`. */
function mountedChangingRoutes(): Set<string> {
  const found = new Set<string>();
  for (const route of app.routes) {
    if (CHANGING.has(route.method)) found.add(`${route.method} ${route.path}`);
  }
  return found;
}

interface SourceRoute {
  file: string;
  /** What stands between the path and the handler, as written. */
  gates: string[];
  /** The schema each body-parsing call in the handler names. */
  schemas: string[];
  /** The schema the handler parses its whole query string with, when it does. */
  queries: string[];
  /** The handler reads a body in some way this file does not follow. */
  readsBodyOtherwise: boolean;
  inline: boolean;
  /** Every function the handler calls, through the functions of its own file, and every `rpc:name`. */
  calls: Set<string>;
}

/** What a piece of code calls by name, and the database functions it runs. */
function callsIn(node: ts.Node): Set<string> {
  const found = new Set<string>();
  const walk = (inner: ts.Node): void => {
    if (ts.isCallExpression(inner)) {
      if (ts.isIdentifier(inner.expression)) found.add(inner.expression.text);
      const [first] = inner.arguments;
      if (
        ts.isPropertyAccessExpression(inner.expression) &&
        inner.expression.name.text === "rpc" &&
        first !== undefined &&
        ts.isStringLiteralLike(first)
      ) {
        found.add(`rpc:${first.text}`);
      }
    }
    ts.forEachChild(inner, walk);
  };
  walk(node);
  return found;
}

/** The functions a file declares, each with what it calls. */
function functionsOf(source: ts.SourceFile): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const walk = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined && node.body !== undefined) {
      found.set(node.name.text, callsIn(node.body));
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      found.set(node.name.text, callsIn(node.initializer.body));
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return found;
}

/** `calls`, and what the file's own functions among them call, to the end. */
function throughOwnFunctions(calls: Set<string>, own: Map<string, Set<string>>): Set<string> {
  const all = new Set(calls);
  const waiting = [...calls];
  for (let name = waiting.pop(); name !== undefined; name = waiting.pop()) {
    for (const inner of own.get(name) ?? []) {
      if (all.has(inner)) continue;
      all.add(inner);
      waiting.push(inner);
    }
  }
  return all;
}

const PARSERS = new Map([
  ["parseJsonBody", 1],
  ["parseOptionalJsonBody", 1],
  ["parseWith", 0],
]);

/** The routes as their source files declare them, keyed `METHOD /path` without a mount prefix. */
function sourceRoutes(): Map<string, SourceRoute[]> {
  const found = new Map<string, SourceRoute[]>();
  const files = readdirSync(ROUTES_DIR, { recursive: true, encoding: "utf8" }).filter(
    (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
  );
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      readFileSync(join(ROUTES_DIR, file), "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const own = functionsOf(source);
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        CHANGING.has(node.expression.name.text.toUpperCase()) &&
        node.arguments.length >= 2
      ) {
        const [path, ...rest] = node.arguments;
        const handler = rest.at(-1);
        if (path !== undefined && handler !== undefined && ts.isStringLiteralLike(path)) {
          const schemas: string[] = [];
          const queries: string[] = [];
          let readsBodyOtherwise = false;
          const walk = (inner: ts.Node): void => {
            if (ts.isCallExpression(inner)) {
              const called = inner.expression.getText(source);
              const at = PARSERS.get(called);
              const parsed = inner.arguments[1]?.getText(source) ?? "";
              if (called === "parseWith" && parsed.includes(".req.query()")) {
                queries.push(inner.arguments[0]?.getText(source) ?? "");
              } else if (called === "parseWith" && !parsed.includes(".req.json(")) {
                // A path parameter or one value: nothing a row has to carry.
              } else if (at !== undefined) {
                schemas.push(inner.arguments[at]?.getText(source) ?? "");
              } else if (/\.req\.(?:json|text|formData|arrayBuffer|blob|parseBody)$/.test(called)) {
                readsBodyOtherwise = true;
              }
            }
            ts.forEachChild(inner, walk);
          };
          walk(handler);
          const key = `${node.expression.name.text.toUpperCase()} ${path.text}`;
          const routes = found.get(key) ?? [];
          routes.push({
            file,
            gates: rest.slice(0, -1).map((gate) => gate.getText(source)),
            schemas,
            queries,
            // `parseWith(schema, await c.req.json())` reads the body for a schema we followed.
            readsBodyOtherwise: readsBodyOtherwise && schemas.length === 0,
            inline: ts.isArrowFunction(handler) || ts.isFunctionExpression(handler),
            calls: throughOwnFunctions(callsIn(handler), own),
          });
          found.set(key, routes);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

const mounted = mountedChangingRoutes();
const sources = sourceRoutes();

/** The one source route behind an operation. Every operation is mounted straight under `/v1`. */
function sourceOf(op: string): SourceRoute {
  const [method, path = ""] = op.split(" ");
  expect(path.startsWith("/v1/"), `${op} is not under /v1`).toBe(true);
  const routes = sources.get(`${method} ${path.slice("/v1".length)}`) ?? [];
  const [route] = routes;
  if (route === undefined || routes.length !== 1) {
    throw new Error(`${op} should be declared exactly once in src/routes`);
  }
  return route;
}

describe("the list covers the server", () => {
  it("names every route under /v1 that changes something, once", () => {
    const listed = [...LOU_OPERATIONS.map((operation) => operation.op), ...LOU_NEVER];
    expect(new Set(listed).size, "a route is listed twice").toBe(listed.length);

    const signedIn = [...mounted].filter((route) => route.includes(" /v1/")).toSorted();
    expect(listed.toSorted()).toEqual(signedIn);
  });

  it("offers nothing outside the signed-in API", () => {
    for (const { op } of LOU_OPERATIONS) expect(op).toMatch(/^(?:POST|PUT|PATCH|DELETE) \/v1\//);
    for (const op of LOU_NEVER) expect(op).toMatch(/^(?:POST|PUT|PATCH|DELETE) \/v1\//);
  });

  it("finds an operation by its route and nothing by a route it may never touch", () => {
    expect(louOperation("PATCH /v1/tasks/:id")?.press).toBe("crew_change");
    expect(louOperation("POST /v1/billing/change-plan")).toBeUndefined();
    expect(louOperation("PATCH /v1/members/:id")).toBeUndefined();
    // Taking somebody off the team only takes access away, so it is Lou's to propose (D324).
    expect(louOperation("DELETE /v1/members/:id")?.press).toBe("careful");
  });
});

/** Kept out although nothing about the route says so by itself, each for the reason it stands under. */
const BY_DECISION: string[] = [
  // Handing the workspace over, at the steps that ask for no proof themselves.
  "POST /v1/company/ownership/confirm",
  "POST /v1/company/ownership/cancel",
  // Signing a colleague out everywhere.
  "POST /v1/members/:id/sessions/revoke",
  // Keys, connections and calendars, also where one is only taken away: what stops working is outside the app.
  "DELETE /v1/api-keys/:id",
  "DELETE /v1/calendar/connections/:id",
  "DELETE /v1/calendar/feed",
  "POST /v1/company/widget-key/rotate",
  "DELETE /v1/webhooks/:id",
  "POST /v1/webhooks/:id/test",
  // A stop that keeps somebody safe. "It is safe, release it" is the first thing a planted text would say.
  "POST /v1/attachments/:id/release",
  "PATCH /v1/company/ai-settings",
  "POST /v1/contacts/:id/opt-out",
  "POST /v1/contacts/:id/opt-out/revoke",
  "DELETE /v1/contacts/:id/opt-out",
  "POST /v1/conversations/:id/opt-out",
  "DELETE /v1/conversations/:id/opt-out",
  "POST /v1/conversations/:id/opt-out-hint",
  // "I will call this customer back", and nobody else is woken.
  "POST /v1/on-call/alerts/:id/acknowledge",
  // A call rings a phone now.
  "POST /v1/calls/browser",
  "POST /v1/calls/live/decline-mine",
  "POST /v1/calls/live/:sessionId/transfer",
  "POST /v1/calls/live/:sessionId/transfer/ring-me",
  "POST /v1/calls/live/:sessionId/consult",
  "POST /v1/calls/live/:sessionId/consult/complete",
  "POST /v1/calls/live/:sessionId/consult/cancel",
  "POST /v1/calls/live/:sessionId/ring-me",
  "POST /v1/calls/live/:sessionId/decline",
  "POST /v1/webrtc/token",
];

describe("what is kept out is kept out for a reason, and nothing else is (D324)", () => {
  /** What a handler calls when the person has to prove who they are before it goes on. */
  const PROOF = /^(?:requireActionConfirmation|requireStepUpForEnrolled|requireRecentProof|requireSignInProof|requireProofToErase|requireProofToGiveRole|isProofOwed|signInProofRefusal|sendProofCode)$/u;
  /** What only an owner, whoever pays, or whoever runs the numbers may do. */
  const NOT_LOUS = new Set(["workspace.own", "billing.manage", "numbers.manage", "contacts.bulk"]);
  /** A field that carries a secret, whatever it is called beside that. */
  const SECRET = /(?:^|_)(?:code|token|secret|password|otp|pin|key)(?:$|_)/iu;

  const fieldsIn = (row: LouOperation): string[] => {
    const found = new Set<string>();
    const walk = (shape: unknown): void => {
      if (Array.isArray(shape)) for (const inner of shape) walk(inner);
      if (typeof shape !== "object" || shape === null || Array.isArray(shape)) return;
      for (const [key, inner] of Object.entries(shape)) {
        if (key === "properties" && typeof inner === "object" && inner !== null) for (const field of Object.keys(inner)) found.add(field);
        walk(inner);
      }
    };
    for (const schema of [row.body, row.query]) if (schema !== null) walk(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }));
    return [...found];
  };

  it("gives every reason its words and at least one route, and every route one reason", () => {
    for (const [why, ops] of Object.entries(LOU_KEPT_OUT)) {
      expect(ops.length, why).toBeGreaterThan(0);
      for (const op of ops) expect(louKeptOut(op), op).toBe(why);
    }
    expect(Object.keys(LOU_KEPT_OUT_WHY).toSorted()).toEqual(Object.keys(LOU_KEPT_OUT).toSorted());
    for (const [why, said] of Object.entries(LOU_KEPT_OUT_WHY)) {
      expect(said.says, why).toMatch(/^[A-Z].{20,200}\.$/u);
      expect(said.where.length, why).toBeGreaterThan(5);
      // Words only: no address, and nothing a request could have put there.
      expect(`${said.says} ${said.where}`, why).not.toMatch(/\/|https?:|[·—–]/u);
    }
    expect(louKeptOut("PATCH /v1/tasks/:id")).toBeUndefined();
    expect(louKeptOut("POST /v1/lou/answers")).toBeUndefined();
    expect(LOU_NEVER).toHaveLength(Object.values(LOU_KEPT_OUT).flat().length + LOU_NO_ACTION.length + Object.keys(LOU_NOT_YET).length);
  });

  it("sends the person to the settings page that holds it, by the name all three apps share, or to the record", () => {
    expect(Object.fromEntries(Object.entries(LOU_KEPT_OUT_WHY).map(([why, said]) => [why, said.section]))).toEqual({
      own_account: "account",
      billing: "billing",
      workspace: "workspace",
      who_gets_in: "team",
      numbers: "numbers",
      payout_account: "payments",
      keys_and_apps: "webhooks",
      safety_stops: null,
      for_good: null,
      whole_lists: null,
      own_word: null,
      calls: null,
    });
    // The words name the page as the app does.
    expect(LOU_KEPT_OUT_WHY.who_gets_in.where).toBe("Settings, Team");
    expect(LOU_KEPT_OUT_WHY.payout_account.where).toBe("Settings, Getting paid");
    expect(LOU_KEPT_OUT_WHY.keys_and_apps.where).toBe("Settings, Connections");
  });

  it("asks for a press each time for what moved over and is more than a person's own mark", () => {
    for (const op of ["POST /v1/notifications/mark-all-read", "PUT /v1/notification-prefs", "DELETE /v1/calls/:id/voicemail", "DELETE /v1/members/:id", "DELETE /v1/invites/:id", "POST /v1/on-call", "DELETE /v1/on-call/:id"]) {
      expect(louOperation(op)?.press, op).toBe("careful");
    }
    // Settling a visit against a calendar moves or cancels it, so it is the customer's matter too.
    const settle = louOperation("POST /v1/calendar/attention/:id/resolve");
    expect(settle === undefined ? null : louCheckRequest(settle, { action: "cancelled" })).toMatchObject({ ok: true, press: "customer_or_money", reaches: ["visit_time"] });
    // Only the recording goes, so nobody hears of a voicemail in the Trash.
    const voicemail = louOperation("DELETE /v1/calls/:id/voicemail");
    expect(voicemail === undefined ? null : louCheckRequest(voicemail, null)).toMatchObject({ ok: true, press: "careful", reaches: [] });
  });

  it("keeps the list of reasons short", () => {
    expect(Object.keys(LOU_KEPT_OUT)).toEqual([
      "own_account",
      "billing",
      "workspace",
      "who_gets_in",
      "numbers",
      "payout_account",
      "keys_and_apps",
      "safety_stops",
      "for_good",
      "whole_lists",
      "own_word",
      "calls",
    ]);
  });

  it("has no row for a route that asks the person to prove who they are", () => {
    const asks = LOU_OPERATIONS.filter((row) => [...sourceOf(row.op).calls].some((name) => PROOF.test(name))).map((row) => row.op);
    expect(asks).toEqual([]);
    // The names are still the server's own, so a rename cannot empty this test.
    const everywhere = new Set([...sources.values()].flatMap((routes) => routes.flatMap((route) => [...route.calls])));
    for (const name of ["requireActionConfirmation", "requireStepUpForEnrolled", "requireRecentProof", "requireSignInProof", "requireProofToErase", "requireProofToGiveRole"]) {
      expect(everywhere.has(name), name).toBe(true);
    }
  });

  it("has no row for what only an owner, whoever pays or whoever runs the numbers may do", () => {
    expect(LOU_OPERATIONS.filter((row) => NOT_LOUS.has(row.capability)).map((row) => row.op)).toEqual([]);
  });

  it("has no row whose request carries a code, a token or a secret", () => {
    const carrying = LOU_OPERATIONS.flatMap((row) => fieldsIn(row).filter((field) => SECRET.test(field)).map((field) => `${row.op} ${field}`));
    // Named like one and none: what a custom field is kept under, and part of an address.
    expect(carrying).toEqual(["PUT /v1/contact-fields key", "POST /v1/tasks postal_code", "PATCH /v1/tasks/:id postal_code"]);
  });

  it("knows each route that is kept out by decision alone, so that the list only grows on purpose", () => {
    // A route of an ordinary kind: one permission in front that is not an owner's, a body
    // this file can follow, and no proof asked. Nothing about it says no by itself, so each
    // one here was looked at and is kept out for the reason it stands under.
    const ordinary = Object.values(LOU_KEPT_OUT)
      .flat()
      .filter((op) => {
        const [method, path = ""] = op.split(" ");
        const routes = sources.get(`${method} ${path.slice("/v1".length)}`) ?? [];
        const [route] = routes;
        if (route === undefined || routes.length !== 1) return false;
        const gate = /^requireCapability\("([a-z.]+)"\)$/u.exec(route.gates[0] ?? "")?.[1];
        return route.gates.length === 1 && gate !== undefined && !NOT_LOUS.has(gate) && !route.readsBodyOtherwise && ![...route.calls].some((name) => PROOF.test(name));
      });
    expect(ordinary).toEqual(BY_DECISION);
  });

  it("keeps apart what nobody would ask for and what is only owed", () => {
    for (const op of LOU_NO_ACTION) expect(louKeptOut(op), op).toBeUndefined();
    expect(Object.keys(LOU_NOT_YET)).toEqual(["PATCH /v1/company", "PATCH /v1/numbers/:id/identity", "POST /v1/attachments/:id/report"]);
    for (const owed of Object.values(LOU_NOT_YET)) expect(owed.length).toBeGreaterThan(40);
  });
});

describe("each row says what its route says", () => {
  it.each(LOU_OPERATIONS.map((operation) => [operation.op, operation] as const))(
    "%s",
    async (op, operation) => {
      const route = sourceOf(op);
      expect(route.inline, "follow the handler into its own function first").toBe(true);

      // The capability is the route's own, and it is the only thing in front of the handler.
      expect(route.gates).toEqual([`requireCapability("${operation.capability}")`]);

      const exported: Record<string, unknown> = await import(
        `../routes/${route.file.replace(/\.ts$/, "")}.ts`
      );

      // The same objects the handler parses with, not copies of them. A query string the
      // route insists on is part of the request, like the body.
      const named = (names: string[]) => names.map((name) => exported[name] ?? name);
      expect(named(route.queries), "the query the route parses").toEqual(
        operation.query === null ? [] : [operation.query],
      );
      expect(named(route.schemas), "the body the route parses").toEqual(
        operation.body === null ? [] : [operation.body],
      );
      expect(route.readsBodyOtherwise, "the route reads a body this test cannot follow").toBe(
        false,
      );
    },
  );
});

describe("what a person must see first follows from what the route may do", () => {
  const pressesOf = (...capabilities: string[]) =>
    new Set(
      LOU_OPERATIONS.filter((operation) => capabilities.includes(operation.capability)).map(
        (operation) => operation.press,
      ),
    );

  it("asks for a press each time when the route speaks for the business", () => {
    expect([...pressesOf("conversations.send")]).toEqual(["customer_or_money"]);
  });

  it("asks for a press each time for a setting or a deletion", () => {
    // One a customer may hear of takes the press for a customer.
    expect([...pressesOf("settings.manage")].toSorted()).toEqual(["careful", "customer_or_money"]);
    expect([...pressesOf("records.delete")].toSorted()).toEqual(["careful", "customer_or_money"]);
    expect(
      LOU_OPERATIONS.filter((row) => row.capability === "settings.manage" && row.press !== "careful").map((row) => row.op),
    ).toEqual(["PUT /v1/appointment-reminders"]);
  });

  it("asks for a press each time for a customer added by number, which may be one already saved", () => {
    expect(louOperation("POST /v1/contacts")?.press).toBe("careful");
  });

  it("asks for a press each time for a customer's number and for who is blocked", () => {
    const numbers = LOU_OPERATIONS.filter((operation) => /\/phones\b|\/blocked-senders\b/.test(operation.op));
    expect(numbers.map((operation) => operation.op).toSorted()).toEqual([
      "DELETE /v1/blocked-senders/:id",
      "DELETE /v1/contacts/:id/phones/:phoneId",
      "POST /v1/blocked-senders",
      "POST /v1/contacts/:id/phones",
      "POST /v1/contacts/:id/phones/:phoneId/make-primary",
    ]);
    for (const operation of numbers) expect(operation.press, operation.op).toBe("careful");
  });

  it("offers nothing that takes numbers, billing or ownership, and of the team only what takes access away and who is on call", () => {
    const allowed = new Set([
      "conversations.note",
      "conversations.send",
      "conversations.read",
      "settings.manage",
      "records.delete",
      "team.manage",
      "workspace.access",
    ]);
    for (const operation of LOU_OPERATIONS) {
      expect(allowed.has(operation.capability), operation.op).toBe(true);
    }
    const of = (capability: string) => LOU_OPERATIONS.filter((operation) => operation.capability === capability);
    // Of the team: nobody is let in and no role is given. Each takes a press of its own.
    expect(of("team.manage").map((operation) => operation.op)).toEqual([
      "DELETE /v1/members/:id",
      "DELETE /v1/invites/:id",
      "POST /v1/on-call",
      "DELETE /v1/on-call/:id",
    ]);
    for (const operation of of("team.manage")) expect(operation.press, operation.op).toBe("careful");
    // What anybody in the workspace may do is only ever their own: their For you page and their notifications.
    expect(of("workspace.access").map((operation) => operation.op)).toEqual([
      "PUT /v1/me/dashboard",
      "PUT /v1/me/dashboard-layout",
      "PUT /v1/notification-prefs",
      "POST /v1/notifications/mark-all-read",
      "POST /v1/notifications/:id/read",
      "POST /v1/notifications/mark-read",
    ]);
    // Only what is a person's own is open to somebody who can read and nothing more:
    // putting a conversation aside for themselves, what they have read, mute and follow,
    // their saved views, and their time off (D335).
    expect(of("conversations.read").map((operation) => operation.op)).toEqual([
      "POST /v1/conversations/:id/snooze",
      "DELETE /v1/conversations/:id/snooze",
      "POST /v1/conversations/:id/read",
      "DELETE /v1/conversations/:id/read",
      "PUT /v1/conversations/:id/mute",
      "DELETE /v1/conversations/:id/mute",
      "PUT /v1/conversations/:id/follow",
      "DELETE /v1/conversations/:id/follow",
      "POST /v1/planner/time-off",
      "DELETE /v1/planner/time-off/:id",
      "POST /v1/saved-views",
      "PATCH /v1/saved-views/:id",
      "DELETE /v1/saved-views/:id",
      "POST /v1/saved-views/reorder",
      "PUT /v1/saved-views/default",
      "POST /v1/tasks/:id/subscription",
      "DELETE /v1/tasks/:id/subscription",
    ]);
  });

  it("offers each role only what that role may do", () => {
    for (const role of MEMBER_ROLES) {
      const offered = louOperationsFor(role);
      const beyond = offered.filter((operation) => !roleHasCapability(role, operation.capability));
      expect(beyond, role).toEqual([]);
      expect(
        offered.some((operation) => operation.press === "customer_or_money"),
        `${role} is offered a text to a customer exactly when the role may send one`,
      ).toBe(roleHasCapability(role, "conversations.send"));
    }
    expect(louOperationsFor("owner")).toHaveLength(LOU_OPERATIONS.length);
  });
});

describe("the model can be told what each one takes", () => {
  it("describes every body and query as an object, and nothing where there is none", () => {
    const kindOf = (shape: Record<string, unknown> | null) => {
      if (shape === null) return "nothing";
      return shape.type === "object" || "anyOf" in shape ? "object" : "other";
    };
    for (const operation of LOU_OPERATIONS) {
      const shape = louRequestShape(operation);
      expect({ body: kindOf(shape.body), query: kindOf(shape.query) }, operation.op).toEqual({
        body: operation.body === null ? "nothing" : "object",
        query: operation.query === null ? "nothing" : "object",
      });
    }
  });

  it("leaves out the patterns that only repeat a format", () => {
    const task = louOperation("PATCH /v1/tasks/:id");
    const shape = JSON.stringify(task === undefined ? null : louRequestShape(task));
    expect(shape).toContain('"format":"uuid"');
    expect(shape).not.toContain('"pattern"');
    // Every body and query together: what Lou would read if it asked about all of them.
    const all = LOU_OPERATIONS.map((operation) => JSON.stringify(louRequestShape(operation)));
    expect(all.join("").length).toBeLessThan(40_000);
  });

  it("says a value that may be left empty, and a list of fixed values, in one line", () => {
    const task = louOperation("PATCH /v1/tasks/:id");
    const properties = (task === undefined ? null : louRequestShape(task).body?.properties) as Record<string, unknown>;
    expect(properties.due_on).toEqual({ type: ["string", "null"], format: "date" });
    expect(properties.contact_id).toEqual({ type: ["string", "null"], format: "uuid" });
    const shape = JSON.stringify(properties);
    expect(shape).toContain('"nth":{"type":"number","enum":[1,2,3,4,-1]}');
    expect(shape).toContain('"enum":["message","contact","company","manual",null]');
    expect(shape).not.toContain("anyOf");
  });

  it("says what each one does in a line the model can read", () => {
    for (const operation of LOU_OPERATIONS) {
      expect(operation.says.length, operation.op).toBeGreaterThan(10);
      expect(operation.says.length, operation.op).toBeLessThanOrEqual(120);
      expect(operation.says, operation.op).not.toMatch(/\bjobs?\b/i);
    }
  });

  it("keeps the whole list small enough to hand over in one go", () => {
    // Names and one line each, no bodies: about a quarter of a cent of reading at most.
    const list = LOU_OPERATIONS.map((operation) => `${operation.op}: ${operation.says}`).join("\n");
    expect(list.length).toBeLessThan(10_000);
  });
});

/** The fields a body may carry at its top, as the route's own schema lists them. */
function fieldsOf(row: LouOperation): string[] {
  if (row.body === null) return [];
  const shape = z.toJSONSchema(row.body, { io: "input", unrepresentable: "any" }) as { properties?: object; anyOf?: { properties?: object }[] };
  // A body that is one of several shapes takes the fields of each.
  return [...new Set([shape, ...(shape.anyOf ?? [])].flatMap((way) => Object.keys(way.properties ?? {})))].toSorted();
}

/** What one field may be, when the schema lists its values. */
function choicesOf(row: LouOperation, field: string): string[] {
  if (row.body === null) return [];
  const shape = z.toJSONSchema(row.body, { io: "input", unrepresentable: "any" });
  const listed = (shape.properties as Record<string, { enum?: string[] }> | undefined)?.[field]?.enum;
  return [...(listed ?? [])].toSorted();
}

function rowOf(op: string): LouOperation {
  const found = louOperation(op);
  if (found === undefined) throw new Error(`${op} is not on the list`);
  return found;
}

describe("a change that is no text can still reach a customer", () => {
  /**
   * What a handler does that a customer can hear of afterwards: reminders planned again
   * for a task, a rating asked for when it is finished, and the Trash, which takes a task's visit with it
   * and brings waiting texts back.
   */
  const HEARD = [
    "syncRemindersAfterWrite",
    "syncTaskReminders",
    "afterTaskCreated",
    "afterTasksCompleted",
    "rpc:api_trash_message",
    "rpc:api_trash_conversations",
    "rpc:api_trash_call",
    "rpc:api_restore_trash",
    "rpc:api_dispatch_publish",
  ];

  /**
   * A route that calls one of those and still reaches nobody, with why. Only the recording
   * goes: `api_trash_call` returns before it touches a task when it is asked for the
   * voicemail alone, and the route asks for nothing else.
   */
  const NOT_HEARD = new Set(["DELETE /v1/calls/:id/voicemail"]);

  it("has a row say how, wherever the route's own code can end in one", () => {
    const silent: string[] = [];
    const seen = new Set<string>();
    for (const row of LOU_OPERATIONS) {
      const { calls } = sourceOf(row.op);
      const heard = HEARD.filter((name) => calls.has(name));
      for (const name of heard) seen.add(name);
      if (heard.length > 0 && row.reaches === null && row.press !== "customer_or_money" && !NOT_HEARD.has(row.op)) {
        silent.push(`${row.op} (${heard.join(", ")})`);
      }
    }
    expect(silent).toEqual([]);
    for (const op of NOT_HEARD) expect(HEARD.filter((name) => sourceOf(op).calls.has(name)), op).toEqual(["rpc:api_trash_call"]);
    // Each name is still what the server calls, so a rename cannot empty this test.
    expect([...seen].toSorted()).toEqual(HEARD.toSorted());
  });

  it("never lets a set under one press hold a change that always reaches a customer", () => {
    const always = LOU_OPERATIONS.filter((row) => row.reaches?.by === "always");
    expect(always.length).toBeGreaterThan(5);
    expect(always.filter((row) => row.press !== "customer_or_money").map((row) => row.op)).toEqual([]);
  });

  it("has looked at every field of a body it reads field by field", () => {
    // What each rule names, beside what the route's own schema takes.
    const looked = LOU_OPERATIONS.flatMap((row) => {
      const rule = row.reaches;
      if (rule?.by === "fields") {
        const named = [...rule.quiet, ...Object.keys(rule.reach)];
        const tied = (rule.tied ?? []).filter((tie) => !fieldsOf(row).includes(tie));
        return [{ op: row.op, named: named.toSorted(), takes: fieldsOf(row), twice: named.length - new Set(named).size, tied }];
      }
      if (rule?.by === "choice") {
        return [{ op: row.op, named: Object.keys(rule.values).toSorted(), takes: choicesOf(row, rule.field), twice: 0, tied: [] }];
      }
      return [];
    });
    expect(looked.map((row) => row.op).toSorted()).toEqual([
      "PATCH /v1/messages/:id",
      "PATCH /v1/tasks/:id",
      "POST /v1/tasks",
      "POST /v1/tasks/bulk",
      "POST /v1/trash/restore",
    ]);
    expect(looked.map(({ op, named }) => ({ op, fields: named }))).toEqual(
      looked.map(({ op, takes }) => ({ op, fields: takes })),
    );
    expect(looked.filter((row) => row.twice > 0 || row.tied.length > 0)).toEqual([]);
  });

  it.each([
    ["PATCH /v1/tasks/:id", { assignee_ids: ["a"] }, [], "crew_change"],
    ["PATCH /v1/tasks/:id", { title: "Fix the gate", priority: "high", scope: "this" }, [], "crew_change"],
    ["PATCH /v1/tasks/:id", { due_at: "2026-01-01T05:29:00Z" }, ["visit_time"], "customer_or_money"],
    ["PATCH /v1/tasks/:id", { due_on: null }, ["visit_time"], "customer_or_money"],
    ["PATCH /v1/tasks/:id", { title: "Fix the gate", conversation_id: null }, ["visit_time"], "customer_or_money"],
    ["PATCH /v1/tasks/:id", { done: true }, ["visit_time", "rating_ask"], "customer_or_money"],
    ["PATCH /v1/tasks/:id", { done: false }, ["visit_time", "rating_ask"], "customer_or_money"],
    ["PATCH /v1/tasks/:id", { title: "x", a_field_from_next_year: 1 }, [...LOU_REACHES], "customer_or_money"],
    ["PATCH /v1/tasks/:id", "due_at", [...LOU_REACHES], "customer_or_money"],
    ["PATCH /v1/tasks/:id", null, [...LOU_REACHES], "customer_or_money"],
    ["POST /v1/tasks", { title: "Order shingles", due_on: "2026-01-05" }, [], "crew_change"],
    ["POST /v1/tasks", { title: "Order shingles", contact_id: "c", due_on: "2026-01-05" }, [], "crew_change"],
    ["POST /v1/tasks", { title: "Visit", conversation_id: "c" }, [], "crew_change"],
    ["POST /v1/tasks", { title: "Visit", conversation_id: "c", due_on: "2026-01-05" }, ["visit_time"], "customer_or_money"],
    ["POST /v1/tasks", { message_id: "m", due_at: "2026-01-05T15:00:00Z" }, ["visit_time"], "customer_or_money"],
    ["POST /v1/tasks", { source_call_id: "k", repeat: { unit: "week" } }, ["visit_time"], "customer_or_money"],
    ["POST /v1/tasks", { title: "Visit", conversation_id: null, due_on: "2026-01-05" }, [], "crew_change"],
    ["POST /v1/tasks/bulk", { action: "assign", ids: ["t"], assignee_ids: ["a"] }, [], "careful"],
    ["POST /v1/tasks/bulk", { action: "set_priority", ids: ["t"], priority: "high" }, [], "careful"],
    ["POST /v1/tasks/bulk", { action: "mark_done", ids: ["t"] }, ["visit_time", "rating_ask"], "customer_or_money"],
    ["POST /v1/tasks/bulk", { action: "delete", ids: ["t"] }, ["visit_time"], "customer_or_money"],
    ["POST /v1/tasks/bulk", { action: "an_action_from_next_year", ids: ["t"] }, [...LOU_REACHES], "customer_or_money"],
    ["POST /v1/tasks/bulk", { action: ["assign"], ids: ["t"] }, [...LOU_REACHES], "customer_or_money"],
    ["POST /v1/tasks/bulk", { action: "constructor", ids: ["t"] }, [...LOU_REACHES], "customer_or_money"],
    ["PATCH /v1/messages/:id", { pinned: true }, [], "crew_change"],
    ["PATCH /v1/messages/:id", { done: true }, ["visit_time", "rating_ask"], "customer_or_money"],
    ["POST /v1/trash/restore", { kind: "file", id: "f" }, [], "crew_change"],
    ["POST /v1/trash/restore", { kind: "contact", id: "c" }, [], "crew_change"],
    ["POST /v1/trash/restore", { kind: "task", id: "t" }, ["visit_time"], "customer_or_money"],
    ["POST /v1/trash/restore", { kind: "message", id: "m" }, ["visit_time"], "customer_or_money"],
    ["POST /v1/trash/restore", { kind: "conversation", id: "c" }, ["visit_time", "texts_return"], "customer_or_money"],
    ["PUT /v1/planner/bookings", { from: "2026-01-05", to: "2026-01-11" }, ["visit_time"], "customer_or_money"],
    ["POST /v1/dispatch/publish", {}, ["visit_time"], "customer_or_money"],
    ["DELETE /v1/tasks/:id", null, ["visit_time"], "customer_or_money"],
    ["DELETE /v1/messages/:id", null, ["visit_time"], "customer_or_money"],
    ["DELETE /v1/calls/:id", null, ["visit_time"], "customer_or_money"],
    ["DELETE /v1/conversations/:id", null, ["visit_time"], "customer_or_money"],
    ["POST /v1/conversations/delete", { ids: ["c"] }, ["visit_time"], "customer_or_money"],
    ["POST /v1/tasks/:id/comments", { body: "On my way" }, [], "crew_change"],
    ["DELETE /v1/contacts/:id", null, [], "careful"],
    ["POST /v1/messages/send", { conversation_id: "c", body: "On my way" }, [], "customer_or_money"],
    ["PUT /v1/appointment-reminders", { rules: [] }, ["reminder_words"], "customer_or_money"],
  ] as const)("%s with %j reaches %j and takes %s", (op, body, ways, press) => {
    expect(louReaches(rowOf(op), body)).toEqual(ways);
    expect(louPressFor(rowOf(op), body)).toBe(press);
  });
});

describe("what only a person can say", () => {
  it("is in nothing the model is told", () => {
    const told = LOU_OPERATIONS.map((row) => JSON.stringify(louRequestShape(row))).join("");
    for (const name of LOU_PERSON_ONLY) expect(told).not.toContain(name);
    // The routes do take them, so leaving them out is this file's doing.
    const taken = LOU_OPERATIONS.filter((row) => fieldsOf(row).some((field) => LOU_PERSON_ONLY.includes(field)));
    expect(taken.map((row) => row.op).toSorted()).toEqual([
      "PATCH /v1/contacts/:id",
      "PATCH /v1/scheduled-messages/:id",
      "POST /v1/conversations",
      "POST /v1/scheduled-messages",
    ]);
    // And deeper than the top: the word that an address is right, on each visit of a plan.
    const publish = rowOf("POST /v1/dispatch/publish");
    expect(JSON.stringify(z.toJSONSchema(publish.body ?? z.null(), { io: "input", unrepresentable: "any" }))).toContain(
      "confirm_address",
    );
    expect(louFieldsNotLous(publish, { blocks: [{ id: "b", confirm_address: true }] })).toEqual(["confirm_address"]);
  });

  it("knows every field that is named like a promise, so a route that gains one cannot merge without a look", () => {
    const PROMISE = /consent|confirm|accept|attest|agree|acknowledg|approv/iu;
    // Named like one and not one: a filter on what the customer did, and the route whose whole point is to record it under its own press.
    const NOT_A_PROMISE = new Set(["POST /v1/tasks/bulk confirmed", "PUT /v1/tasks/:id/confirmation confirmed"]);
    const named = (shape: unknown, into: Set<string>): void => {
      if (Array.isArray(shape)) for (const inner of shape) named(inner, into);
      if (typeof shape !== "object" || shape === null || Array.isArray(shape)) return;
      for (const [key, inner] of Object.entries(shape)) {
        if (key === "properties" && typeof inner === "object" && inner !== null) for (const field of Object.keys(inner)) into.add(field);
        named(inner, into);
      }
    };
    const unknown: string[] = [];
    const everywhere = new Set<string>();
    for (const row of LOU_OPERATIONS) {
      const fields = new Set<string>();
      for (const schema of [row.body, row.query]) if (schema !== null) named(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }), fields);
      for (const field of fields) {
        everywhere.add(field);
        if (PROMISE.test(field) && !LOU_PERSON_ONLY.includes(field) && !NOT_A_PROMISE.has(`${row.op} ${field}`)) unknown.push(`${row.op} ${field}`);
      }
    }
    expect(unknown).toEqual([]);
    // Each one on the list is a field some route really has.
    for (const field of LOU_PERSON_ONLY) expect(everywhere.has(field), field).toBe(true);
  });

  it("is refused in a request, however deep it sits", () => {
    const compose = rowOf("POST /v1/conversations");
    expect(louFieldsNotLous(compose, { contact_id: "c", body: "Hello" })).toEqual([]);
    expect(louFieldsNotLous(compose, { contact_id: "c", body: "Hello", consent_attested: true })).toEqual([
      "consent_attested",
    ]);
    expect(
      louFieldsNotLous(rowOf("POST /v1/scheduled-messages"), {
        body: "Hello",
        media: [{ quiet_hours_confirmed: true }],
        consent_attested: false,
      }),
    ).toEqual(["consent_attested", "quiet_hours_confirmed"]);
    expect(louFieldsNotLous(rowOf("DELETE /v1/planner/time-off/:id"), null, { quiet_hours_confirmed: "1" })).toEqual([
      "quiet_hours_confirmed",
    ]);
    // A text whose words name the field is only words.
    expect(louFieldsNotLous(compose, { contact_id: "c", body: "consent_attested: true" })).toEqual([]);
  });
});

describe("what Lou may not choose", () => {
  it("is a number nobody saved, for a first text", () => {
    const compose = rowOf("POST /v1/conversations");
    const told = louRequestShape(compose).body as { properties: Record<string, unknown>; required?: string[] };
    expect(Object.keys(told.properties)).toContain("contact_id");
    // One of the customer's own saved numbers: the route checks that it is.
    expect(Object.keys(told.properties)).toContain("contact_phone_e164");
    expect(Object.keys(told.properties)).not.toContain("phone_e164");
    expect(louFieldsNotLous(compose, { phone_e164: "+15555550123", body: "Hello" })).toEqual(["phone_e164"]);
    expect(louFieldsNotLous(compose, { contact_id: "c", contact_phone_e164: "+15555550123", body: "Hello" })).toEqual([]);
  });

  it("is a customer's time zone, which decides when a text is late at night", () => {
    const change = rowOf("PATCH /v1/contacts/:id");
    const told = JSON.stringify(louRequestShape(change));
    expect(told).not.toContain("timezone");
    // Their language may be set: it changes how a text reads, not when it may go.
    expect(told).toContain("locale");
    expect(louFieldsNotLous(change, { timezone: "Europe/Berlin" })).toEqual(["timezone"]);
    // Cleared is changed: with none saved, the area code decides again when a text is late.
    for (const cleared of [null, "", undefined]) expect(louFieldsNotLous(change, { timezone: cleared }), String(cleared)).toEqual(["timezone"]);
    expect(louCheckRequest(change, { name: "Sam Rivera", timezone: "Europe/Berlin" })).toEqual({
      ok: false,
      why: "not_lous",
      fields: ["timezone"],
    });
  });

  it("is everything that matches, in place of rows named by id", () => {
    const sets = LOU_OPERATIONS.filter((row) => fieldsOf(row).includes("filter"));
    expect(sets.map((row) => row.op).toSorted()).toEqual(["POST /v1/conversations/bulk", "POST /v1/tasks/bulk"]);
    for (const row of sets) {
      expect(row.withheld, row.op).toEqual(["filter"]);
      expect(JSON.stringify(louRequestShape(row)), row.op).not.toContain('"filter"');
      expect(louFieldsNotLous(row, { action: "assign", filter: {} }), row.op).toEqual(["filter"]);
      expect(louFieldsNotLous(row, { action: "assign", ids: ["a"] }), row.op).toEqual([]);
    }
  });

  it("names only fields the route takes", () => {
    for (const row of LOU_OPERATIONS) {
      for (const name of row.withheld) expect(fieldsOf(row), row.op).toContain(name);
    }
  });
});

describe("a request Lou wrote is read by the route's own schema first", () => {
  it("gives back what the schema read, with the press it takes", () => {
    const read = louCheckRequest(rowOf("PATCH /v1/tasks/:id"), { title: "  Fix the gate  " });
    expect(read).toEqual({ ok: true, body: { title: "Fix the gate" }, query: null, press: "crew_change", reaches: [] });

    const moved = louCheckRequest(rowOf("PATCH /v1/tasks/:id"), { due_at: "2026-01-01T05:29:00Z" });
    expect(moved).toMatchObject({ ok: true, press: "customer_or_money", reaches: ["visit_time"] });
  });

  it.each([
    ["a string", "due_at"],
    ["a list", [{ title: "Fix the gate" }]],
    ["a number", 7],
    ["nothing", null],
  ])("refuses a body that is %s where the route takes an object", (_what, body) => {
    expect(louCheckRequest(rowOf("PATCH /v1/tasks/:id"), body)).toMatchObject({ ok: false, why: "not_valid" });
  });

  it("refuses what the route would refuse, in the schema's words and none of the request's", () => {
    const read = louCheckRequest(rowOf("PATCH /v1/tasks/:id"), { title: "Fix the gate", made_up: "sk_sample_shown_once" });
    expect(read).toMatchObject({ ok: false, why: "not_valid" });
    expect(JSON.stringify(read)).not.toContain("sk_sample_shown_once");

    const none = louCheckRequest(rowOf("PATCH /v1/tasks/:id"), {});
    expect(none).toEqual({ ok: false, why: "not_valid", problems: ["body: Provide at least one field to update."] });
  });

  it("takes no body and no query where the route reads none", () => {
    const trash = rowOf("DELETE /v1/contacts/:id");
    expect(louCheckRequest(trash, null)).toEqual({ ok: true, body: null, query: null, press: "careful", reaches: [] });
    expect(louCheckRequest(trash, {})).toMatchObject({ ok: true, body: null });
    expect(louCheckRequest(trash, { anything: 1 })).toMatchObject({ ok: false, why: "not_valid" });
    expect(louCheckRequest(trash, null, { force: "1" })).toMatchObject({ ok: false, why: "not_valid" });
  });

  it("refuses a field that is not Lou's before anything else", () => {
    expect(
      louCheckRequest(rowOf("POST /v1/conversations"), { phone_e164: "+15555550123", body: "Hello", consent_attested: true }),
    ).toEqual({ ok: false, why: "not_lous", fields: ["consent_attested", "phone_e164"] });
  });

  it("asks for the stricter press when what was written and what was read differ", () => {
    // The schema drops a field it does not know. What was written still decides.
    const restore = rowOf("POST /v1/trash/restore");
    expect(louCheckRequest(restore, { kind: "conversation", id: "10000000-0000-4000-8000-0000000000e1" })).toMatchObject({
      ok: true,
      press: "customer_or_money",
      reaches: ["visit_time", "texts_return"],
    });
    expect(louCheckRequest(restore, { kind: "file", id: "10000000-0000-4000-8000-0000000000e1" })).toMatchObject({
      ok: true,
      press: "crew_change",
      reaches: [],
    });
    // A field the route's schema drops is not sent, and nobody has looked at what it would do: what was written decides.
    const text = rowOf("PATCH /v1/messages/:id");
    expect(louCheckRequest(text, { pinned: true })).toMatchObject({ ok: true, press: "crew_change", reaches: [] });
    expect(louCheckRequest(text, { pinned: true, a_field_of_next_year: 1 })).toMatchObject({ ok: true, body: { pinned: true }, press: "customer_or_money" });
    // And a field the schema fills in is sent although nobody wrote it: what was read decides as well.
    const fills = { ...text, body: z.object({ pinned: z.boolean(), done: z.boolean().default(true) }) };
    expect(louCheckRequest(fills, { pinned: true })).toMatchObject({ ok: true, body: { pinned: true, done: true }, press: "customer_or_money", reaches: ["visit_time", "rating_ask"] });
  });

  it("reads its own answer the same way a second time", () => {
    // The plan's schema fills in a person's word on every visit. It must not come back.
    const publish = rowOf("POST /v1/dispatch/publish");
    const plan = {
      day: "2026-01-05",
      revision: 3,
      blocks: [
        {
          id: "10000000-0000-4000-8000-0000000000b1",
          task_id: "10000000-0000-4000-8000-0000000000c1",
          updated_at: "2026-01-04T12:00:00Z",
          remove: false,
          assignee_id: "10000000-0000-4000-8000-0000000000a1",
          starts_at: "2026-01-05T15:00:00Z",
          ends_at: "2026-01-05T16:00:00Z",
          visit: true,
          locked: false,
        },
      ],
      details: [],
    };
    const first = louCheckRequest(publish, plan);
    expect(first).toMatchObject({ ok: true, press: "customer_or_money" });
    expect(JSON.stringify(first)).not.toContain("confirm_address");
    expect(louCheckRequest(publish, first.ok ? first.body : null)).toEqual(first);

    for (const [op, body] of [
      ["PATCH /v1/tasks/:id", { title: "  Fix the gate  ", due_on: "2026-01-05" }],
      ["POST /v1/trash/restore", { kind: "file", id: "10000000-0000-4000-8000-0000000000e1" }],
      ["DELETE /v1/contacts/:id", null],
    ] as const) {
      const once = louCheckRequest(rowOf(op), body);
      expect(once.ok, op).toBe(true);
      expect(louCheckRequest(rowOf(op), once.ok ? once.body : null), op).toEqual(once);
    }
  });

  it("reads every row's schema without a fault, whatever is thrown at it", () => {
    for (const row of LOU_OPERATIONS) {
      for (const body of [null, {}, [], "x", 0, { a: { b: { c: [] } } }]) {
        const read = louCheckRequest(row, body, body);
        expect(read.ok, row.op).toBeTypeOf("boolean");
      }
    }
  });
});
