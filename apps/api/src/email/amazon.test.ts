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

const message = { to: "dana@example.com", subject: "Hello", html: "<p>Hi</p>", text: "Hi" };

type Answer = () => unknown;

/** The requests go out together, so their order says nothing. */
function recipient(call: { json: () => unknown }): string {
  return (call.json() as { Destination: { ToAddresses: string[] } }).Destination.ToAddresses.join(",");
}

function world(answers: { amazon?: Answer; resend?: Answer } = {}) {
  const harness = makeHarness([
    endpoint("GET", /\/rest\/v1\/email_suppressions/, () => []),
    endpoint("POST", AMAZON, answers.amazon ?? ((call) => ({ MessageId: `amazon:${recipient(call)}` }))),
    endpoint("POST", RESEND, answers.resend ?? (() => ({ id: "resend-1" }))),
  ]);
  stubFetch(harness.route);
  return {
    amazon: () => harness.callsTo("POST", AMAZON),
    resend: () => harness.callsTo("POST", RESEND),
  };
}

const refusal = (status: number) => () => new Response("refused", { status });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetCaptures();
});

describe("everyday email", () => {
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

describe("email a customer can't afford to miss, or that may be sent again", () => {
  it.each([{ critical: true }, { idempotencyKey: "receipt:1" }])("goes through Resend: %o", async (extra) => {
    const w = world();
    await expect(sendEmail(env, { ...message, ...extra })).resolves.toEqual({ id: "resend-1" });
    expect(w.amazon()).toHaveLength(0);
  });

  it("goes to Amazon once Resend's allowance is used up", async () => {
    const w = world({ resend: refusal(429) });
    await expect(sendEmail(env, { ...message, critical: true })).resolves.toEqual({ id: "amazon:dana@example.com" });
    expect(w.amazon()).toHaveLength(1);
  });

  it("fails as before on any other refusal", async () => {
    const w = world({ resend: refusal(500) });
    await expect(sendEmail(env, { ...message, critical: true })).rejects.toThrow("Resend send failed: HTTP 500");
    expect(w.amazon()).toHaveLength(0);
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
