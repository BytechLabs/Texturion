/**
 * #301 — the owner's own vocabulary for where customers come from.
 *
 * LS-R3 is the one that decides whether this is safe. A source id is the axis
 * of a report about money, and the FK only says the row exists somewhere — so
 * without a company check a member could file their conversations, or their
 * phone line, under another business's source, and the name would appear in
 * their own report. This is #309's greeting-selection lesson applied before it
 * could be a bug rather than after.
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { ApiError, errorResponse } from "../http/errors";
import { FakeRest } from "../telnyx/test-support";
import { completeEnv, stubFetch } from "../test/support";
import { leadSourcesRoutes } from "./lead-sources";

const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const OTHER_COMPANY = "99999999-0000-4000-8000-000000000099";
const OWNER_ID = "10000000-aaaa-4000-8000-000000000001";
const TRUCK = "eeeeeeee-0000-4000-8000-0000000000f1";
const SIGN = "eeeeeeee-0000-4000-8000-0000000000f2";
const THEIRS = "eeeeeeee-0000-4000-8000-0000000000f9";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const levels = vi.hoisted(() => ({ hidden: null as string[] | null }));
vi.mock("../auth/number-access", () => ({
  resolveNumberAccess: async () => ({ hiddenNumberIds: levels.hidden }),
}));

function buildHarness(sources: Record<string, unknown>[] = [], numbers: Record<string, unknown>[] = []) {
  const env = completeEnv();
  const rest = new FakeRest(env);
  rest.table("lead_sources", {}, [["company_id", "name"]]);
  rest.table("audit_log");
  rest.table("phone_numbers");
  for (const row of numbers) rest.insert("phone_numbers", row);
  for (const row of sources) rest.insert("lead_sources", row);

  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("userId", OWNER_ID);
    c.set("companyId", COMPANY_ID);
    c.set("role", "owner");
    c.set("memberId", "m-1");
    await next();
  });
  app.route("/v1", leadSourcesRoutes);
  app.onError((error, c) => {
    if (error instanceof ApiError) return errorResponse(c, error.code, error.message);
    return c.json({ error: { code: "internal_error", message: String(error) } }, 500);
  });

  stubFetch(rest.route());
  return {
    env,
    rest,
    request: (path: string, init?: RequestInit) =>
      app.request(path, init, env),
  };
}

function json(body: unknown, method = "POST"): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

describe("#301 lead sources", () => {
  it("LS-R1: a workspace starts with nothing, because the list is theirs", async () => {
    // Owner-defined rather than a fixed taxonomy: "Neighbour" matters to a
    // plumber and "Trade counter" to an electrician, and a list we chose
    // would be wrong for both. Suggest, never impose (#298's tag argument).
    const harness = buildHarness();
    const res = await harness.request("/v1/lead-sources");
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: [] });
  });

  it("says which numbers each source is on", async () => {
    const harness = buildHarness(
      [
        { id: TRUCK, company_id: COMPANY_ID, name: "Truck", archived_at: null, created_at: "2026-12-01T00:00:00Z" },
        { id: SIGN, company_id: COMPANY_ID, name: "Yard sign", archived_at: null, created_at: "2026-12-01T00:00:00Z" },
      ],
      [
        { id: "n-1", company_id: COMPANY_ID, lead_source_id: TRUCK },
        { id: "n-2", company_id: COMPANY_ID, lead_source_id: null },
      ],
    );
    const res = await harness.request("/v1/lead-sources");
    const { data } = await res.json<{ data: { name: string; number_ids: string[] }[] }>();
    expect(data.map((row) => [row.name, row.number_ids])).toEqual([
      ["Truck", ["n-1"]],
      ["Yard sign", []],
    ]);
  });

  it("leaves out a number the caller cannot see", async () => {
    levels.hidden = ["n-2"];
    const harness = buildHarness(
      [{ id: TRUCK, company_id: COMPANY_ID, name: "Truck", archived_at: null, created_at: "2026-12-01T00:00:00Z" }],
      [
        { id: "n-1", company_id: COMPANY_ID, lead_source_id: TRUCK },
        { id: "n-2", company_id: COMPANY_ID, lead_source_id: TRUCK },
      ],
    );
    const res = await harness.request("/v1/lead-sources");
    levels.hidden = null;
    await expect(res.json()).resolves.toMatchObject({ data: [{ number_ids: ["n-1"] }] });
  });

  it("takes an archived source off its number", async () => {
    const harness = buildHarness(
      [{ id: TRUCK, company_id: COMPANY_ID, name: "Truck", archived_at: null }],
      [
        { id: "n-1", company_id: COMPANY_ID, lead_source_id: TRUCK },
        { id: "n-2", company_id: COMPANY_ID, lead_source_id: SIGN },
      ],
    );
    const res = await harness.request(`/v1/lead-sources/${TRUCK}`, json({ archived: true }, "PATCH"));
    expect(res.status).toBe(200);
    expect(harness.rest.rows("phone_numbers").map((row) => row.lead_source_id)).toEqual([null, SIGN]);
  });

  it("LS-R2: a name they archived comes back instead of being refused", async () => {
    const harness = buildHarness([
      { id: TRUCK, company_id: COMPANY_ID, name: "Truck", archived_at: "2026-11-01T00:00:00Z", created_at: "2026-10-01T00:00:00Z" },
    ]);
    const res = await harness.request("/v1/lead-sources", json({ name: "truck" }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ id: TRUCK, name: "Truck", archived_at: null });
    expect(harness.rest.rows("lead_sources")).toHaveLength(1);
    expect(harness.rest.rows("lead_sources")[0].archived_at).toBeNull();
  });

  it("LS-R2: a name they already use answers with that source", async () => {
    const harness = buildHarness([
      { id: TRUCK, company_id: COMPANY_ID, name: "Truck", archived_at: null, created_at: "2026-10-01T00:00:00Z" },
    ]);
    const res = await harness.request("/v1/lead-sources", json({ name: "Truck" }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ id: TRUCK });
    expect(harness.rest.rows("audit_log")).toHaveLength(0);
  });

  it("LS-R3: another workspace's source is refused", async () => {
    // THE ONE THAT MATTERS. The FK only says the row exists somewhere, so
    // without this a member could file their own conversations under another
    // business's source and see the name in their own report.
    const harness = buildHarness([
      { id: THEIRS, company_id: OTHER_COMPANY, name: "Theirs", archived_at: null },
    ]);
    const { assertOwnLeadSource } = await import("./lead-sources");
    await expect(
      assertOwnLeadSource(
        { get: () => COMPANY_ID, env: harness.env },
        THEIRS,
      ),
    ).rejects.toThrow(/No such source/);
  });

  it("LS-R4: an archived source takes nothing new, but keeps what it has", async () => {
    // The point of archiving is that the list shrinks while the history
    // stands. Letting new work be filed under a retired name would mean the
    // list never actually shrinks.
    const harness = buildHarness([
      {
        id: TRUCK,
        company_id: COMPANY_ID,
        name: "Truck",
        archived_at: "2026-08-01T00:00:00.000Z",
      },
    ]);
    const { assertOwnLeadSource } = await import("./lead-sources");
    await expect(
      assertOwnLeadSource(
        { get: () => COMPANY_ID, env: harness.env },
        TRUCK,
      ),
    ).rejects.toThrow(/archived/i);
  });

  it("LS-R5: archiving is offered and deleting is not", async () => {
    // A source is the axis of a report about the past, so there is no DELETE
    // on this route at all — the FK refuses it, and this is the supported way
    // out: gone from the picker, kept in the record.
    const harness = buildHarness([
      { id: TRUCK, company_id: COMPANY_ID, name: "Truck", archived_at: null },
    ]);

    const archived = await harness.request(
      `/v1/lead-sources/${TRUCK}`,
      json({ archived: true }, "PATCH"),
    );
    expect(archived.status).toBe(200);
    expect(
      (harness.rest.rows("lead_sources")[0] as { archived_at: string | null })
        .archived_at,
    ).not.toBeNull();

    // And it comes back, because retiring a channel is not a decision anybody
    // should have to be sure about.
    const restored = await harness.request(
      `/v1/lead-sources/${TRUCK}`,
      json({ archived: false }, "PATCH"),
    );
    expect(restored.status).toBe(200);
    expect(
      (harness.rest.rows("lead_sources")[0] as { archived_at: string | null })
        .archived_at,
    ).toBeNull();

    const deleted = await harness.request(`/v1/lead-sources/${TRUCK}`, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(404);
  });

  it("LS-R6: renaming an id that is not ours is a 404, not a rename", async () => {
    const harness = buildHarness([
      { id: THEIRS, company_id: OTHER_COMPANY, name: "Theirs", archived_at: null },
    ]);
    const res = await harness.request(
      `/v1/lead-sources/${THEIRS}`,
      json({ name: "Mine now" }, "PATCH"),
    );
    expect(res.status).toBe(404);
    expect((harness.rest.rows("lead_sources")[0] as { name: string }).name).toBe(
      "Theirs",
    );
  });

  it("LS-R7: every change to the report's axis is on the record", async () => {
    // Renaming or archiving a source silently changes what last quarter looks
    // like, and "who changed what our sources are called" is the question
    // asked the moment two reports disagree.
    const harness = buildHarness();
    await harness.request("/v1/lead-sources", json({ name: "Yard sign" }));
    const actions = harness.rest
      .rows("audit_log")
      .map((row) => (row as { action: string }).action);
    expect(actions).toContain("lead_source.created");
  });
});
