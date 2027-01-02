/**
 * The list of connected apps as the server answers it: an answer of another
 * shape is a failure, a server without the list has nothing connected, and a
 * refusal is one of the server's words or nothing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { APP_CONNECTION_REFUSALS, connectionRefusalOf, listAppConnections, NO_SUCH_ROUTE } from "./app-connections";
import { ApiError, parseErrorBody } from "./error";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("./client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => COMPANY }));

const COMPANY = "0b6f3a52-8a0e-4d0b-9a65-1c2d3e4f5a61";
/** The server's sentence for having no such route, as the test below reads it from the server. */
const SAID = "No such route.";

/** One row, with its times as the database writes them. */
const row = {
  id: "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e2f",
  app: { name: "Sample Assistant", kind: "person" },
  whose: "yours",
  person: null,
  scopes: ["conversations:read"],
  all_numbers: true,
  number_ids: [],
  connected_at: "2026-12-30T14:05:09.123456+00:00",
  expires_at: new Date(Date.now() + 90 * 24 * 3_600_000).toISOString().replace("Z", "+00:00"),
  last_used_at: null,
  state: "on",
  paused_by: null,
  can_pause: true,
  can_turn_on: false,
  can_disconnect: true,
};

/** The server's own list, read from its source: its module cannot be loaded here. */
function serverRefusals(): string[] {
  const source = readFileSync(join(import.meta.dirname, "../../../../api/src/routes/app-connections.ts"), "utf8");
  const list = /export const APP_CONNECTION_REFUSALS = Object\.freeze\(\{(?<rows>[\s\S]*?)\}\);/.exec(source)?.groups?.rows ?? "";
  return [...list.matchAll(/^ {2}(?<word>[a-z_]+): \d{3},$/gm)].map((found) => found.groups?.word ?? "");
}

/** The switch for crew apps, as the server says it to somebody who may not change it. */
const CREW_APPS = { on: false, can_change: false };
/** The server's whole answer: the switch, and the apps. */
const listOf = (...connections: unknown[]) => ({ crew_apps: CREW_APPS, connections });
/** What the page is handed for it. */
const read = (...connections: unknown[]) => ({ connections, crewApps: CREW_APPS });

beforeEach(() => {
  apiFetch.mockReset();
});

describe("the list", () => {
  it("asks for the workspace it was given, and reads a row as the server writes it", async () => {
    apiFetch.mockResolvedValue(listOf(row));
    await expect(listAppConnections(COMPANY)).resolves.toEqual(read(row));
    expect(apiFetch.mock.calls).toEqual([["/v1/app-connections", { companyId: COMPANY }]]);
  });

  it("reads somebody else's app with who it works for, also when their name is not known", async () => {
    const theirs = { ...row, whose: "crew", person: { id: "7a6b5c4d-3e2f-4b3c-9e8f-3f2b7c1e6d5a", name: null } };
    apiFetch.mockResolvedValue(listOf(theirs, { ...row, app: { name: null, kind: "own" }, whose: "company" }));
    const { connections } = await listAppConnections(COMPANY);
    expect(connections.map(({ person, app }) => [person?.name, app.name])).toEqual([[null, "Sample Assistant"], [undefined, null]]);
  });

  it("has nothing connected when the server has no such list yet, in the server's own words for that", async () => {
    const server = readFileSync(join(import.meta.dirname, "../../../../api/src/index.ts"), "utf8");
    const said = /app\.notFound\(\(c\) => errorResponse\(c, "not_found", "(?<words>[^"]+)"\)\);/.exec(server)?.groups?.words;
    expect(said).toBe(SAID);
    expect(said).toMatch(NO_SUCH_ROUTE);
    apiFetch.mockRejectedValue(parseErrorBody(404, { error: { code: "not_found", message: said } }));
    // Nothing connected, and no switch: the page has no card for it.
    await expect(listAppConnections(COMPANY)).resolves.toEqual({ connections: [], crewApps: null });
  });

  it.each([
    ["with no answer of ours in it", parseErrorBody(404, {})],
    ["that is not text we wrote", parseErrorBody(404, "<html>Not Found</html>")],
    ["about something else", parseErrorBody(404, { error: { code: "not_found", message: "No such connection." } })],
    ["that only starts with the server's words", parseErrorBody(404, { error: { code: "not_found", message: `${SAID} Try another.` } })],
    ["that only ends with the server's words", parseErrorBody(404, { error: { code: "not_found", message: `Sorry. ${SAID}` } })],
    ["with another code", parseErrorBody(404, { error: { code: "forbidden", message: SAID } })],
    ["that carries a refusal", parseErrorBody(404, { refused: "gone" })],
    ["made here and not by the server", new ApiError("not_found", SAID, 404)],
  ])("fails on a not-found %s, since only a server without the list has nothing connected", async (_name, failure) => {
    apiFetch.mockRejectedValue(failure);
    await expect(listAppConnections(COMPANY)).rejects.toBe(failure);
  });

  it("takes the server's words for having no list only with a not-found", async () => {
    const failure = parseErrorBody(500, { error: { code: "not_found", message: SAID } });
    apiFetch.mockRejectedValue(failure);
    await expect(listAppConnections(COMPANY)).rejects.toBe(failure);
  });

  it.each([
    ["somebody else's app that names nobody", { whose: "crew", person: null }],
    ["your own app that names somebody", { whose: "yours", person: { id: "7a6b5c4d-3e2f-4b3c-9e8f-3f2b7c1e6d5a", name: "Sam Carter" } }],
    ["the company's app that names somebody", { whose: "company", app: { name: "Sample Connector", kind: "company" }, person: { id: "7a6b5c4d-3e2f-4b3c-9e8f-3f2b7c1e6d5a", name: null } }],
    ["an app for one person that is the company's", { whose: "company" }],
    ["a bot that is yours", { whose: "yours", app: { name: "Sample Connector", kind: "company" } }],
    ["a workspace's own app that is a crew member's", { whose: "crew", app: { name: "Booking helper", kind: "own" }, person: { id: "7a6b5c4d-3e2f-4b3c-9e8f-3f2b7c1e6d5a", name: null } }],
    ["an app at work that somebody paused", { paused_by: "admin" }],
    ["an app at work that we paused", { paused_by: "us" }],
    ["an app we stopped that somebody paused", { state: "paused_by_us", paused_by: "admin" }],
    ["an app we stopped that nobody paused", { state: "paused_by_us" }],
    ["a paused app that nobody paused", { state: "paused" }],
    ["a paused app that we paused", { state: "paused", paused_by: "us" }],
    ["a bot paused by the person it works for", { whose: "company", app: { name: "Sample Connector", kind: "company" }, state: "paused", paused_by: "person" }],
    ["an app at work that can be turned back on", { can_turn_on: true }],
    ["a bot that the switch for crew apps holds", { whose: "company", app: { name: "Sample Connector", kind: "company" }, state: "crew_apps_off" }],
    ["an app we stopped that can be turned back on", { state: "paused_by_us", paused_by: "us", can_turn_on: true }],
  ])("fails on %s, a row that does not agree with itself", async (_name, changes) => {
    apiFetch.mockResolvedValue(listOf({ ...row, ...changes }));
    await expect(listAppConnections(COMPANY)).rejects.toThrow(ZodError);
  });

  it.each([401, 403, 429, 500, 503])("fails on a %i, and never takes it for an empty list", async (status) => {
    const failure = new ApiError("internal_error", "No", status);
    apiFetch.mockRejectedValue(failure);
    await expect(listAppConnections(COMPANY)).rejects.toBe(failure);
  });

  it("fails on a failure that is not the server's answer", async () => {
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(listAppConnections(COMPANY)).rejects.toThrow(TypeError);
  });

  it.each([
    ["no list at all", {}],
    ["a list under another name", { data: [row] }],
    ["something beside the list", { ...listOf(row), more: true }],
    ["no switch for crew apps", { connections: [row] }],
    ["a switch that does not say whether it is on", { crew_apps: { can_change: true }, connections: [row] }],
    ["a switch that does not say whether it can be changed", { crew_apps: { on: true }, connections: [row] }],
    ["a switch with a word where yes or no goes", { crew_apps: { on: "yes", can_change: true }, connections: [row] }],
    ["a switch with more said about it", { crew_apps: { on: true, can_change: true, changed_by: "Sam" }, connections: [row] }],
    ["a field nobody wrote here", listOf({ ...row, secret: "sample" })],
    ["a missing field", listOf({ ...row, can_disconnect: undefined })],
    ["a state this page has no sign for", listOf({ ...row, state: "asleep" })],
    ["an owner this page has no place for", listOf({ ...row, whose: "theirs" })],
    ["a kind this page does not know", listOf({ ...row, app: { name: "Sample Assistant", kind: "robot" } })],
    ["a kind this page does not know, for the company", listOf({ ...row, whose: "company", app: { name: "Sample Assistant", kind: "robot" } })],
    ["an app with an empty name", listOf({ ...row, app: { name: "", kind: "person" } })],
    ["an app with more said about it", listOf({ ...row, app: { name: "Sample Assistant", kind: "person", client_id: "sample" } })],
    ["an id that is not one", listOf({ ...row, id: "1" })],
    ["a time that is not one", listOf({ ...row, connected_at: "yesterday" })],
    ["a word where yes or no goes", listOf({ ...row, can_disconnect: "yes" })],
    ["a row that does not say whether it can be paused", listOf({ ...row, can_pause: undefined })],
    ["a row that does not say whether it can be turned back on", listOf({ ...row, can_turn_on: undefined })],
    ["a row that does not say whose pause it is", listOf({ ...row, paused_by: undefined })],
    ["a pause by somebody this page has no words for", listOf({ ...row, state: "paused", paused_by: "owner" })],
    ["numbers that are not ids", listOf({ ...row, number_ids: ["+14165550134"] })],
    ["a person with more said about them", listOf({ ...row, person: { id: row.id, name: "Sam", email: "sam@example.com" } })],
    ["nothing", null],
  ])("fails on %s", async (_what, answer) => {
    apiFetch.mockResolvedValue(answer);
    await expect(listAppConnections(COMPANY)).rejects.toThrow(ZodError);
  });
});

describe("a row that is paused", () => {
  it.each([
    ["by the person it works for, who may turn it back on", { state: "paused", paused_by: "person", can_pause: false, can_turn_on: true }],
    ["by somebody who runs the workspace, which is not this person's to lift", { state: "paused", paused_by: "admin", can_pause: false, can_turn_on: false }],
    ["by us", { state: "paused_by_us", paused_by: "us", can_pause: false, can_turn_on: false }],
    ["and ran out", { state: "ran_out", paused_by: "admin", can_pause: false, can_turn_on: true }],
    ["in effect, held by the switch for crew apps", { state: "crew_apps_off", paused_by: null, can_pause: true, can_turn_on: false }],
    ["by its person and held by the switch as well", { state: "crew_apps_off", paused_by: "person", can_pause: false, can_turn_on: false }],
    ["by a crew member, over which this person may pause", { whose: "crew", person: { id: "7a6b5c4d-3e2f-4b3c-9e8f-3f2b7c1e6d5a", name: "Sam Carter" }, state: "paused", paused_by: "person", can_pause: true, can_turn_on: false }],
  ])("is read %s", async (_name, changes) => {
    apiFetch.mockResolvedValue(listOf({ ...row, ...changes }));
    await expect(listAppConnections(COMPANY)).resolves.toEqual(read({ ...row, ...changes }));
  });
});

describe("the switch for crew apps", () => {
  it.each([
    { on: true, can_change: true },
    { on: false, can_change: true },
    { on: true, can_change: false },
    { on: false, can_change: false },
  ])("is read as the server says it: %j", async (crewApps) => {
    apiFetch.mockResolvedValue({ crew_apps: crewApps, connections: [] });
    await expect(listAppConnections(COMPANY)).resolves.toEqual({ connections: [], crewApps });
  });
});

describe("a refusal", () => {
  it("knows the words the server has, each of them", () => {
    expect(serverRefusals()).toHaveLength(6);
    expect([...APP_CONNECTION_REFUSALS]).toEqual(serverRefusals());
  });

  it.each([...APP_CONNECTION_REFUSALS])("reads '%s' off the server's answer", (word) => {
    expect(connectionRefusalOf(parseErrorBody(409, { refused: word }))).toBe(word);
  });

  it("is nothing for a word the server does not have, and for any other failure", () => {
    expect(connectionRefusalOf(parseErrorBody(409, { refused: "later" }))).toBeNull();
    expect(connectionRefusalOf(parseErrorBody(500, {}))).toBeNull();
    expect(connectionRefusalOf(new Error("gone"))).toBeNull();
    expect(connectionRefusalOf("gone")).toBeNull();
  });
});
