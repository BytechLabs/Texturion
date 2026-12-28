import { createHmac } from "node:crypto";

import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";

import { MEMBER_ROLES, roleHasCapability } from "@loonext/shared";

import { databasePressure, markDatabaseUnreachable } from "../db-pressure";
import type { Env } from "../env";
import { completeEnv } from "../test/support";
import {
  LOU_PASS_SECONDS,
  LOU_READER_SECONDS,
  louName,
  louPass,
  louReader,
  louReaderConfigured,
  louReaderFor,
  LouReadError,
  louScoped,
  louSql,
  louSteppedBack,
  LouUnavailableError,
} from "./lou-reader";
import type { LouQuery, LouTransaction } from "./lou-reader";

const COMPANY = "10000000-0000-4000-8000-0000000000a1";
/** Sample key: 32 bytes of 0x5A, as base64url. Shown once, used nowhere. */
const KEY_BYTES = Buffer.alloc(32, 0x5A);
const KEY = KEY_BYTES.toString("base64url");
const CONNECTION = "postgres://lou_reader:sample@db.invalid:5432/postgres";
const HIDDEN_LINE = "10000000-0000-4000-8000-0000000000f2";
const MEMBER = "10000000-0000-4000-8000-000000000002";

function env(overrides: Partial<Env> = {}): Env {
  return {
    ...completeEnv(),
    LOU_DB: { connectionString: CONNECTION },
    LOU_PASS_SIGNING_KEY: KEY,
    ...overrides,
  };
}

function claimsOf(pass: string): { c: string; h: string[]; exp: number } {
  return JSON.parse(Buffer.from(pass.split(".")[1] ?? "", "base64url").toString()) as {
    c: string;
    h: string[];
    exp: number;
  };
}

/** The check `public.lou_pass()` makes, done here with the same key. */
function signedByUs(pass: string, key = KEY_BYTES): boolean {
  const [version, claims, signature] = pass.split(".");
  const expected = createHmac("sha256", key).update(`${version}.${claims}`).digest("base64url");
  return signature === expected;
}

/** Stands in for the database: remembers what it was asked and answers with nothing. */
function recorder() {
  const asked: { connectionString: string; pass: string; query: LouQuery }[] = [];
  const transaction: LouTransaction = async (connectionString, pass, query) => {
    asked.push({ connectionString, pass, query });
    return [];
  };
  return { asked, transaction };
}

describe("Lou's pass to the database", () => {
  it("names one workspace, is signed with our key and expires", async () => {
    const now = Date.UTC(2026, 11, 27, 9, 0, 0);
    const pass = await louPass(env(), COMPANY, [], now);
    expect(pass).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    expect(claimsOf(pass)).toEqual({ c: COMPANY, h: [], exp: now / 1000 + LOU_PASS_SECONDS });
    expect(signedByUs(pass)).toBe(true);
    expect(signedByUs(pass, Buffer.alloc(32, 0xA5))).toBe(false);
  });

  it("names the numbers hidden from the person asking", async () => {
    const pass = await louPass(env(), COMPANY, [HIDDEN_LINE]);
    expect(claimsOf(pass).h).toEqual([HIDDEN_LINE]);
    expect(signedByUs(pass)).toBe(true);
  });

  it.each(["", "*", "not-a-workspace", `${COMPANY}' or '1'='1`, "null"])(
    "will not sign for %j",
    async (companyId) => {
      await expect(louPass(env(), companyId, [])).rejects.toThrow("workspace id");
    },
  );

  it.each(["", "*", "null", `${HIDDEN_LINE}","${COMPANY}`])(
    "will not sign with %j as a hidden number",
    async (id) => {
      await expect(louPass(env(), COMPANY, [HIDDEN_LINE, id])).rejects.toThrow("phone number ids");
      expect(() => louReader(env(), COMPANY, [id])).toThrow("phone number ids");
    },
  );

  it.each([
    ["a short key", Buffer.alloc(16, 0x5A).toString("base64url")],
    ["a pass phrase", "sample words that are not a key at all, however long they are"],
  ])("will not sign with %s", async (_what, key) => {
    await expect(louPass(env({ LOU_PASS_SIGNING_KEY: key }), COMPANY, [])).rejects.toThrow(
      "at least 32 bytes",
    );
  });
});

describe("a query for Lou's reader", () => {
  it("keeps what is put into it apart from its text", () => {
    const title = "'; drop table tasks; --";
    const query = louSql`select id from ${louName("tasks")} where title = ${title} limit ${5}`;
    expect(query.text).toBe('select id from "tasks" where title = $1 limit $2');
    expect(query.values).toEqual([title, 5]);
  });

  it("numbers a piece's values after the ones before it", () => {
    const since = louSql`created_at > ${"2026-12-01"} and status = ${"open"}`;
    const query = louSql`select id from tasks where title = ${"Fix the tap"} and ${since} limit ${3}`;
    expect(query.text).toBe(
      "select id from tasks where title = $1 and created_at > $2 and status = $3 limit $4",
    );
    expect(query.values).toEqual(["Fix the tap", "2026-12-01", "open", 3]);
  });

  it.each(["", "Tasks", "tasks; drop table tasks", 'tasks"', "public.tasks", "tasks --", "1tasks"])(
    "will not take %j as a name",
    (name) => {
      expect(() => louName(name)).toThrow("plain table or column name");
    },
  );

  it("treats a look-alike of a name as a value", () => {
    const fake = { quoted: "tasks; drop table tasks" };
    const query = louSql`select id from tasks where title = ${fake}`;
    expect(query.text).toBe("select id from tasks where title = $1");
    expect(query.values).toEqual([fake]);
  });
});

describe("the select as it travels", () => {
  const PASS = "v1.claims.signature-of-this-pass";

  it("carries the signature of its pass as one more value", () => {
    const scoped = louScoped(louSql`select id from tasks where title = ${"Fix the tap"}`, PASS);
    expect(scoped.text).toBe(
      "with lou_scope(pass) as (select $2::text) select id from tasks where title = $1",
    );
    expect(scoped.values).toEqual(["Fix the tap", "signature-of-this-pass"]);
  });

  it("joins a select that already begins with its own pieces", () => {
    const scoped = louScoped(louSql`with open as (select id from tasks) select count(*) from open`, PASS);
    expect(scoped.text).toBe(
      "with lou_scope(pass) as (select $1::text), open as (select id from tasks) select count(*) from open",
    );
    const again = louScoped(louSql`WITH RECURSIVE up as (select 1) select * from up`, PASS);
    expect(again.text).toBe("WITH RECURSIVE lou_scope(pass) as (select $1::text), up as (select 1) select * from up");
  });

  it("is never the same statement for two passes", () => {
    const query = louSql`select id from tasks`;
    const one = louScoped(query, "v1.claims.one");
    const two = louScoped(query, "v1.claims.two");
    expect(one.text).toBe(two.text);
    expect(one.values).not.toEqual(two.values);
  });
});

describe("a read the database refused", () => {
  it("keeps the code and nothing the database said", () => {
    const refused = new LouReadError("22P02");
    expect(refused.code).toBe("22P02");
    expect(refused.message).toBe("Lou's read was refused: 22P02");
    expect(refused.cause).toBeUndefined();
  });
});

describe("Lou's reader", () => {
  it.each([
    ["the signing key", { LOU_PASS_SIGNING_KEY: undefined }],
    ["its own way into the database", { LOU_DB: undefined }],
  ])("does not exist without %s", (_name, missing) => {
    const partial = env(missing);
    expect(louReaderConfigured(partial)).toBe(false);
    expect(() => louReader(partial, COMPANY, [])).toThrow(LouUnavailableError);
  });

  it("will not be made for anything but a workspace id", () => {
    expect(() => louReader(env(), "*", [])).toThrow("workspace id");
  });

  it("reads over its own connection, under a pass for its workspace", async () => {
    const { asked, transaction } = recorder();
    const query = louSql`select id from tasks`;
    await louReader(env(), COMPANY, [HIDDEN_LINE], transaction).read(query);

    expect(asked).toHaveLength(1);
    expect(asked[0]?.connectionString).toBe(CONNECTION);
    expect(asked[0]?.query).toBe(query);
    expect(signedByUs(asked[0]?.pass ?? "")).toBe(true);
    expect(claimsOf(asked[0]?.pass ?? "")).toMatchObject({ c: COMPANY, h: [HIDDEN_LINE] });
  });

  it("gives each workspace its own pass", async () => {
    const other = "10000000-0000-4000-8000-0000000000b1";
    const { asked, transaction } = recorder();
    const configured = env();
    await louReader(configured, COMPANY, [], transaction).read(louSql`select id from tasks`);
    await louReader(configured, other, [], transaction).read(louSql`select id from tasks`);
    expect(asked.map((read) => claimsOf(read.pass).c)).toEqual([COMPANY, other]);
  });

  it("signs one pass and reads under it for as long as it reads", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 27, 9, 0, 0) });
    try {
      const { asked, transaction } = recorder();
      const reader = louReader(env(), COMPANY, [], transaction);
      await reader.read(louSql`select id from tasks`);
      vi.advanceTimersByTime((LOU_READER_SECONDS - 1) * 1000);
      await reader.read(louSql`select id from tasks`);

      const [first, second] = asked.map((read) => read.pass);
      expect(second).toBe(first);
      // The pass outlives the reader, so the last read is never out of time.
      expect(LOU_PASS_SECONDS).toBeGreaterThan(LOU_READER_SECONDS);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops reading after a minute, so it is made again for the next request", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 27, 9, 0, 0) });
    try {
      const { asked, transaction } = recorder();
      const reader = louReader(env(), COMPANY, [], transaction);
      await reader.read(louSql`select id from tasks`);
      vi.advanceTimersByTime(LOU_READER_SECONDS * 1000);

      const late = reader.read(louSql`select id from tasks`);
      await expect(late).rejects.toBeInstanceOf(LouUnavailableError);
      await expect(late).rejects.toMatchObject({ reason: "not_allowed" });
      expect(asked).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("will not run text that louSql did not write", async () => {
    const { asked, transaction } = recorder();
    const reader = louReader(env(), COMPANY, [], transaction);
    const byHand = { text: "select id from tasks", values: [] } as unknown as LouQuery;
    await expect(reader.read(byHand)).rejects.toThrow("only what louSql wrote");
    expect(asked).toEqual([]);
  });

  it("will not run anything but one select", async () => {
    const { asked, transaction } = recorder();
    const reader = louReader(env(), COMPANY, [], transaction);
    for (const query of [
      louSql`delete from tasks`,
      louSql`update tasks set title = ${"Changed"}`,
      louSql`select id from tasks; select id from contacts`,
      louSql`set role postgres`,
      louSql`reset role`,
    ]) {
      await expect(reader.read(query)).rejects.toThrow("one select");
    }
    expect(asked).toEqual([]);
  });

  it("steps back when the request has seen the database struggle", async () => {
    const { asked, transaction } = recorder();
    const app = new Hono();
    app.use(databasePressure(() => []));
    app.get("/", async (c) => {
      const reader = louReader(env(), COMPANY, [], transaction);
      await reader.read(louSql`select id from tasks`);
      markDatabaseUnreachable();
      const after = await reader.read(louSql`select id from tasks`).catch((error: unknown) => error);
      return c.json({
        reason: after instanceof LouUnavailableError ? after.reason : null,
        steppedBack: louSteppedBack(after as Error),
      });
    });
    await expect((await app.request("/")).json()).resolves.toEqual({
      reason: "database_busy",
      steppedBack: true,
    });
    expect(asked).toHaveLength(1);
  });
});

describe("the reader for one member", () => {
  /** The server's own client, answering the app's rule about which numbers are hidden. */
  function appDb(levels: { phone_number_id: string; level: string }[] | Error) {
    const rpc = vi.fn(async () =>
      levels instanceof Error ? { data: null, error: levels } : { data: levels, error: null },
    );
    return { db: { rpc } as unknown as Parameters<typeof louReaderFor>[1], rpc };
  }

  /** The hidden numbers on the pass of this member's next read. */
  async function hiddenOnPass(
    db: Parameters<typeof louReaderFor>[1],
    role: (typeof MEMBER_ROLES)[number],
  ) {
    const { asked, transaction } = recorder();
    const reader = await louReaderFor(
      env(),
      db,
      { companyId: COMPANY, userId: MEMBER, role },
      transaction,
    );
    await reader.read(louSql`select id from tasks`);
    return claimsOf(asked[0]?.pass ?? "").h;
  }

  it("puts the numbers the app hides from a member on the pass", async () => {
    const { db, rpc } = appDb([
      { phone_number_id: HIDDEN_LINE, level: "none" },
      { phone_number_id: "10000000-0000-4000-8000-0000000000f3", level: "note" },
    ]);
    // Hidden only: a line the member may read and not text on is still theirs to read.
    await expect(hiddenOnPass(db, "member")).resolves.toEqual([HIDDEN_LINE]);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("member_number_levels", {
      p_user_id: MEMBER,
      p_company_id: COMPANY,
    });
  });

  it("hides nothing from an owner, and says so with an empty list", async () => {
    const { db, rpc } = appDb([]);
    await expect(hiddenOnPass(db, "owner")).resolves.toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("gives no reader when the app cannot say what is hidden", async () => {
    const { db } = appDb(new Error("the database is away"));
    await expect(
      louReaderFor(env(), db, { companyId: COMPANY, userId: MEMBER, role: "member" }),
    ).rejects.toThrow("member_number_levels failed");
  });

  it("gives no reader to a role the inbox is closed to", async () => {
    const closed = MEMBER_ROLES.filter((role) => !roleHasCapability(role, "conversations.read"));
    expect(closed).not.toHaveLength(0);
    for (const role of closed) {
      const { db, rpc } = appDb([]);
      await expect(
        louReaderFor(env(), db, { companyId: COMPANY, userId: MEMBER, role }),
      ).rejects.toMatchObject({ reason: "not_allowed" });
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it("gives no reader where Lou is not set up, before asking the database anything", async () => {
    const { db, rpc } = appDb([]);
    await expect(
      louReaderFor(env({ LOU_DB: undefined }), db, {
        companyId: COMPANY,
        userId: MEMBER,
        role: "owner",
      }),
    ).rejects.toMatchObject({ reason: "not_configured" });
    expect(rpc).not.toHaveBeenCalled();
  });
});
