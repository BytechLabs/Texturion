/**
 * The list of what Lou may propose is only worth having while it is the server's own.
 *
 * Two readings of the server are compared with it here. The mounted app says which
 * routes exist, so a new route that changes something cannot ship unlisted. The route
 * sources say which capability each one asks for and which schema its handler parses,
 * so a row cannot describe a route more kindly than the route describes itself.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { MEMBER_ROLES, roleHasCapability } from "@loonext/shared";

import { app } from "../index";
import {
  LOU_NEVER,
  LOU_OPERATIONS,
  louOperation,
  louOperationsFor,
  louRequestShape,
} from "./lou-operations";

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
    expect(louOperation("DELETE /v1/members/:id")).toBeUndefined();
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
    expect([...pressesOf("settings.manage", "records.delete")]).toEqual(["careful"]);
  });

  it("offers nothing that takes the team, numbers, billing or ownership", () => {
    const allowed = new Set([
      "conversations.note",
      "conversations.send",
      "conversations.read",
      "settings.manage",
      "records.delete",
    ]);
    for (const operation of LOU_OPERATIONS) {
      expect(allowed.has(operation.capability), operation.op).toBe(true);
    }
    // Only a person's own time off is open to somebody who can read and nothing more.
    expect(
      LOU_OPERATIONS.filter((operation) => operation.capability === "conversations.read").map(
        (operation) => operation.op,
      ),
    ).toEqual(["POST /v1/planner/time-off", "DELETE /v1/planner/time-off/:id"]);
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
