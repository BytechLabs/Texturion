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

    for (const path of ["admin", "admin/users", "/admin/users", "%61dmin/users", "Admin/users", "admin%2fusers", "sso%2f..%2fadmin"]) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other reads easier when it fails
      expect((await send(`/auth/v1/${path}`)).status, path).toBe(404);
    }
    expect(asked).toHaveLength(1);
  });

  it.each([
    "token", "signup", "user", "otp", "verify", "recover", "logout", "authorize", "callback", "resend",
    ".well-known/jwks.json", "factors/6f0c/challenge", "factors/6F0C-a1/verify",
  ])("passes %s on", async (path) => {
    const passed = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", passed);
    const { passOn } = await import("./moving");
    const env = getEnv({ ...bindings(), SUPABASE_URL: OLD });
    expect((await passOn(new Request(`https://api.loonext.com/auth/v1/${path}`), env))?.status).toBe(204);
    expect(passed).toHaveBeenCalledOnce();
  });

  it("asks one address that sends too much to wait, in a way that signs nobody out", async () => {
    const passed = vi.fn(async () => new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", passed);
    const limit = vi.fn(async ({ key }: { key: string }) => ({ success: !key.endsWith("203.0.113.9") }));
    const env = getEnv({ ...bindings(), SUPABASE_URL: OLD, SIGN_IN_RATE_LIMITER: { limit } });
    const { passOn } = await import("./moving");
    const from = async (address: string, grant: string) =>
      passOn(new Request(`https://api.loonext.com/auth/v1/token?grant_type=${grant}`, {
        method: "POST", headers: { "cf-connecting-ip": address }, body: "{}",
      }), env);

    const stopped = await from("203.0.113.9", "password");
    expect(stopped?.status).toBe(503);
    expect(stopped?.headers.get("access-control-allow-origin")).toBe(env.APP_ORIGIN);
    expect(passed).not.toHaveBeenCalled();
    expect((await from("203.0.113.8", "password"))?.status).toBe(429);
    expect((await from("203.0.113.8", "refresh_token"))?.status).toBe(503);
  });
});
