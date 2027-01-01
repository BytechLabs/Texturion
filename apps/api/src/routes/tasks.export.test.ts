/**
 * #745: exporting the task list downloads the tasks on it as a spreadsheet, at once.
 * Nothing goes through the data export queue.
 */
import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { companyContext } from "../auth/company";
import { jwtAuth } from "../auth/jwt";
import type { AppEnv } from "../context";
import type { Env } from "../env";
import { ApiError, errorResponse } from "../http/errors";
import { restMatch, rpcMatch, stubRoute } from "../test/messaging-support";
import { authorizeRoute, completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { FetchRoute, TestAuth } from '../test/support';
import { parseCsv } from "./core/csv";
import { tasksRoutes } from "./tasks";

const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const USER_ID = "11111111-0000-4000-8000-000000000011";
const SAM = "22222222-0000-4000-8000-000000000022";
const ALEX = "33333333-0000-4000-8000-000000000033";
const TAG_ID = "7a7a7a7a-0000-4000-8000-0000000000aa";

let auth: TestAuth;
const env: Env = completeEnv();

const app = (() => {
  const a = new Hono<AppEnv>();
  a.use("/v1/*", jwtAuth());
  a.use("/v1/*", companyContext());
  a.route("/v1", tasksRoutes);
  a.onError((error, c) =>
    error instanceof ApiError
      ? errorResponse(c, error.code, error.message)
      : c.json({ error: { code: "internal_error", message: String(error) } }, 500),
  );
  return a;
})();

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function get(path: string): Promise<Response> {
  return app.fetch(
    new Request(`https://api.loonext.com${path}`, {
      headers: { Authorization: `Bearer ${await auth.token()}`, "X-Company-Id": COMPANY_ID },
    }),
    env,
  );
}

function task(over: Record<string, unknown> = {}) {
  return {
    title: "Replace the flue",
    description: "Customer says it whistles",
    priority: "normal",
    due_at: null,
    due_on: null,
    visit_at: null,
    done_state: null,
    addr_street: null,
    addr_unit: null,
    addr_city: null,
    addr_state: null,
    addr_postal_code: null,
    linked_contact: null,
    thread: { contact_phone_e164: "+14155559001", contact: { name: "Dana Reed" } },
    people: [],
    labels: [],
    ...over,
  };
}

function world(options: { role?: string; tasks?: unknown[]; company?: object } = {}) {
  const role = options.role ?? "owner";
  const tasks = stubRoute(restMatch(env, "GET", "tasks"), (call) => {
    const first = Number(call.url.searchParams.get("offset") ?? 0);
    const count = Number(call.url.searchParams.get("limit") ?? 1000);
    return (options.tasks ?? [task()]).slice(first, first + count);
  });
  const audit = stubRoute(restMatch(env, "POST", "audit_log"), () => []);
  const queue = stubRoute(rpcMatch(env, "request_data_export"), () => ({}));
  const routes: FetchRoute[] = [
    jwksRoute(auth),
    authorizeRoute(env, { id: USER_ID, role }),
    stubRoute(rpcMatch(env, "user_has_verified_mfa"), () => false).route,
    stubRoute(rpcMatch(env, "api_missing_proof"), () => null).route,
    stubRoute(restMatch(env, "GET", "companies"), ({ url }) =>
      url.searchParams.get("select")?.startsWith("changes_stopped_until")
        ? []
        : { locale: null, timezone: "America/Los_Angeles", ...options.company }).route,
    stubRoute(restMatch(env, "GET", "profiles"), () => [
      { user_id: SAM, display_name: "Sam Rivera" },
      { user_id: ALEX, display_name: "Alex Kim" },
    ]).route,
    tasks.route,
    audit.route,
    queue.route,
  ];
  return { routes, tasks, audit, queue };
}

/** The file's rows as cells, the header first. */
async function sheet(path: string, options: Parameters<typeof world>[0] = {}): Promise<string[][]> {
  stubFetch(...world(options).routes);
  const res = await get(path);
  expect(res.status).toBe(200);
  return parseCsv(await res.text());
}

describe("GET /v1/tasks/export.csv (#745)", () => {
  it("is refused to a member: every task names a customer", async () => {
    const w = world({ role: "member" });
    stubFetch(...w.routes);
    const res = await get("/v1/tasks/export.csv");
    expect(res.status).toBe(403);
    expect(w.tasks.calls).toHaveLength(0);
  });

  it("answers with an attachment that opens correctly in Excel, and queues nothing", async () => {
    const w = world();
    stubFetch(...w.routes);
    const res = await get("/v1/tasks/export.csv?status=open");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="tasks.csv"');
    expect(res.headers.get("cache-control")).toBe("no-store");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xEF, 0xBB, 0xBF]);
    expect(w.queue.calls).toHaveLength(0);
  });

  it("says who, where and when, in the business's own time", async () => {
    const [header, row] = await sheet("/v1/tasks/export.csv?lang=en", {
      tasks: [
        task({
          priority: "urgent",
          visit_at: "2026-12-24T17:00:00Z",
          due_at: "2026-12-26T01:30:00Z",
          addr_street: "14 Birch Lane",
          addr_unit: "2B",
          addr_city: "Oakland",
          addr_state: "CA",
          addr_postal_code: "94601",
          people: [{ user_id: SAM }, { user_id: ALEX }],
          labels: [{ tag: { name: "Warranty" } }, { tag: { name: "Roof" } }],
        }),
      ],
    });
    expect(Object.fromEntries(header.map((name, i) => [name, row[i]]))).toEqual({
      Task: "Replace the flue",
      Customer: "Dana Reed",
      Phone: "(415) 555-9001",
      Address: "14 Birch Lane 2B, Oakland, CA, 94601",
      Booked: "2026-12-24 09:00",
      Due: "2026-12-25 17:30",
      "Assigned to": "Alex Kim, Sam Rivera",
      Priority: "Urgent",
      Tags: "Roof, Warranty",
      Status: "Open",
      Notes: "Customer says it whistles",
    });
  });

  it("gives the day of a task that is due on a day and not at a time", async () => {
    const [, row] = await sheet("/v1/tasks/export.csv", { tasks: [task({ due_on: "2026-12-25" })] });
    expect(row).toContain("2026-12-25");
  });

  it("leaves what a task does not have empty", async () => {
    const [, row] = await sheet("/v1/tasks/export.csv", {
      tasks: [task({ description: "", thread: null })],
    });
    expect(row).toEqual(["Replace the flue", "", "", "", "", "", "", "", "", "Open", ""]);
  });

  it("names the customer of a task with no conversation", async () => {
    const [, row] = await sheet("/v1/tasks/export.csv", {
      tasks: [task({ thread: null, linked_contact: { name: "Ana Ruiz", phone_e164: "+14155559002" } })],
    });
    expect(row.slice(1, 3)).toEqual(["Ana Ruiz", "(415) 555-9002"]);
  });

  it("lists open tasks soonest first, then the ones with no day, then the done ones", async () => {
    const [, ...rows] = await sheet("/v1/tasks/export.csv?assigned_user_id=all", {
      tasks: [
        task({ title: "Done", done_state: "2026-12-01T00:00:00Z", due_on: "2026-12-01" }),
        task({ title: "No day" }),
        task({ title: "Friday", due_on: "2026-12-25" }),
        // Booked before it is due, so the booking is its day.
        task({ title: "Thursday", visit_at: "2026-12-24T17:00:00Z", due_on: "2026-12-30" }),
      ],
    });
    expect(rows.map((row) => row[0])).toEqual(["Thursday", "Friday", "No day", "Done"]);
  });

  it("is in the language asked for, or else the business's", async () => {
    const french = await sheet("/v1/tasks/export.csv?lang=fr-CA");
    expect(french[0].slice(0, 2)).toEqual(["Tâche", "Client"]);
    expect(french[1]).toContain("À faire");
    const [header] = await sheet("/v1/tasks/export.csv", { company: { locale: "fr-CA" } });
    expect(header[0]).toBe("Tâche");
  });

  it("holds every task on a list longer than one read of the database", async () => {
    const tasks = Array.from({ length: 2300 }, (_, i) => task({ title: `Task ${i}` }));
    const [, ...rows] = await sheet("/v1/tasks/export.csv", { tasks });
    expect(new Set(rows.map((row) => row[0])).size).toBe(2300);
  });

  it("defuses spreadsheet formulas and quotes commas, quotes and newlines", async () => {
    const w = world({
      tasks: [
        task({
          title: '=HYPERLINK("http://evil.example","x")',
          description: 'He said "call back, soon"\nthanks',
          thread: { contact_phone_e164: "+14155559001", contact: { name: "+cmd|calc" } },
        }),
      ],
    });
    stubFetch(...w.routes);
    const body = await (await get("/v1/tasks/export.csv")).text();
    expect(body).not.toMatch(/(^|,)"?=HYPERLINK/m);
    expect(body).toContain("'=HYPERLINK");
    expect(body).not.toMatch(/(^|,)"?\+cmd/m);
    expect(body).toContain('"He said ""call back, soon""\nthanks"');
  });

  it("passes the list's own filters to the read", async () => {
    const w = world();
    stubFetch(...w.routes);
    const res = await get(
      `/v1/tasks/export.csv?status=done&assigned_user_id=me&due_before=2026-12-01T00:00:00Z&priority=high,urgent&tag_id=${TAG_ID}&q=flue`,
    );
    expect(res.status).toBe(200);
    const [{ url }] = w.tasks.calls;
    expect(url.searchParams.get("task_done_at")).toBe("not.is.null");
    expect(url.searchParams.get("person_filter.user_id")).toBe(`eq.${auth.subject}`);
    expect(url.searchParams.get("due_at")).toBe("lte.2026-12-01T00:00:00Z");
    expect(url.searchParams.get("priority")).toBe("in.(high,urgent)");
    expect(url.searchParams.get("tag_filter.tag_id")).toBe(`eq.${TAG_ID}`);
    expect(url.searchParams.get("task_search_text")).toBe("ilike.%flue%");
    expect(url.searchParams.get("select")).toContain("task_tags!inner(tag_id)");
  });

  it("filters on a read of its own, so a task keeps all of its people and tags", async () => {
    const w = world();
    stubFetch(...w.routes);
    await get(`/v1/tasks/export.csv?assigned_user_id=me&tag_id=${TAG_ID}`);
    const select = w.tasks.calls[0].url.searchParams.get("select");
    for (const read of [
      "people:task_assignees(user_id)",
      "person_filter:task_assignees!inner(user_id)",
      "labels:task_tags(tag:tags(name))",
      "tag_filter:task_tags!inner(tag_id)",
    ]) {
      expect(select).toContain(read);
    }
  });

  it("with no filter it is the list's default: my open tasks", async () => {
    const w = world();
    stubFetch(...w.routes);
    await get("/v1/tasks/export.csv");
    const [{ url }] = w.tasks.calls;
    expect(url.searchParams.get("task_done_at")).toBe("is.null");
    expect(url.searchParams.get("person_filter.user_id")).toBe(`eq.${auth.subject}`);
  });

  it("refuses a malformed filter the way the list does", async () => {
    const w = world();
    stubFetch(...w.routes);
    expect((await get("/v1/tasks/export.csv?status=nope")).status).toBe(422);
    expect((await get("/v1/tasks/export.csv?tag_id=x")).status).toBe(422);
  });

  it("writes one audit row saying how much left", async () => {
    const w = world();
    stubFetch(...w.routes);
    await get("/v1/tasks/export.csv");
    const row = JSON.stringify(w.audit.calls[0].body);
    expect(row).toContain("contacts.exported");
    expect(row).toContain('"count":1');
  });
});
