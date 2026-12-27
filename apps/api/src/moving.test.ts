import { afterEach, describe, expect, it, vi } from "vitest";

import { getEnv } from "./env";
import worker from "./index";
import { completeEnv } from "./test/support";

const OLD = "https://abcdefghijkl.supabase.co";
const bindings = () => ({
  ...completeEnv(),
  DB: { connectionString: "postgres://api_server@127.0.0.1/postgres" },
  AUTH_DB: { connectionString: "postgres://auth_server@127.0.0.1/postgres" },
  SIGN_IN_KEYS: "[]",
  SIGN_IN_SECRET: "a-secret-for-tests-0123456789abcdef",
});
const context = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("while people still sign in at Supabase", () => {
  it("leaves our own database unused until the address changes", () => {
    expect(getEnv({ ...bindings(), SUPABASE_URL: OLD })).toMatchObject({ DB: undefined, AUTH_DB: undefined });
    expect(getEnv({ ...bindings(), SUPABASE_URL: "https://api.loonext.com" }).DB).toBeDefined();
  });

  it("passes sign-in on as it came, and never what only a server may ask", async () => {
    const asked: Request[] = [];
    // Nobody can add a header to an answer that came from fetch, and ours have to go on.
    const answered = await fetch("data:application/json,{}");
    vi.stubGlobal("fetch", async (request: Request) => {
      asked.push(request);
      return answered.clone();
    });
    const env = { ...bindings(), SUPABASE_URL: OLD };
    const send = async (path: string) =>
      worker.fetch(new Request(`https://api.loonext.com${path}`, {
        method: "POST", headers: { apikey: "key" }, body: '{"email":"ann@example.com"}',
      }), env, context);

    const answer = await send("/auth/v1/token?grant_type=password");
    expect(answer.status).toBe(200);
    await expect(answer.text()).resolves.toBe("{}");
    expect(asked[0].url).toBe(`${OLD}/auth/v1/token?grant_type=password`);
    expect(asked[0].headers.get("apikey")).toBe("key");
    await expect(asked[0].json()).resolves.toEqual({ email: "ann@example.com" });

    expect((await send("/auth/v1/admin/users")).status).toBe(404);
    expect(asked).toHaveLength(1);
  });
});
