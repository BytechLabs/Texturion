/**
 * The answers of the steps behind the Allow page: a refusal is one of the
 * server's words or nothing, and an answer of another shape is a failure.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import {
  allowAppRequest,
  APP_REQUEST_REFUSALS,
  lookAtAppRequest,
  refusalOf,
  refuseAppRequest,
  storeAppRequest,
} from "./app-requests";
import { ApiError, parseErrorBody } from "./error";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("./client", () => ({ apiFetch }));

const COMPANY = "0b6f3a52-8a0e-4d0b-9a65-1c2d3e4f5a61";
const REQUEST = "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e2f";
const shown = {
  app: { id: "sample_assistant", name: "Sample Assistant", kind: "person" },
  returns_to: "sample-assistant.com",
  scopes: ["conversations:read"],
  ends_at: new Date(Date.now() + 10 * 60_000).toISOString(),
};

/** The server's own list, read from its source: its module cannot be loaded here. */
function serverRefusals(): string[] {
  const source = readFileSync(join(import.meta.dirname, "../../../../api/src/routes/app-requests.ts"), "utf8");
  const list = /export const APP_REQUEST_REFUSALS = Object\.freeze\(\{(?<rows>[\s\S]*?)\} as const\);/.exec(source)?.groups?.rows ?? "";
  return [...list.matchAll(/^ {2}(?<word>[a-z_]+): \d{3},$/gm)].map((row) => row.groups?.word ?? "");
}

beforeEach(() => {
  apiFetch.mockReset();
});

describe("a refusal", () => {
  it("knows the words the server has, each of them", () => {
    expect(serverRefusals()).toHaveLength(11);
    expect([...APP_REQUEST_REFUSALS]).toEqual(serverRefusals());
  });

  it("is read off the server's own answer", () => {
    for (const word of APP_REQUEST_REFUSALS) {
      expect(refusalOf(parseErrorBody(409, { refused: word }))).toBe(word);
    }
  });

  it.each([
    [{ refused: "allowed" }],
    [{ refused: "toString" }],
    [{ refused: ["ran_out"] }],
    [{ refused: null }],
    [{ error: { code: "conflict", message: "ran_out" } }],
    ["ran_out"],
    [null],
  ])("is nothing for an answer that carries none of them: %j", (body) => {
    expect(refusalOf(parseErrorBody(409, body))).toBeNull();
  });

  it("is nothing for a failure that is no answer of the server's", () => {
    expect(refusalOf(new Error("ran_out"))).toBeNull();
    expect(refusalOf({ refused: "ran_out" })).toBeNull();
    expect(refusalOf(new ApiError("conflict", "ran_out", 409))).toBeNull();
  });
});

describe("the four steps", () => {
  it("looks with the ticket, in the workspace, and stores nothing", async () => {
    apiFetch.mockResolvedValue({ request: shown });
    await expect(lookAtAppRequest(COMPANY, "a-ticket")).resolves.toEqual(shown);
    expect(apiFetch).toHaveBeenCalledExactlyOnceWith("/v1/app-requests/look", { method: "POST", companyId: COMPANY, body: { ticket: "a-ticket" } });
  });

  it("stores with the same ticket and answers the request's id", async () => {
    apiFetch.mockResolvedValue({ request: { id: REQUEST } });
    await expect(storeAppRequest(COMPANY, "a-ticket")).resolves.toBe(REQUEST);
    expect(apiFetch).toHaveBeenCalledExactlyOnceWith("/v1/app-requests", { method: "POST", companyId: COMPANY, body: { ticket: "a-ticket" } });
  });

  it("presses Allow with the numbers chosen, and Cancel with nothing", async () => {
    apiFetch.mockResolvedValue({ go_to: "https://sample-assistant.com/back?code=shown-once" });
    const numbers = { all_numbers: false as const, number_ids: ["a1a1a1a1-0000-4000-8000-000000000001"] };
    await expect(allowAppRequest(COMPANY, REQUEST, numbers)).resolves.toBe("https://sample-assistant.com/back?code=shown-once");
    await expect(refuseAppRequest(COMPANY, REQUEST)).resolves.toBe("https://sample-assistant.com/back?code=shown-once");
    expect(apiFetch.mock.calls).toEqual([
      [`/v1/app-requests/${REQUEST}/allow`, { method: "POST", companyId: COMPANY, body: numbers }],
      [`/v1/app-requests/${REQUEST}/refuse`, { method: "POST", companyId: COMPANY }],
    ]);
  });

  it.each([
    ["nothing", null],
    ["no request", {}],
    ["another kind of app", { request: { ...shown, app: { ...shown.app, kind: "everybody" } } }],
    ["an app without a name", { request: { ...shown, app: { ...shown.app, name: "" } } }],
    ["no permissions", { request: { ...shown, scopes: [] } }],
    ["no place to go back to", { request: { ...shown, returns_to: "" } }],
    ["no end", { request: { ...shown, ends_at: "soon" } }],
    ["a place to go that the look never names", { request: { ...shown, go_to: "https://elsewhere.example" } }],
  ])("fails on a look that answers %s", async (_what, answer) => {
    apiFetch.mockResolvedValue(answer);
    await expect(lookAtAppRequest(COMPANY, "a-ticket")).rejects.toThrow(ZodError);
  });

  it.each([
    ["nothing", undefined],
    ["an id that is none", { request: { id: "1" } }],
    ["more than an id", { request: { id: REQUEST, go_to: "https://elsewhere.example" } }],
  ])("fails on a store that answers %s", async (_what, answer) => {
    apiFetch.mockResolvedValue(answer);
    await expect(storeAppRequest(COMPANY, "a-ticket")).rejects.toThrow(ZodError);
  });

  it.each([
    ["nothing", undefined],
    ["no address", {}],
    ["an empty address", { go_to: "" }],
    ["an address that is no text", { go_to: { href: "https://sample-assistant.com" } }],
  ])("fails on a press that answers %s", async (_what, answer) => {
    apiFetch.mockResolvedValue(answer);
    await expect(allowAppRequest(COMPANY, REQUEST, { all_numbers: true, number_ids: [] })).rejects.toThrow(ZodError);
    await expect(refuseAppRequest(COMPANY, REQUEST)).rejects.toThrow(ZodError);
  });
});
