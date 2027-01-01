/**
 * `scripts/ops/app-switch.mjs` presses our off switches for connected apps (D275).
 *
 * What it will ask for is worked out before it reaches a database, so that is
 * tried here as a plain function. The script itself is then run against a
 * stand-in for the server's way in, where off is asked and back on is refused.
 */
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");
const OPS = join(REPO_ROOT, "scripts", "ops");
const SCRIPT = join(OPS, "app-switch.mjs");

type Args = Record<string, string | boolean | string[]>;
type Asked = { list: true } | { what: string; app: string | null; on: boolean; note: string };

const { switchAsked, registeredAppIds } = (await import(SCRIPT)) as {
  switchAsked: (args: Args, listed: string[]) => Asked;
  registeredAppIds: () => string[];
};
const { OWNERS } = (await import(join(OPS, "database.mjs"))) as { OWNERS: readonly string[] };

const LISTED = ["sample_app", "sample_bot"];

describe("what app-switch is asked for", () => {
  it("names one app or everything, on or off, with why", () => {
    expect(switchAsked({ app: "sample_app", off: true, note: "its maker asked" }, LISTED)).toEqual({
      what: "app",
      app: "sample_app",
      on: false,
      note: "its maker asked",
    });
    expect(switchAsked({ everything: true, on: true, note: " all clear " }, LISTED)).toEqual({
      what: "everything",
      app: null,
      on: true,
      note: "all clear",
    });
    expect(switchAsked({ list: true }, LISTED)).toEqual({ list: true });
  });

  it.each<[string, Args, RegExp]>([
    ["neither an app nor everything", { off: true, note: "sample reason" }, /--app <id> and --everything/],
    ["both an app and everything", { app: "sample_app", everything: true, off: true, note: "sample reason" }, /--app <id> and --everything/],
    ["an app with no id", { app: true, off: true, note: "sample reason" }, /takes an app's id/],
    ["an id that is no id", { app: "Sample App", off: true, note: "sample reason" }, /takes an app's id/],
    ["off for an id that is not in the list", { app: "sample_typo", off: true, note: "sample reason" }, /off for nobody/],
    ["neither on nor off", { app: "sample_app", note: "sample reason" }, /--on and --off/],
    ["both on and off", { app: "sample_app", on: true, off: true, note: "sample reason" }, /--on and --off/],
    ["off with no note", { everything: true, off: true }, /--note/],
    ["on with no note", { everything: true, on: true }, /--note/],
    ["a note that was read as a flag", { everything: true, off: true, note: true }, /--note/],
    ["a note of two letters", { everything: true, off: true, note: "no" }, /--note/],
    ["a note of two lines", { everything: true, off: true, note: "sample\nreason" }, /--note/],
    ["a note longer than the row takes", { everything: true, off: true, note: "x".repeat(201) }, /--note/],
  ])("refuses %s", (_name, args, problem) => {
    expect(() => switchAsked(args, LISTED)).toThrow(problem);
  });

  it("takes any id for back on, so a name that left the list can be put back", () => {
    expect(switchAsked({ app: "sample_gone", on: true, note: "all clear" }, LISTED)).toEqual({
      what: "app",
      app: "sample_gone",
      on: true,
      note: "all clear",
    });
  });

  it("reads the ids from the one list of registered apps", () => {
    const ids = registeredAppIds();
    expect(Array.isArray(ids)).toBe(true);
    expect(ids).not.toContain("everything");
  });

  it("asks only for back on as the database's owner", () => {
    expect([...OWNERS]).toEqual(["app_switch_on", "support_staff_link", "support_staff_leaves", "support_portal_password"]);
  });
});

describe("app-switch over the server's way in", () => {
  let server: Server;
  let origin: string;
  let offNow: unknown[] = [];
  let pressAnswer: string | null = "00000000-0000-4000-8000-000000000000";
  const calls: { path: string; body: unknown }[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      let text = "";
      request.on("data", (chunk: Buffer) => {
        text += chunk.toString("utf8");
      });
      request.on("end", () => {
        const path = new URL(request.url ?? "/", "http://stand-in").pathname;
        calls.push({ path, body: text ? JSON.parse(text) : null });
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify(path.endsWith("/app_switches_now") ? offNow : pressAnswer));
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => {
    server.close();
  });

  async function run(args: string[]) {
    calls.length = 0;
    const env = { PATH: process.env.PATH ?? "", SUPABASE_URL: origin, SUPABASE_SECRET_KEY: "stand-in" };
    try {
      const { stdout, stderr } = await promisify(execFile)(process.execPath, [SCRIPT, ...args], { cwd: REPO_ROOT, env });
      return { ok: true, output: stdout + stderr, calls: [...calls] };
    } catch (error) {
      const failed = error as { stdout?: string; stderr?: string };
      return { ok: false, output: `${failed.stdout ?? ""}${failed.stderr ?? ""}`, calls: [...calls] };
    }
  }

  const OFF = ["--everything", "--off", "--note", "sample-why-marker"];

  it("writes nothing on a dry run", async () => {
    offNow = [];
    const { ok, output, calls: seen } = await run(OFF);
    expect(ok).toBe(true);
    expect(output).toContain("Nothing was written");
    expect(seen.map((call) => call.path)).toEqual(["/rest/v1/rpc/app_switches_now"]);
  });

  it("presses off with why, and never prints why", async () => {
    offNow = [];
    const { ok, output, calls: seen } = await run([...OFF, "--apply"]);
    expect(ok).toBe(true);
    expect(seen).toEqual([
      { path: "/rest/v1/rpc/app_switches_now", body: {} },
      {
        path: "/rest/v1/rpc/app_switch_off",
        body: { p_what: "everything", p_registered_app: null, p_reason: "sample-why-marker" },
      },
    ]);
    expect(output).not.toContain("sample-why-marker");
  });

  it("says which sign-in pressed what is off", async () => {
    offNow = [{ what: "app", registered_app: "sample_gone", off_at: "2026-12-27T00:00:00Z", off_by: "api_server" }];
    const { output } = await run(["--list"]);
    expect(output).toContain("what=app  app=sample_gone  off_at=2026-12-27T00:00:00Z  by=api_server");
  });

  it("does not say off when the database answers with no row", async () => {
    offNow = [];
    pressAnswer = null;
    const { ok, output } = await run([...OFF, "--apply"]);
    pressAnswer = "00000000-0000-4000-8000-000000000000";
    expect(ok).toBe(false);
    expect(output).toContain("is NOT off");
    expect(output).not.toContain("is off.");
  });

  it("does not press what is off already", async () => {
    offNow = [{ what: "everything", registered_app: null, off_at: "2026-12-27T00:00:00Z" }];
    const { ok, output, calls: seen } = await run([...OFF, "--apply"]);
    expect(ok).toBe(true);
    expect(output).toContain("off already");
    expect(seen).toHaveLength(1);
  });

  it("does not put a switch back on from the server's way in", async () => {
    offNow = [{ what: "everything", registered_app: null, off_at: "2026-12-27T00:00:00Z" }];
    const { ok, output, calls: seen } = await run(["--everything", "--on", "--note", "sample-why-marker", "--apply"]);
    expect(ok).toBe(false);
    expect(output).toContain("database owner's");
    expect(seen.map((call) => call.path)).toEqual(["/rest/v1/rpc/app_switches_now"]);
  });

  it("says so when asked to put back on what is not off", async () => {
    offNow = [];
    const { ok, output } = await run(["--everything", "--on", "--note", "sample-why-marker", "--apply"]);
    expect(ok).toBe(false);
    expect(output).toContain("is not off");
  });

  it("asks the database nothing for an app that is not in the list", async () => {
    const { ok, output, calls: seen } = await run(["--app", "sample_typo", "--off", "--note", "sample-why-marker", "--apply"]);
    expect(ok).toBe(false);
    expect(output).toContain("off for nobody");
    expect(seen).toEqual([]);
  });
});
