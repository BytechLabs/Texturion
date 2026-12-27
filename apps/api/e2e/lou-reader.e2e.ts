/**
 * Lou's database client against the real local database, through the same
 * gateway the server uses. Two sample workspaces, and every way in is tried
 * from one of them against the other.
 *
 * The SQL suite (supabase/tests/lou_reader.test.sql) fences what the role is
 * allowed. This proves what a request gets: the pass decides the role, the
 * role decides the rows, and Postgres ends a slow query.
 */
import { execFileSync } from "node:child_process";

import { SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { louPass, louReader, louReaderFor, louSteppedBack } from "../src/ai/lou-reader";
import type { Env } from "../src/env";
import { deleteCompaniesSql } from "./company-cleanup";
import { startHarness } from "./harness";
import type { Harness } from "./harness";

let h: Harness;
let env: Env;
let publishableKey: string;
let jwtSecret: string;
let readable: string[];

const OWNER_ID = "d31c0a11-0001-4001-8001-000000000001";
const OURS = "d31c0a11-0002-4002-8002-000000000002";
const THEIRS = "d31c0a11-0003-4003-8003-000000000003";
/** A crew member who is kept off the second line. */
const MEMBER_ID = "d31c0a11-0004-4004-8004-000000000004";
const OPEN_LINE = "d31c0a11-0005-4005-8005-000000000005";
const CLOSED_LINE = "d31c0a11-0006-4006-8006-000000000006";
const OPEN_TALK = "d31c0a11-0007-4007-8007-000000000007";
const CLOSED_TALK = "d31c0a11-0008-4008-8008-000000000008";
const CLOSED_TASK = "d31c0a11-0009-4009-8009-000000000009";

/** The local stack's own keys. No fallback: without them this proves nothing. */
function localKeys(): { publishableKey: string; jwtSecret: string } {
  const fromEnv = {
    publishableKey: process.env.LOONEXT_E2E_SUPABASE_PUBLISHABLE_KEY,
    jwtSecret: process.env.LOONEXT_E2E_SUPABASE_JWT_SECRET,
  };
  if (fromEnv.publishableKey && fromEnv.jwtSecret) {
    return { publishableKey: fromEnv.publishableKey, jwtSecret: fromEnv.jwtSecret };
  }
  const out = execFileSync("npx", ["supabase", "status", "-o", "json"], {
    cwd: new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const status = JSON.parse(out) as Record<string, string | undefined>;
  if (!status.PUBLISHABLE_KEY || !status.JWT_SECRET) {
    throw new Error("supabase status did not print a publishable key and a JWT secret");
  }
  return { publishableKey: status.PUBLISHABLE_KEY, jwtSecret: status.JWT_SECRET };
}

function cleanup(): void {
  h.sql(`
    drop function if exists public.lou_e2e_slow();
    ${deleteCompaniesSql([OURS, THEIRS])}
    delete from auth.users where id in ('${OWNER_ID}', '${MEMBER_ID}');
  `);
}

async function rest(path: string, headers: Record<string, string>, init: RequestInit = {}) {
  const response = await fetch(`${h.supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: publishableKey, ...headers },
  });
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: response.status, json };
}

function signed(claims: Record<string, unknown>, secret = jwtSecret, expiresIn = 60) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt(now - 120)
    .setExpirationTime(now + expiresIn)
    .sign(new TextEncoder().encode(secret));
}

beforeAll(async () => {
  h = await startHarness();
  ({ publishableKey, jwtSecret } = localKeys());
  env = {
    ...h.env,
    SUPABASE_PUBLISHABLE_KEY: publishableKey,
    LOU_PASS_SIGNING_KEY: jwtSecret,
  } as unknown as Env;

  cleanup();
  h.sql(`
    ${h.seedUserSql(OWNER_ID, `${h.runId}-owner@lou-reader.test`, "Sample Owner")}

    insert into public.companies
      (id, name, owner_user_id, country, requested_area_code, subscription_status,
       plan, aup_accepted_at)
    values ('${OURS}', 'Sample Plumbing', '${OWNER_ID}', 'US', '212', 'active', 'pro', now()),
           ('${THEIRS}', 'Sample Roofing', '${OWNER_ID}', 'US', '213', 'active', 'pro', now());

    insert into public.company_members (company_id, user_id, role)
    values ('${OURS}', '${OWNER_ID}', 'owner'), ('${THEIRS}', '${OWNER_ID}', 'owner');

    insert into public.contacts (company_id, phone_e164, name)
    values ('${OURS}', '+12125550101', 'Sample Customer One'),
           ('${THEIRS}', '+12135550102', 'Sample Customer Two');

    insert into public.tasks (company_id, title, created_by_user_id)
    values ('${OURS}', 'Fix the tap', '${OWNER_ID}'),
           ('${OURS}', 'Quote the bathroom', '${OWNER_ID}'),
           ('${THEIRS}', 'Replace the flashing', '${OWNER_ID}');

    -- Two lines. The second is open to the owner alone, so the member is kept off it.
    ${h.seedUserSql(MEMBER_ID, `${h.runId}-member@lou-reader.test`, "Sample Member")}
    insert into public.company_members (company_id, user_id, role)
    values ('${OURS}', '${MEMBER_ID}', 'member');

    insert into public.phone_numbers (id, company_id, number_e164, status, country, provisioning_key)
    values ('${OPEN_LINE}', '${OURS}', '+12125550111', 'active', 'US', '${h.runId}-lou-open'),
           ('${CLOSED_LINE}', '${OURS}', '+12125550112', 'active', 'US', '${h.runId}-lou-closed');
    insert into public.number_access (company_id, phone_number_id, principal_kind, principal, level)
    values ('${OURS}', '${CLOSED_LINE}', 'user', '${OWNER_ID}', 'text');

    insert into public.conversations (id, company_id, contact_id, phone_number_id)
    select '${OPEN_TALK}', '${OURS}', id, '${OPEN_LINE}'
    from public.contacts where company_id = '${OURS}' limit 1;
    insert into public.contacts (company_id, phone_e164, name)
    values ('${OURS}', '+12125550103', 'Sample Customer Three');
    insert into public.conversations (id, company_id, contact_id, phone_number_id)
    select '${CLOSED_TALK}', '${OURS}', id, '${CLOSED_LINE}'
    from public.contacts where company_id = '${OURS}' and phone_e164 = '+12125550103';

    insert into public.messages (company_id, conversation_id, direction, body)
    values ('${OURS}', '${OPEN_TALK}', 'note', 'a note on the open line'),
           ('${OURS}', '${CLOSED_TALK}', 'note', 'a note on the closed line');
    insert into public.tasks (id, company_id, title, created_by_user_id, conversation_id)
    values ('${CLOSED_TASK}', '${OURS}', 'Task on the closed line', '${OWNER_ID}', '${CLOSED_TALK}');
    insert into public.task_comments (company_id, task_id, author_user_id, body)
    values ('${OURS}', '${CLOSED_TASK}', '${OWNER_ID}', 'a comment on the closed line');
    insert into public.tasks (company_id, title, created_by_user_id, deleted_at)
    values ('${OURS}', 'Task in the Trash', '${OWNER_ID}', now());

    -- Something slow that the role is allowed to run, for the two-second fence.
    create function public.lou_e2e_slow() returns int language sql
      as 'select 1 from pg_sleep(8)';
    revoke all on function public.lou_e2e_slow() from public;
    grant execute on function public.lou_e2e_slow() to lou_reader;
    notify pgrst, 'reload schema';
  `);

  readable = h
    .sql(`
      copy (
        select c.relname
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and has_any_column_privilege('lou_reader', c.oid, 'SELECT')
        order by 1
      ) to stdout;
    `)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[a-z_]+$/.test(line));
}, 120_000);

afterAll(async () => {
  if (h) {
    cleanup();
    h.sql("notify pgrst, 'reload schema';");
    await h.close();
  }
});

describe("Lou's database client, from one workspace against another", () => {
  it("reads its own workspace", async () => {
    const { data, error } = await louReader(env, OURS, [])
      .from("tasks")
      .select("title, company_id")
      .order("title");
    expect(error).toBeNull();
    expect(data).toEqual([
      { title: "Fix the tap", company_id: OURS },
      { title: "Quote the bathroom", company_id: OURS },
      { title: "Task on the closed line", company_id: OURS },
    ]);
  });

  it("gets nothing of the other workspace, on every table it can read", async () => {
    expect(readable.length).toBeGreaterThan(20);
    for (const table of readable) {
      const all = await louReader(env, OURS, []).from(table).select("company_id");
      expect(all.error, table).toBeNull();
      expect((all.data ?? []).filter((row) => row.company_id !== OURS), table).toEqual([]);

      const asked = await louReader(env, OURS, [])
        .from(table)
        .select("company_id")
        .eq("company_id", THEIRS);
      expect(asked.error, table).toBeNull();
      expect(asked.data, table).toEqual([]);
    }
  });

  it("cannot widen the search with a filter of its own", async () => {
    const { data, error } = await louReader(env, OURS, [])
      .from("tasks")
      .select("title")
      .or(`company_id.eq.${THEIRS},title.ilike.*flashing*`);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("can change nothing", async () => {
    const reader = louReader(env, OURS, []);
    const insert = await reader
      .from("tasks")
      .insert({ company_id: OURS, title: "Written by Lou", created_by_user_id: OWNER_ID });
    const update = await reader.from("tasks").update({ title: "Changed" }).eq("company_id", OURS);
    const remove = await reader.from("tasks").delete().eq("company_id", OURS);
    for (const result of [insert, update, remove]) {
      expect(result.error?.code).toBe("42501");
    }
    expect(h.sql(`copy (select count(*) from public.tasks where company_id = '${OURS}') to stdout;`).trim()).toBe("4");
  });

  it.each(["companies", "api_keys", "audit_log", "user_sessions", "webhook_endpoints"])(
    "is refused the table %s",
    async (table) => {
      const { data, error } = await louReader(env, OURS, []).from(table).select("*").limit(1);
      expect(data).toBeNull();
      expect(error?.code).toBe("42501");
    },
  );

  it("is refused a column it was not given", async () => {
    const { data, error } = await louReader(env, OURS, []).from("messages").select("telnyx_message_id");
    expect(data).toBeNull();
    expect(error?.code).toBe("42501");
  });

  it("has a slow query ended by the database after two seconds", async () => {
    const started = Date.now();
    let result = await louReader(env, OURS, []).rpc("lou_e2e_slow");
    // The API learns of the new function a moment after it is created.
    for (let attempt = 0; attempt < 20 && result.error?.code === "PGRST202"; attempt += 1) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 500);
      });
      result = await louReader(env, OURS, []).rpc("lou_e2e_slow");
    }
    const tookMs = Date.now() - started;
    expect(result.error?.code).toBe("57014");
    expect(tookMs).toBeLessThan(15_000);
  });

  it("steps back when the request has seen the database struggle", async () => {
    const { databasePressure, markDatabaseUnreachable } = await import("../src/db-pressure");
    const { Hono } = await import("hono");
    const app = new Hono();
    app.use(databasePressure(() => []));
    app.get("/", async (c) => {
      const before = await louReader(env, OURS, []).from("tasks").select("title");
      markDatabaseUnreachable();
      const started = Date.now();
      const after = await louReader(env, OURS, []).from("tasks").select("title");
      return c.json({
        before: before.data?.length,
        after: after.data,
        steppedBack: louSteppedBack(after.error),
        tookMs: Date.now() - started,
      });
    });
    const body = await (await app.request("/")).json<Record<string, unknown>>();
    expect(body).toMatchObject({ before: 3, after: null, steppedBack: true });
    expect(body.tookMs).toBeLessThan(500);
  });
});

describe("one member's view of their own workspace", () => {
  const member = { companyId: OURS, userId: MEMBER_ID, role: "member" as const };
  const owner = { companyId: OURS, userId: OWNER_ID, role: "owner" as const };

  async function seen(who: typeof member | typeof owner) {
    const reader = await louReaderFor(env, h.db, who);
    const titles = async (table: string, column: string) => {
      const { data, error } = await reader.from(table).select(column);
      expect(error, table).toBeNull();
      return ((data ?? []) as unknown as Record<string, string>[]).map((row) => row[column]).toSorted();
    };
    return {
      lines: await titles("phone_numbers", "number_e164"),
      talks: await titles("conversations", "id"),
      notes: await titles("messages", "body"),
      tasks: await titles("tasks", "title"),
      comments: await titles("task_comments", "body"),
      rules: await titles("number_access", "phone_number_id"),
    };
  }

  it("shows the owner both lines and everything on them, and not the Trash", async () => {
    await expect(seen(owner)).resolves.toEqual({
      lines: ["+12125550111", "+12125550112"],
      talks: [OPEN_TALK, CLOSED_TALK].toSorted(),
      notes: ["a note on the closed line", "a note on the open line"],
      tasks: ["Fix the tap", "Quote the bathroom", "Task on the closed line"],
      comments: ["a comment on the closed line"],
      rules: [CLOSED_LINE],
    });
  });

  it("shows a member kept off a line nothing of that line", async () => {
    await expect(seen(member)).resolves.toEqual({
      lines: ["+12125550111"],
      talks: [OPEN_TALK],
      notes: ["a note on the open line"],
      tasks: ["Fix the tap", "Quote the bathroom"],
      comments: [],
      rules: [],
    });
  });

  it("finds nothing of the closed line for that member when asked for by id", async () => {
    const reader = await louReaderFor(env, h.db, member);
    const asked = await Promise.all([
      reader.from("conversations").select("id").eq("id", CLOSED_TALK),
      reader.from("messages").select("id").eq("conversation_id", CLOSED_TALK),
      reader.from("tasks").select("id").eq("id", CLOSED_TASK),
      reader.from("task_comments").select("id").eq("task_id", CLOSED_TASK),
      reader.from("phone_numbers").select("id").eq("id", CLOSED_LINE),
      reader.from("tasks").select("id").not("deleted_at", "is", null),
      reader.from("tasks").select("id").or(`id.eq.${CLOSED_TASK},title.ilike.*closed*`),
    ]);
    expect(asked.map((answer) => answer.error)).toEqual(asked.map(() => null));
    expect(asked.map((answer) => answer.data)).toEqual(asked.map(() => []));
  });

  it("gives no reader to somebody the inbox is closed to", async () => {
    await expect(
      louReaderFor(env, h.db, { companyId: OURS, userId: MEMBER_ID, role: "bookkeeper" }),
    ).rejects.toMatchObject({ reason: "not_allowed" });
  });
});

describe("a pass the database should not honour", () => {
  it("signed by another key is refused", async () => {
    const pass = await signed(
      { role: "lou_reader", lou_company: OURS, lou_hidden: [] },
      "another-sample-secret-that-is-long-enough-000",
    );
    const { status } = await rest("tasks?select=title", { Authorization: `Bearer ${pass}` });
    expect(status).toBe(401);
  });

  it("that has expired is refused", async () => {
    const pass = await signed({ role: "lou_reader", lou_company: OURS, lou_hidden: [] }, jwtSecret, -60);
    const { status } = await rest("tasks?select=title", { Authorization: `Bearer ${pass}` });
    expect(status).toBe(401);
  });

  it("with no workspace on it reads nothing", async () => {
    const pass = await signed({ role: "lou_reader" });
    const { status, json } = await rest("tasks?select=title", { Authorization: `Bearer ${pass}` });
    expect(status).toBe(200);
    expect(json).toEqual([]);
  });

  it.each([
    ["does not say which numbers are hidden", {}],
    ["says null", { lou_hidden: null }],
    ["says a word", { lou_hidden: "none" }],
  ])("that names the workspace and %s reads nothing", async (_what, hidden) => {
    const pass = await signed({ role: "lou_reader", lou_company: OURS, ...hidden });
    for (const table of ["tasks", "contacts", "conversations", "phone_numbers"]) {
      const { status, json } = await rest(`${table}?select=id`, { Authorization: `Bearer ${pass}` });
      expect({ table, status, json }).toEqual({ table, status: 200, json: [] });
    }
  });

  it("no pass at all is refused", async () => {
    const { status } = await rest("tasks?select=title", {});
    expect(status).toBeGreaterThanOrEqual(401);
    expect(status).toBeLessThan(500);
  });

  it("is what the server signs: ninety seconds, one workspace, the read-only role", async () => {
    const pass = await louPass(env, OURS, []);
    const claims = JSON.parse(Buffer.from(pass.split(".")[1] ?? "", "base64url").toString()) as {
      role: string;
      lou_company: string;
      exp: number;
      iat: number;
    };
    expect(claims.role).toBe("lou_reader");
    expect(claims.lou_company).toBe(OURS);
    expect(claims.exp - claims.iat).toBe(90);
  });
});
