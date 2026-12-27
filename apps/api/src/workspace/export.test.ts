/**
 * Building the parts of a workspace's data export: pages, a budget per run, and carrying on
 * in the middle of a table. The zip they become is tested in export-zip.test.ts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { exceptionsCaptured, resetCaptures } from "../test/capture-mock";
import { pgError, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, stubFetch } from '../test/support';
import type { FetchRoute } from '../test/support';
import { buildDataExports, pruneExpiredExports } from "./export";
import { EXPORT_TABLES } from "./export-tables";
import { EMAIL_URL } from "../test/email-support";

vi.mock(import("../observability/capture"), async () =>
  (await import("../test/capture-mock")).captureModuleMock(),
);

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const EXPORT_ID = "77777777-1111-4222-8333-444444444444";
const USER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const LEASE = "first-lease";
const PREFIX = `${COMPANY_ID}/${EXPORT_ID}`;

function checkpointWrites(sb: SupabaseStub) {
  return sb.find("PATCH", "/rest/v1/data_exports")
    .filter(({ body }) => !Object.hasOwn(body as object, "notify_email_id"));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  resetCaptures();
});

/** Every table the export walks, so an unstubbed read never fails a test. */
const TABLES = EXPORT_TABLES.map(({ table }) => table);

interface WorldOptions {
  queue?: Record<string, unknown>[];
  /** Rows returned for this table, once; every other table is empty. */
  rowsFor?: { table: string; rows: Record<string, unknown>[] };
  tablePage?: (table: string, query: URLSearchParams) => Record<string, unknown>[];
  uploadFails?: boolean;
  /** The write that marks the export ready fails. */
  readyStampFails?: boolean;
  queueFor?: () => Record<string, unknown>[];
  lease?: string;
  leaseLost?: boolean;
  onWrite?: (body: { status?: string }) => void;
  onUpload?: (path: string, body: string) => void;
}

function messagePages(table: string, query: URLSearchParams): { id: string }[] {
  if (table !== "messages") return [];
  const lastId = Number(query.get("id")?.slice(3) ?? "0");
  const limit = Number(query.get("limit"));
  return Array.from({ length: Math.min(limit, 61_000 - lastId) }, (_, index) => ({
    id: String(lastId + index + 1),
  }));
}

function world(options: WorldOptions = {}): {
  sb: SupabaseStub;
  routes: FetchRoute[];
  uploaded: string[];
} {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/claim_data_exports", () => {
    const queued = options.queueFor?.() ?? options.queue ?? [{}];
    return queued.map((row) => ({
      id: EXPORT_ID,
      kind: "workspace",
      company_id: COMPANY_ID,
      requested_by: USER_ID,
      completed_tables: [],
      row_counts: {},
      table_cursors: {},
      ...row,
      storage_prefix: PREFIX,
      lease_token: options.lease ?? LEASE,
    }));
  });
  sb.on("PATCH", "/rest/v1/data_exports", (call) => {
    options.onWrite?.(call.body as { status?: string });
    return options.readyStampFails && (call.body as { status?: string }).status === "ready"
      ? pgError("57014", "statement timeout")
      : (options.leaseLost ? [] : [{ id: EXPORT_ID }]);
  });
  for (const table of TABLES) {
    sb.on("GET", `/rest/v1/${table}`, ({ url }) =>
      options.tablePage?.(table, url.searchParams) ??
      (options.rowsFor?.table === table ? options.rowsFor.rows : []),
    );
  }
  sb.on("POST", "/rest/v1/rpc/api_workspace_export_zip_sizes", () => [48_000_000]);
  sb.on("GET", "/rest/v1/profiles", () => [{ user_id: USER_ID, display_name: "Owner" }]);
  sb.on("GET", /^\/auth\/v1\/admin\/users\//, () => ({
    id: USER_ID,
    email: "owner@crew.example",
  }));

  const uploaded: string[] = [];
  // Storage first: the Supabase stub claims every URL on that origin.
  const storageRoute: FetchRoute = async (url, request) => {
    if (!url.pathname.startsWith("/storage/v1/object")) return undefined;
    if (options.uploadFails) {
      return Response.json({ message: "nope" }, { status: 500 });
    }
    uploaded.push(url.pathname.replace("/storage/v1/object/exports/", ""));
    if (options.onUpload) {
      const object: unknown = (await request.formData()).get("");
      if (!(object instanceof Blob)) throw new TypeError("Expected an export file upload");
      options.onUpload(url.pathname, await object.text());
    }
    return Response.json({ Key: url.pathname });
  };
  const emailRoute: FetchRoute = (url) =>
    url.href === EMAIL_URL ? Response.json({ MessageId: "email-1" }) : undefined;

  return { sb, routes: [storageRoute, emailRoute, sb.route], uploaded };
}

describe(buildDataExports, () => {
  it("omits trashed threads, messages and voicemail content", async () => {
    const uploads = new Map<string, string>();
    const { routes, sb } = world({
      tablePage: (table, filters) => {
        switch (table) {
          case "messages": {
            return [
              { id: "live-message", body: "See you at noon" },
              ...(filters.get("deleted_at") === "is.null" ? [] : [{ id: "trashed-message" }]),
              ...(filters.get("active_parent.deleted_at") === "is.null" ? [] : [{ id: "trashed-thread-message" }]),
            ];
          }
          case "attachments": {
            return filters.get("or") === "(conversation_id.is.null,active_parent.not.is.null)"
              ? [{ id: "standalone-attachment", conversation_id: null }]
              : [{ id: "trashed-thread-attachment" }];
          }
          case "message_attachments": {
            return filters.get("active_parent.deleted_at") === "is.null" &&
              filters.get("active_parent.conversations.deleted_at") === "is.null"
              ? [] : [{ id: "trashed-message-attachment" }];
          }
          case "calls": {
            return [{
              id: "call", voicemail_deleted_at: "2026-11-13T00:00:00Z",
              voicemail_seconds: 17, voicemail_transcript: "Deleted voicemail",
            }];
          }
          default: {
            return [];
          }
        }
      },
      onUpload: (path, body) => uploads.set(path.split("/").at(-1)!, body),
    });
    stubFetch(...routes);

    expect((await buildDataExports(env)).completed).toBe(1);
    expect(uploads.get(`${LEASE}-messages-0001.csv`)).toBe(
      "customer,customer_phone,id,body\r\n,,live-message,See you at noon",
    );
    expect(uploads.get(`${LEASE}-attachments-0001.csv`)).toContain("standalone-attachment");
    expect(uploads.has(`${LEASE}-message_attachments-0001.csv`)).toBe(false);
    expect(uploads.get(`${LEASE}-calls-0001.csv`)).toBe("id,voicemail_seconds,voicemail_transcript\r\ncall,,");
    const mmsFilters = sb.find("GET", "/rest/v1/message_attachments")[0].url.searchParams;
    expect(mmsFilters.get("select")).toContain(
      "active_parent:messages!inner(id,conversations!inner(id,contacts(name,phone_e164)))",
    );
    expect(mmsFilters.get("active_parent.conversations.purged_at")).toBe("is.null");
  });

  it("writes a spreadsheet per table and records how big the zips will be", async () => {
    const { sb, routes, uploaded } = world({
      rowsFor: { table: "messages", rows: [{ id: "m-1", body: "hi" }] },
    });
    stubFetch(...routes);

    const summary = await buildDataExports(env);

    expect(summary).toMatchObject({ exports: 1, completed: 1 });
    expect(uploaded).toEqual([`${PREFIX}/${LEASE}-messages-0001.csv`]);
    // Every table is recorded, the empty ones too.
    const writes = checkpointWrites(sb);
    expect(writes).toHaveLength(TABLES.length + 1);
    expect(writes.at(-1)?.body).toMatchObject({
      status: "ready",
      stored_files: { "messages-0001.csv": `${LEASE}-messages-0001.csv` },
      zip_sizes: [48_000_000],
    });
    const { completed_at: completed, expires_at: expires } =
      writes.at(-1)!.body as { completed_at: string; expires_at: string };
    expect(Date.parse(expires) - Date.parse(completed)).toBe(7 * 86_400_000);
  });

  it("puts the customer in front of each text, and the task in front of each booking", async () => {
    const uploads = new Map<string, string>();
    const { routes } = world({
      tablePage: (table) => {
        switch (table) {
          case "messages": {
            return [{
              active_parent: { id: "c", contacts: { name: "Maria Alvarez", phone_e164: "+15065550111" } },
              id: "m",
              body: "=HYPERLINK(1)",
            }];
          }
          case "tasks": {
            return [{ customer: null, id: "t", contact_id: null, title: "Pick up paint" }];
          }
          case "task_schedule_blocks": {
            return [{ active_parent: { id: "t", title: "Paint the porch" }, id: "b" }];
          }
          default: {
            return [];
          }
        }
      },
      onUpload: (path, body) => uploads.set(path.split("/").at(-1)!, body),
    });
    stubFetch(...routes);

    await buildDataExports(env);

    // A leading + or = is kept as text, so a spreadsheet does not run it.
    expect(uploads.get(`${LEASE}-messages-0001.csv`)).toBe(
      "customer,customer_phone,id,body\r\nMaria Alvarez,'+15065550111,m,'=HYPERLINK(1)",
    );
    expect(uploads.get(`${LEASE}-tasks-0001.csv`)).toBe(
      "customer,customer_phone,id,contact_id,title\r\n,,t,,Pick up paint",
    );
    expect(uploads.get(`${LEASE}-task_schedule_blocks-0001.csv`)).toBe("task,id\r\nPaint the porch,b");
  });

  it("skips the tables a previous run finished", async () => {
    // Resumption is the whole reason this is a job: an interrupted run must
    // pick up where it stopped rather than rewriting from the start.
    const { sb, routes } = world({
      queue: [
        {
          id: EXPORT_ID,
          company_id: COMPANY_ID,
          requested_by: USER_ID,
          storage_prefix: `${COMPANY_ID}/${EXPORT_ID}`,
          completed_tables: ["contacts", "conversations", "messages"],
          row_counts: { contacts: 4, conversations: 2, messages: 9 },
          stored_files: { "contacts-0001.csv": "earlier-lease-contacts-0001.csv" },
        },
      ],
    });
    stubFetch(...routes);

    await buildDataExports(env);

    expect(sb.find("GET", "/rest/v1/contacts")).toHaveLength(0);
    expect(sb.find("GET", "/rest/v1/messages")).toHaveLength(0);
    expect(sb.find("GET", "/rest/v1/tasks")).toHaveLength(1);
    const writes = checkpointWrites(sb);
    expect(writes).toHaveLength(TABLES.length - 3 + 1);
    expect(writes.at(-1)?.body).toMatchObject({
      row_counts: { contacts: 4 },
      stored_files: { "contacts-0001.csv": "earlier-lease-contacts-0001.csv" },
    });
  });

  it("pages tag links by both keys without reading links under deleted contacts", async () => {
    const tags = Array.from({ length: 1001 }, (_, index) => ({
      contact_id: "same-contact",
      tag_id: String(index + 1).padStart(4, "0"),
    }));
    const { sb, routes, uploaded } = world({
      tablePage: (table, query) => {
        if (table !== "contact_tags") return [];
        return query.has("or") ? tags.slice(1000) : tags.slice(0, 1000);
      },
    });
    stubFetch(...routes);

    expect((await buildDataExports(env)).completed).toBe(1);
    expect(uploaded.filter((name) => name.includes("contact_tags-"))).toHaveLength(2);
    const [first, next] = sb.find("GET", "/rest/v1/contact_tags").map(({ url }) => url.searchParams);
    expect(first.get("order")).toBe("contact_id.asc,tag_id.asc");
    expect(first.get("active_parent.company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(first.get("active_parent.deleted_at")).toBe("is.null");
    expect(next.get("or")).toBe("(contact_id.gt.same-contact,and(contact_id.eq.same-contact,tag_id.gt.1000))");
    expect(checkpointWrites(sb).at(-1)?.body).toMatchObject({
      row_counts: { contact_tags: 1001 },
    });
  });

  it("adds display names to the workspace member directory", async () => {
    const members: string[] = [];
    const { routes } = world({
      rowsFor: { table: "company_members", rows: [{ id: "member", user_id: USER_ID, role: "owner" }] },
      onUpload: (path, body) => {
        if (path.endsWith("company_members-0001.csv")) members.push(body);
      },
    });
    stubFetch(...routes);

    expect((await buildDataExports(env)).completed).toBe(1);
    expect(members).toEqual([`id,user_id,role,display_name\r\nmember,${USER_ID},owner,Owner`]);
  });

  it("resumes a 61-page table at its last exported row on the next run", async () => {
    const row = {
      id: EXPORT_ID,
      company_id: COMPANY_ID,
      requested_by: USER_ID,
      storage_prefix: null,
      completed_tables: [],
      row_counts: {},
    };
    const first = world({
      queue: [row],
      onWrite: (patch) => Object.assign(row, patch),
      tablePage: messagePages,
    });
    stubFetch(...first.routes);
    await expect(buildDataExports(env)).resolves.toEqual({ exports: 1, parts: 60, completed: 0 });
    expect(row.completed_tables).toEqual(TABLES.slice(0, TABLES.indexOf("messages")));
    expect(first.uploaded).toHaveLength(60);
    expect(first.uploaded.at(-1)).toMatch(/messages-0060\.csv$/);

    let lastPart = "";
    const second = world({
      queue: [row],
      lease: "second-lease",
      tablePage: messagePages,
      onUpload: (_, body) => { lastPart = body; },
    });
    stubFetch(...second.routes);
    await expect(buildDataExports(env)).resolves.toEqual({ exports: 1, parts: 1, completed: 1 });
    expect(second.uploaded.map((path) => path.split("/").at(-1))).toEqual([
      "second-lease-messages-0061.csv",
    ]);
    // Only the first part names the columns: the parts become one spreadsheet.
    expect(lastPart).toMatch(/^,,60001\r\n/);
    expect(checkpointWrites(second.sb).at(-1)?.body).toMatchObject({
      row_counts: { messages: 61_000 },
      stored_files: {
        "messages-0060.csv": `${LEASE}-messages-0060.csv`,
        "messages-0061.csv": "second-lease-messages-0061.csv",
      },
    });
  });

  it("tells the customer when it fails instead of leaving them waiting", async () => {
    // Someone is waiting on a legal right. An export that dies silently is
    // worse than one that says it failed.
    const { sb, routes } = world({ uploadFails: true, rowsFor: { table: "contacts", rows: [{ id: "c" }] } });
    stubFetch(...routes);

    const summary = await buildDataExports(env);

    expect(summary.completed).toBe(0);
    const failed = sb
      .find("PATCH", "/rest/v1/data_exports")
      .map((call) => call.body as { status?: string })
      .filter((body) => body.status === "failed");
    expect(failed).toHaveLength(1);
    expect(exceptionsCaptured()).toContainEqual({
      error: expect.stringContaining("data export failed"),
      context: expect.not.objectContaining({ level: "warning" }),
    });
  });

  it("fails a kind it no longer makes, instead of building the whole workspace for it", async () => {
    const { sb, routes, uploaded } = world({ queue: [{ kind: "conversation_history" }] });
    stubFetch(...routes);

    await expect(buildDataExports(env)).resolves.toMatchObject({ exports: 1, completed: 0 });

    expect(uploaded).toEqual([]);
    expect(checkpointWrites(sb).map((write) => write.body)).toMatchObject([{ status: "failed" }]);
  });

  it("emails the person who asked, and a failed email does not un-finish it", async () => {
    const { sb, routes } = world();
    // Email down: the export IS ready and visible in settings.
    const failing: FetchRoute[] = [
      routes[0],
      (url) =>
        url.href === EMAIL_URL
          ? new Response("nope", { status: 500 })
          : undefined,
      sb.route,
    ];
    stubFetch(...failing);

    const summary = await buildDataExports(env);

    expect(summary.completed).toBe(1);
    const ready = sb
      .find("PATCH", "/rest/v1/data_exports")
      .map((call) => call.body as { status?: string })
      .filter((body) => body.status === "ready");
    expect(ready).toHaveLength(1);
  });

  it("sends no ready email when the row could not be marked ready", async () => {
    // Otherwise the row stays running and the email goes out on every run.
    const { routes } = world({ readyStampFails: true });
    const mails: string[] = [];
    stubFetch(
      (url) => {
        if (url.href === EMAIL_URL) mails.push(url.href);
        return undefined;
      },
      ...routes,
    );

    const summary = await buildDataExports(env);

    expect(summary.completed).toBe(0);
    expect(mails).toHaveLength(0);
  });

  it("claims work as a batch and fences progress writes by lease", async () => {
    const { sb, routes } = world();
    stubFetch(...routes);
    await buildDataExports(env);

    expect(sb.find("POST", "/rest/v1/rpc/claim_data_exports")[0].body)
      .toEqual({ p_limit: 3 });
    const writes = checkpointWrites(sb);
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((call) => call.url.searchParams.get("lease_token") === `eq.${LEASE}`))
      .toBe(true);
  });

  it("stops a worker that lost ownership without publishing a ready export", async () => {
    const { sb, routes } = world({ leaseLost: true });
    stubFetch(...routes);

    await expect(buildDataExports(env)).resolves.toEqual({ exports: 1, parts: 0, completed: 0 });
    expect(sb.find("PATCH", "/rest/v1/data_exports")).toHaveLength(1);
    expect(sb.find("GET", /^\/auth\/v1\/admin\/users\//)).toHaveLength(0);
  });

  it("a second run after the export is ready emails the person once, not twice", async () => {
    let status = "pending";
    const { routes } = world({
      queueFor: () => status === "pending" ? [{}] : [],
      onWrite: (body) => {
        if (body.status) ({ status } = body);
      },
    });
    const mails: string[] = [];
    stubFetch(
      (url) => {
        if (url.href === EMAIL_URL) mails.push(url.href);
        return undefined;
      },
      ...routes,
    );

    expect((await buildDataExports(env)).completed).toBe(1);
    expect(mails).toHaveLength(1);

    expect((await buildDataExports(env)).exports).toBe(0);
    expect(mails, "the ready email went out again on the next run").toHaveLength(1);
  });
});


/**
 * #378 — the export outlived the deletion.
 *
 * The completion email promises the download links are good for seven days
 * "after which the export is deleted". That was enforced only as an ACCESS
 * check: past `expires_at` the API refused to sign a URL and the object stayed
 * in the bucket forever. Every export ever built, for every workspace,
 * including workspaces that no longer existed.
 *
 * An export is a full copy of every message and contact a workspace holds, so
 * these are about the difference between invisible and gone.
 */
describe("pruneExpiredExports (#378)", () => {
  /** A storage double that records what was listed and what was removed. */
  function storageWorld(files: string[]) {
    const removed: string[][] = [];
    const route: FetchRoute = async (url, request) => {
      if (url.pathname === "/storage/v1/object/list/exports") {
        const { limit, offset } = await request.json<{ limit: number; offset: number }>();
        return Response.json(files.slice(offset, offset + limit).map((name) => ({ id: name, name })));
      }
      if (url.pathname === "/storage/v1/object/exports" && request.method === "DELETE") {
        const body = await request.clone().json<{ prefixes: string[] }>();
        removed.push(body.prefixes);
        return Response.json([]);
      }
      return undefined;
    };
    return { removed, route };
  }

  function exportWorld(rows: Record<string, unknown>[], files: string[]) {
    const sb = supabaseStub(env);
    const stamped: Record<string, unknown>[] = [];
    sb.on("GET", "/rest/v1/data_exports", () => rows);
    sb.on("PATCH", "/rest/v1/data_exports", (call) => {
      stamped.push(call.body as Record<string, unknown>);
      return [];
    });
    const storage = storageWorld(files);
    return { sb, stamped, removed: storage.removed, routes: [storage.route, sb.route] };
  }

  const NOW = new Date("2026-07-28T12:00:00Z");

  it("deletes the objects behind an expired export", async () => {
    const w = exportWorld(
      [{ id: EXPORT_ID, storage_prefix: `${COMPANY_ID}/${EXPORT_ID}` }],
      ["messages.csv", "contacts.csv", "manifest.json"],
    );
    stubFetch(...w.routes);

    const result = await pruneExpiredExports(env, NOW);

    expect(result).toEqual({ reaped: 1, objectsRemoved: 3 });
    expect(w.removed[0]).toEqual([
      `${COMPANY_ID}/${EXPORT_ID}/messages.csv`,
      `${COMPANY_ID}/${EXPORT_ID}/contacts.csv`,
      `${COMPANY_ID}/${EXPORT_ID}/manifest.json`,
    ]);
    expect(w.sb.find("GET", "/rest/v1/data_exports")[0].url.searchParams.get("status"))
      .toBe("in.(ready,failed)");
  });

  it("removes all files of a large export before stamping it reaped", async () => {
    const prefix = `${COMPANY_ID}/${EXPORT_ID}`;
    const files = Array.from({ length: 203 }, (_, index) => `messages-${index}.jsonl`);
    const w = exportWorld([{ id: EXPORT_ID, storage_prefix: prefix }], files);
    stubFetch(...w.routes);

    await expect(pruneExpiredExports(env, NOW)).resolves.toEqual({ reaped: 1, objectsRemoved: 203 });
    expect(w.removed.flat()).toEqual(files.map((name) => `${prefix}/${name}`));
    expect(w.stamped).toHaveLength(1);
  });

  it("stamps the row AFTER the objects are gone, never before", async () => {
    // Stamping first would leave a row that reads as reaped while a full copy
    // of the workspace sits in the bucket — the exact shape of the bug this
    // job exists to fix, reintroduced one layer down.
    const sb = supabaseStub(env);
    const stamped: Record<string, unknown>[] = [];
    sb.on("GET", "/rest/v1/data_exports", () => [
      { id: EXPORT_ID, storage_prefix: `${COMPANY_ID}/${EXPORT_ID}` },
    ]);
    sb.on("PATCH", "/rest/v1/data_exports", (call) => {
      stamped.push(call.body as Record<string, unknown>);
      return [];
    });
    stubFetch(async (url, request) => {
      if (url.pathname === "/storage/v1/object/list/exports") {
        return Response.json([{ name: "messages.csv" }]);
      }
      if (url.pathname === "/storage/v1/object/exports" && request.method === "DELETE") {
        return new Response("storage is down", { status: 500 });
      }
      return undefined;
    }, sb.route);

    const result = await pruneExpiredExports(env, NOW);

    expect(result.reaped).toBe(0);
    expect(stamped).toHaveLength(0);
    // Loud, so a bucket that quietly stops accepting deletes is not a silent
    // retention policy.
    expect(exceptionsCaptured()).not.toHaveLength(0);
  });

  it("keeps the ROW, because a customer should see they asked for one", async () => {
    const w = exportWorld(
      [{ id: EXPORT_ID, storage_prefix: `${COMPANY_ID}/${EXPORT_ID}` }],
      ["messages.csv"],
    );
    stubFetch(...w.routes);

    await pruneExpiredExports(env, NOW);

    // reaped_at, not a delete. The row is the record of a request; the blob
    // was the data.
    expect(w.stamped[0]).toHaveProperty("reaped_at");
    expect(w.sb.find("DELETE", "/rest/v1/data_exports")).toHaveLength(0);
  });

  it("one stuck export does not stop the rest", async () => {
    const sb = supabaseStub(env);
    let listCalls = 0;
    sb.on("GET", "/rest/v1/data_exports", () => [
      { id: "11111111-1111-4111-8111-111111111111", storage_prefix: "a/1" },
      { id: "22222222-2222-4222-8222-222222222222", storage_prefix: "b/2" },
    ]);
    sb.on("PATCH", "/rest/v1/data_exports", () => []);
    stubFetch(async (url, request) => {
      if (url.pathname === "/storage/v1/object/list/exports") {
        listCalls += 1;
        // The first one is broken; the second must still be reclaimed.
        if (listCalls === 1) return new Response("nope", { status: 500 });
        return Response.json([{ name: "messages.csv" }]);
      }
      if (url.pathname === "/storage/v1/object/exports" && request.method === "DELETE") {
        return Response.json([]);
      }
      return undefined;
    }, sb.route);

    const result = await pruneExpiredExports(env, NOW);

    expect(result.reaped).toBe(1);
  });

  it("does nothing when nothing is expired", async () => {
    const w = exportWorld([], []);
    stubFetch(...w.routes);

    await expect(pruneExpiredExports(env, NOW)).resolves.toEqual({ reaped: 0, objectsRemoved: 0 });
    expect(w.removed).toHaveLength(0);
  });
});
