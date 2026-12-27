import { decodeProtectedHeader, exportJWK, generateKeyPair, jwtVerify } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { completeEnv } from "../test/support";
import {
  LOU_PASS_SECONDS,
  louPass,
  louReader,
  louReaderConfigured,
  LouUnavailableError,
} from "./lou-reader";

const COMPANY = "10000000-0000-4000-8000-0000000000a1";
const SECRET = "sample-shared-secret-of-at-least-32-characters";
const PUBLISHABLE = "sb_publishable_sample";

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
    const pass = await louPass(env(), COMPANY, now);
    const { payload } = await jwtVerify(pass, new TextEncoder().encode(SECRET), {
      currentDate: new Date(now),
    });
    expect(payload).toEqual({
      role: "lou_reader",
      lou_company: COMPANY,
      iat: now / 1000,
      exp: now / 1000 + LOU_PASS_SECONDS,
    });
  });

  it("is refused once it has expired", async () => {
    const now = Date.UTC(2026, 11, 27, 9, 0, 0);
    const pass = await louPass(env(), COMPANY, now);
    await expect(
      jwtVerify(pass, new TextEncoder().encode(SECRET), {
        currentDate: new Date(now + (LOU_PASS_SECONDS + 1) * 1000),
      }),
    ).rejects.toThrow("timestamp check failed");
  });

  it("signs with a private key and says which one", async () => {
    const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
    const jwk = { ...(await exportJWK(privateKey)), alg: "ES256", kid: "sample-key" };
    const pass = await louPass(env({ LOU_PASS_SIGNING_KEY: JSON.stringify(jwk) }), COMPANY);
    expect(decodeProtectedHeader(pass)).toEqual({ alg: "ES256", kid: "sample-key", typ: "JWT" });
    const { payload } = await jwtVerify(pass, publicKey);
    expect(payload.lou_company).toBe(COMPANY);
  });

  it.each(["", "*", "not-a-workspace", `${COMPANY}' or '1'='1`, "null"])(
    "will not sign for %j",
    async (companyId) => {
      await expect(louPass(env(), companyId)).rejects.toThrow("workspace id");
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
    expect(() => louReader(partial, COMPANY)).toThrow(LouUnavailableError);
  });

  it("will not be made for anything but a workspace id", () => {
    expect(() => louReader(env(), "*")).toThrow("workspace id");
  });

  it("sends the publishable key and the pass, never the secret key", async () => {
    const seen: Request[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(new Request(input instanceof Request ? input : String(input), init));
      return Response.json([]);
    });
    const configured = env();

    await louReader(configured, COMPANY).from("tasks").select("id");
    await louReader(configured, COMPANY).from("tasks").select("id");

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

    await louReader(configured, COMPANY).from("tasks").select("id");
    await louReader(configured, other).from("tasks").select("id");

    expect(companies).toEqual([COMPANY, other]);
  });
});
