/** The pages behind the emails about giving a workspace back (D337). */
import { createHmac } from "node:crypto";

import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { encrypt, signInOf } from "../sign-in/secrets";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { publicRecoveryRoutes, recoveryRoutes } from "./recovery";

const env = {
  ...completeEnv(),
  SUPABASE_URL: completeEnv().API_ORIGIN,
  AUTH_DB: { connectionString: "postgres://sign-in" }, SIGN_IN_KEYS: "[]", SIGN_IN_SECRET: "a".repeat(64),
};
/** The example of RFC 6238, in the letters an app takes. */
const SECRET = ["GEZD", "GNBV", "GY3T", "QOJQ"].join("").repeat(2);
const FACTOR = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const USER = "3c5d7e9f-1a2b-4c4d-8e8f-0a2b4c6d8e1f";
const LINK = {
  kind: "object", email: "dana@example.com", company_name: "Harbour Plumbing", person: "Dana Reyes",
  used: false, objected: false, given_back: false, second_step: false,
};

const app = new Hono<AppEnv>();
app.use("/v1/*", async (c, next) => {
  c.set("userId", USER);
  await next();
});
app.route("/", publicRecoveryRoutes);
app.route("/v1", recoveryRoutes);
app.onError((_, c) => c.json({}, 500));

afterEach(() => {
  vi.unstubAllGlobals();
});

interface World {
  link?: object | null;
  secret?: string;
  isTaken?: boolean;
  isEnrolled?: boolean;
}

function world({ link = LINK, secret, isTaken = true, isEnrolled = false }: World) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_read_support_link", () => Response.json(link));
  for (const name of ["api_support_object", "api_support_prove_email", "api_support_prove_second_step", "api_support_vouch"]) {
    sb.on("POST", `/rest/v1/rpc/${name}`, () => Response.json(isTaken));
  }
  sb.on("POST", "/rest/v1/rpc/api_support_second_step", () => Response.json(secret ? { factor_id: FACTOR, secret } : null));
  sb.on("POST", "/rest/v1/rpc/user_has_verified_mfa", () => Response.json(isEnrolled));
  sb.on("POST", "/rest/v1/rpc/api_support_work", () => Response.json([]));
  stubFetch(sb.route);
  return { sb, names: () => sb.calls.map(({ path }) => path.replace("/rest/v1/rpc/", "")) };
}

const call = (method: string, path: string, body?: object) => app.request(path, {
  method, headers: { Origin: env.APP_ORIGIN, "Content-Type": "application/json" }, body: body && JSON.stringify(body),
}, env);

it("shows who wrote and changes nothing by being opened", async () => {
  const { sb, names } = world({});
  const res = await call("GET", "/recovery/secret");
  expect(res.headers.get("access-control-allow-origin")).toBe(env.APP_ORIGIN);
  await expect(res.json()).resolves.toEqual(LINK);
  expect(names()).toEqual(["api_read_support_link"]);
  // Only the link's hash leaves the Worker.
  expect(JSON.stringify(sb.calls[0].body)).not.toContain("secret");
});

it("takes an objection and tells us at once", async () => {
  const { names } = world({});
  expect((await call("POST", "/recovery/secret")).status).toBe(200);
  await vi.waitFor(() => { expect(names()).toContain("api_support_work"); });
  expect(names()).toContain("api_support_object");
  expect(names()).not.toContain("api_support_prove_email");
});

it("counts a press in the email as proof of the address, and asks for the app", async () => {
  const { names } = world({ link: { ...LINK, kind: "email", second_step: true } });
  await expect((await call("POST", "/recovery/secret")).json()).resolves.toMatchObject({ second_step: true });
  expect(names()).toContain("api_support_prove_email");
  expect(names()).not.toContain("api_support_object");
});

it("takes a colleague's no without a sign-in, and never a yes", async () => {
  const { names } = world({ link: { ...LINK, kind: "colleague" } });
  expect((await call("POST", "/recovery/secret")).status).toBe(200);
  expect(names()).toContain("api_support_object");
  expect(names()).not.toContain("api_support_vouch");
});

it("has nothing for a link that is over", async () => {
  const { names } = world({ link: null });
  expect((await call("GET", "/recovery/secret")).status).toBe(404);
  expect((await call("POST", "/recovery/secret")).status).toBe(404);
  expect(names()).toEqual(["api_read_support_link", "api_read_support_link"]);
});

/** The code the app shows now. */
function codeNow(): string {
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac("sha1", "12345678901234567890").update(step).digest();
  const at = mac[19] & 0xF;
  return String((mac.readUInt32BE(at) & 0x7F_FF_FF_FF) % 1_000_000).padStart(6, "0");
}

it("takes a code of the old authenticator app once the database counts its half minute", async () => {
  const secret = await encrypt(signInOf(env)!, "factor", SECRET);
  const code = codeNow();
  const { sb } = world({ secret });
  expect((await call("POST", "/recovery/secret/code", { code })).status).toBe(200);
  expect(sb.find("POST", "/rest/v1/rpc/api_support_prove_second_step")[0].body).toMatchObject({
    p_factor: FACTOR, p_step: expect.any(Number),
  });
  world({ secret, isTaken: false });
  expect((await call("POST", "/recovery/secret/code", { code })).status).toBe(409);
});

it("refuses a wrong code without asking the database to count it", async () => {
  const { names } = world({ secret: await encrypt(signInOf(env)!, "factor", SECRET) });
  expect((await call("POST", "/recovery/secret/code", { code: "12" })).status).toBe(409);
  expect(names()).toEqual([]);
  const wrong = codeNow() === "000000" ? "000001" : "000000";
  expect((await call("POST", "/recovery/secret/code", { code: wrong })).status).toBe(409);
  expect(names()).toEqual(["api_support_second_step"]);
});

it("takes a colleague's word with who they are signed in as", async () => {
  const { sb } = world({});
  expect((await call("POST", "/v1/recovery/vouch", { token: "secret" })).status).toBe(200);
  const [{ body }] = sb.find("POST", "/rest/v1/rpc/api_support_vouch");
  expect(body).toMatchObject({ p_user: USER });
  expect(JSON.stringify(body)).not.toContain("secret");
  world({ isTaken: false });
  expect((await call("POST", "/v1/recovery/vouch", { token: "secret" })).status).toBe(403);
});

it("asks a colleague who has a second step for it first", async () => {
  const { names } = world({ isEnrolled: true });
  const res = await call("POST", "/v1/recovery/vouch", { token: "secret" });
  await expect(res.json()).resolves.toMatchObject({ error: { code: "mfa_challenge_required" } });
  expect(names()).not.toContain("api_support_vouch");
});
