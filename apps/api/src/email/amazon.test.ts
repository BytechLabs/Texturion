/**
 * D266: which service sends an email, and what happens when it won't. The
 * requests are the real ones, over the stubbed fetch edge.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { getEnv } from "../env";
import type { Env } from "../env";
import { deployPostureRefusals } from "../environments/policy";
import { endpoint, makeHarness } from "../test/billing-support";
import { eventsCaptured, resetCaptures } from "../test/capture-mock";
import { rigEnv } from "../test/rig-env";
import { completeEnv, stubFetch } from "../test/support";
import { sendEmail } from "./resend";

vi.mock(import("../observability/capture"), async () =>
  (await import("../test/capture-mock")).captureModuleMock(),
);

const env: Env = {
  ...completeEnv(),
  SES_REGION: "ca-central-1",
  SES_ACCESS_KEY_ID: "sample-id",
  SES_SECRET_ACCESS_KEY: "sample-secret",
};

const AMAZON = /^https:\/\/email\.ca-central-1\.amazonaws\.com\/v2\/email\/outbound-emails$/;
const RESEND = /^https:\/\/api\.resend\.com\/emails/;

const CLAIM = /\/rpc\/api_claim_email_send$/;

const message = { to: "dana@example.com", subject: "Hello", html: "<p>Hi</p>", text: "Hi" };

type Answer = Parameters<typeof endpoint>[2];

/** The requests go out together, so their order says nothing. */
function recipient(call: { json: () => unknown }): string {
  return (call.json() as { Destination: { ToAddresses: string[] } }).Destination.ToAddresses.join(",");
}

/** Holds the claims as the database does (supabase/tests/email_sends.test.sql). */
function world(answers: { amazon?: Answer; resend?: Answer; claim?: Answer; alertsToday?: number } = {}) {
  const claims = new Map<string, string>();
  let alerts = answers.alertsToday ?? 0;
  const harness = makeHarness([
    endpoint("POST", CLAIM, answers.claim ?? ((call) => {
      const { p_key: key } = call.json() as { p_key: string };
      const known = claims.get(key);
      if (known === undefined) claims.set(key, "");
      return Response.json(known ?? null);
    })),
    endpoint("POST", /\/rpc\/api_count_alert_emails$/, (call) => {
      alerts += (call.json() as { p_count: number }).p_count;
      return Response.json(alerts);
    }),
    endpoint("POST", /\/rpc\/api_finish_email_send$/, (call) => {
      const { p_key: key, p_message_id: id } = call.json() as { p_key: string; p_message_id: string | null };
      if (id === null) claims.delete(key);
      else claims.set(key, id);
      return new Response(null, { status: 204 });
    }),
    endpoint("GET", /\/rest\/v1\/email_suppressions/, () => []),
    endpoint("POST", AMAZON, answers.amazon ?? ((call) => ({ MessageId: `amazon:${recipient(call)}` }))),
    endpoint("POST", RESEND, answers.resend ?? (() => ({ id: "resend-1" }))),
  ]);
  stubFetch(harness.route);
  return {
    amazon: () => harness.callsTo("POST", AMAZON),
    resend: () => harness.callsTo("POST", RESEND),
    claims: () => harness.callsTo("POST", CLAIM),
  };
}

const refusal = (status: number) => () => new Response("refused", { status });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetCaptures();
});

describe("every email", () => {
  it("goes to Amazon, signed, one request per person", async () => {
    const w = world();
    const result = await sendEmail(env, {
      ...message,
      to: ["dana@example.com", "sam@example.com"],
      headers: { "List-Unsubscribe": "<https://app.example.com/settings>" },
    });

    expect(result).toEqual({ id: "amazon:dana@example.com" });
    expect(w.resend()).toHaveLength(0);
    const calls = w.amazon();
    expect(calls.map(recipient).toSorted()).toEqual(["dana@example.com", "sam@example.com"]);
    expect(calls[0].headers.get("authorization")).toMatch(
      /^AWS4-HMAC-SHA256 Credential=sample-id\/\d{8}\/ca-central-1\/ses\/aws4_request, /,
    );
    expect(calls[0].json()).toMatchObject({
      FromEmailAddress: env.RESEND_FROM,
      ReplyToAddresses: ["support@loonext.com"],
      ConfigurationSetName: "loonext",
      Content: {
        Simple: {
          Subject: { Data: "Hello" },
          Body: { Html: { Data: "<p>Hi</p>" } },
          Headers: [{ Name: "List-Unsubscribe", Value: "<https://app.example.com/settings>" }],
        },
      },
    });
    expect(eventsCaptured("email_sent")).toHaveLength(2);
  });

  it("goes to Amazon when a customer can't afford to miss it too, from the address for those", async () => {
    const w = world();
    await sendEmail({ ...env, RESEND_FROM_CRITICAL: "Loonext <accounts@example.com>" }, { ...message, critical: true });
    expect(w.amazon()[0].json()).toMatchObject({ FromEmailAddress: "Loonext <accounts@example.com>" });
    expect(w.resend()).toHaveLength(0);
  });

  it("goes through Resend when Amazon refuses it, as a paused account does", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue();
    const w = world({ amazon: refusal(400) });
    await expect(sendEmail(env, message)).resolves.toEqual({ id: "resend-1" });
    expect(w.resend()).toHaveLength(1);
    expect(logged).toHaveBeenCalledWith("email-amazon-refused:", expect.stringContaining("HTTP 400"));
  });

  it("is not sent a second way when Amazon may have sent it", async () => {
    const w = world({ amazon: () => { throw new DOMException("The operation timed out.", "TimeoutError"); } });
    await expect(sendEmail(env, message)).rejects.toThrow("timed out");
    expect(w.resend()).toHaveLength(0);
  });

  it("leaves Resend's allowance alone for news the phone also gets", async () => {
    const w = world({ amazon: refusal(429) });
    await expect(sendEmail(env, { ...message, pushCarriesIt: true })).rejects.toThrow("HTTP 429");
    expect(w.resend()).toHaveLength(0);
  });

  it("stops alerts at 5,000 a day, and says so once", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue();
    const w = world({ alertsToday: 4999 });
    const alert = { ...message, pushCarriesIt: true };
    await expect(sendEmail(env, alert)).resolves.toEqual({ id: "amazon:dana@example.com" });
    await expect(sendEmail(env, alert)).resolves.toEqual({ id: null });
    await expect(sendEmail(env, alert)).resolves.toEqual({ id: null });
    expect(w.amazon()).toHaveLength(1);
    expect(w.resend()).toHaveLength(0);
    expect(logged.mock.calls.filter(([key]) => key === "email-alerts-used-up:")).toHaveLength(1);

    await expect(sendEmail(env, message)).resolves.toEqual({ id: "amazon:dana@example.com" });
  });

  it("does not fail when one person got it, or a retry would write to them twice", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue();
    let first = true;
    world({
      amazon: () => {
        if (!first) return new Response("", { status: 400 });
        first = false;
        return { MessageId: "amazon-1" };
      },
    });
    await expect(
      sendEmail(env, { ...message, to: ["dana@example.com", "sam@example.com"], pushCarriesIt: true }),
    ).resolves.toEqual({ id: "amazon-1" });
    expect(logged).toHaveBeenCalledWith("email-amazon-partial:", expect.stringContaining("HTTP 400"));
  });
});

describe("email that may be tried again", () => {
  const bill = { ...message, to: ["dana@example.com", "sam@example.com"], idempotencyKey: "receipt:1" };
  const timeout = () => { throw new DOMException("The operation timed out.", "TimeoutError"); };

  it("goes out once, and a retry gets the same id", async () => {
    const w = world();
    await expect(sendEmail(env, bill)).resolves.toEqual({ id: "amazon:dana@example.com" });
    await expect(sendEmail(env, bill)).resolves.toEqual({ id: "amazon:dana@example.com" });
    expect(w.amazon()).toHaveLength(2);
    expect(JSON.stringify(w.claims().map((call) => call.json()))).not.toContain("example.com");
  });

  it("goes on a retry only to the person who didn't get it", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    let refuseSam = true;
    const w = world({
      amazon: (call) => (recipient(call) === "sam@example.com" && refuseSam
        ? new Response("", { status: 400 })
        : { MessageId: "amazon-1" }),
      resend: refusal(429),
    });
    await expect(sendEmail(env, bill)).rejects.toThrow("Resend send failed: HTTP 429");
    refuseSam = false;
    await sendEmail(env, bill);
    expect(w.amazon().map(recipient).filter((to) => to === "dana@example.com")).toHaveLength(1);
    expect(w.amazon().map(recipient).filter((to) => to === "sam@example.com")).toHaveLength(2);
  });

  it("gives Resend a key too when Amazon refuses it", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const w = world({ amazon: refusal(400) });
    await sendEmail(env, { ...bill, to: "dana@example.com" });
    expect(w.resend()[0].headers.get("idempotency-key")).toMatch(/^[\da-f]{64}$/);
  });

  it("is not repeated at once after a timeout, because it may have arrived", async () => {
    const w = world({ amazon: timeout });
    await expect(sendEmail(env, { ...bill, to: "dana@example.com" })).rejects.toThrow("timed out");
    await expect(sendEmail(env, { ...bill, to: "dana@example.com" })).rejects.toThrow("still sending");
    expect(w.amazon()).toHaveLength(1);
  });

  it("goes out when the database can't be asked", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const w = world({ claim: () => new Response("{}", { status: 500 }) });
    await expect(sendEmail(env, bill)).resolves.toEqual({ id: "amazon:dana@example.com" });
    expect(w.amazon()).toHaveLength(2);
  });
});

describe("setting it up", () => {
  it.each(["SES_REGION", "SES_ACCESS_KEY_ID", "SES_SECRET_ACCESS_KEY"] as const)(
    "sends everything through Resend without %s",
    async (name) => {
      const w = world();
      await sendEmail({ ...env, [name]: undefined }, message);
      expect(w.amazon()).toHaveLength(0);
      expect(w.resend()).toHaveLength(1);
    },
  );

  it("refuses to start the rig with it, which has no guard for Amazon", () => {
    expect(deployPostureRefusals({ ...getEnv(rigEnv()), SES_ACCESS_KEY_ID: "sample-id" })).toEqual([
      "SES_ACCESS_KEY_ID is set, and the rig's email goes through the guard",
    ]);
  });
});
