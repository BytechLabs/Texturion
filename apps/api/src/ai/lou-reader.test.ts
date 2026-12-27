import { decodeProtectedHeader, exportJWK, generateKeyPair, jwtVerify } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MEMBER_ROLES, roleHasCapability } from "@loonext/shared";

import type { Env } from "../env";
import { completeEnv } from "../test/support";
import {
  LOU_PASS_SECONDS,
  louPass,
  louReader,
  louReaderConfigured,
  louReaderFor,
  LouUnavailableError,
} from "./lou-reader";

const COMPANY = "10000000-0000-4000-8000-0000000000a1";
const SECRET = "sample-shared-secret-of-at-least-32-characters";
const PUBLISHABLE = "sb_publishable_sample";
const HIDDEN_LINE = "10000000-0000-4000-8000-0000000000f2";
const MEMBER = "10000000-0000-4000-8000-000000000002";

function env(overrides: Partial<Env> = {}): Env {
  return {
    ...completeEnv(),
    SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
    LOU_PASS_SIGNING_KEY: SECRET,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Lou's pass to the database", () => {
  it("names the read-only role and one workspace, and expires", async () => {
    const now = Date.UTC(2026, 11, 27, 9, 0, 0);
    const pass = await louPass(env(), COMPANY, [], now);
    const { payload } = await jwtVerify(pass, new TextEncoder().encode(SECRET), {
      currentDate: new Date(now),
    });
    expect(payload).toEqual({
      role: "lou_reader",
      lou_company: COMPANY,
      lou_hidden: [],
      iat: now / 1000,
      exp: now / 1000 + LOU_PASS_SECONDS,
    });
  });

  it("is refused once it has expired", async () => {
    const now = Date.UTC(2026, 11, 27, 9, 0, 0);
    const pass = await louPass(env(), COMPANY, [], now);
    await expect(
      jwtVerify(pass, new TextEncoder().encode(SECRET), {
        currentDate: new Date(now + (LOU_PASS_SECONDS + 1) * 1000),
      }),
    ).rejects.toThrow("timestamp check failed");
  });

  it("signs with a private key and says which one", async () => {
    const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
    const jwk = { ...(await exportJWK(privateKey)), alg: "ES256", kid: "sample-key" };
    const pass = await louPass(env({ LOU_PASS_SIGNING_KEY: JSON.stringify(jwk) }), COMPANY, []);
    expect(decodeProtectedHeader(pass)).toEqual({ alg: "ES256", kid: "sample-key", typ: "JWT" });
    const { payload } = await jwtVerify(pass, publicKey);
    expect(payload.lou_company).toBe(COMPANY);
  });

  it.each(["", "*", "not-a-workspace", `${COMPANY}' or '1'='1`, "null"])(
    "will not sign for %j",
    async (companyId) => {
      await expect(louPass(env(), companyId, [])).rejects.toThrow("workspace id");
    },
  );

  it("names the numbers hidden from the person asking", async () => {
    const pass = await louPass(env(), COMPANY, [HIDDEN_LINE]);
    const { payload } = await jwtVerify(pass, new TextEncoder().encode(SECRET));
    expect(payload.lou_hidden).toEqual([HIDDEN_LINE]);
  });

  it.each(["", "*", "null", `${HIDDEN_LINE}","${COMPANY}`])(
    "will not sign with %j as a hidden number",
    async (id) => {
      await expect(louPass(env(), COMPANY, [HIDDEN_LINE, id])).rejects.toThrow("phone number ids");
      expect(() => louReader(env(), COMPANY, [id])).toThrow("phone number ids");
    },
  );
});

describe("Lou's database client", () => {
  it.each([
    ["the signing key", { LOU_PASS_SIGNING_KEY: undefined }],
    ["the publishable key", { SUPABASE_PUBLISHABLE_KEY: undefined }],
  ])("does not exist without %s", (_name, missing) => {
    const partial = env(missing);
    expect(louReaderConfigured(partial)).toBe(false);
    expect(() => louReader(partial, COMPANY, [])).toThrow(LouUnavailableError);
  });

  it("will not be made for anything but a workspace id", () => {
    expect(() => louReader(env(), "*", [])).toThrow("workspace id");
  });

  it("sends the publishable key and the pass, never the secret key", async () => {
    const seen: Request[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(new Request(input instanceof Request ? input : String(input), init));
      return Response.json([]);
    });
    const configured = env();

    await louReader(configured, COMPANY, []).from("tasks").select("id");
    await louReader(configured, COMPANY, []).from("tasks").select("id");

    expect(seen).toHaveLength(2);
    for (const request of seen) {
      expect(request.headers.get("apikey")).toBe(PUBLISHABLE);
      const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
      const { payload } = await jwtVerify(bearer, new TextEncoder().encode(SECRET));
      expect(payload.role).toBe("lou_reader");
      expect(payload.lou_company).toBe(COMPANY);
      expect(JSON.stringify([...request.headers])).not.toContain(configured.SUPABASE_SECRET_KEY);
    }
  });

  it("gives each workspace its own pass", async () => {
    const other = "10000000-0000-4000-8000-0000000000b1";
    const companies: unknown[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input instanceof Request ? input : String(input), init);
      const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
      const { payload } = await jwtVerify(bearer, new TextEncoder().encode(SECRET));
      companies.push(payload.lou_company);
      return Response.json([]);
    });
    const configured = env();

    await louReader(configured, COMPANY, []).from("tasks").select("id");
    await louReader(configured, other, []).from("tasks").select("id");

    expect(companies).toEqual([COMPANY, other]);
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

  /** The hidden numbers on the pass of the next read. */
  async function hiddenOnPass(reader: Awaited<ReturnType<typeof louReaderFor>>) {
    let hidden: unknown;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input instanceof Request ? input : String(input), init);
      const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
      ({ lou_hidden: hidden } = (await jwtVerify(bearer, new TextEncoder().encode(SECRET))).payload);
      return Response.json([]);
    });
    await reader.from("tasks").select("id");
    return hidden;
  }

  it("puts the numbers the app hides from a member on the pass", async () => {
    const { db, rpc } = appDb([
      { phone_number_id: HIDDEN_LINE, level: "none" },
      { phone_number_id: "10000000-0000-4000-8000-0000000000f3", level: "note" },
    ]);
    const reader = await louReaderFor(env(), db, { companyId: COMPANY, userId: MEMBER, role: "member" });
    // Hidden only: a line the member may read and not text on is still theirs to read.
    await expect(hiddenOnPass(reader)).resolves.toEqual([HIDDEN_LINE]);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("member_number_levels", {
      p_user_id: MEMBER,
      p_company_id: COMPANY,
    });
  });

  it("hides nothing from an owner, and says so with an empty list", async () => {
    const { db, rpc } = appDb([]);
    const reader = await louReaderFor(env(), db, { companyId: COMPANY, userId: MEMBER, role: "owner" });
    await expect(hiddenOnPass(reader)).resolves.toEqual([]);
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
      louReaderFor(env({ LOU_PASS_SIGNING_KEY: undefined }), db, {
        companyId: COMPANY,
        userId: MEMBER,
        role: "owner",
      }),
    ).rejects.toMatchObject({ reason: "not_configured" });
    expect(rpc).not.toHaveBeenCalled();
  });
});
