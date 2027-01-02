/**
 * D266: how an email goes to Amazon, and what happens when Amazon won't take
 * it. The requests are the real ones, over the stubbed fetch edge.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { getEnv } from "../env";
import type { Env } from "../env";
import { endpoint, makeHarness } from "../test/billing-support";
import { eventsCaptured, resetCaptures } from "../test/capture-mock";
import { rigEnv } from "../test/rig-env";
import { completeEnv, stubFetch } from "../test/support";
import { sendEmail, sendWaitingEmails } from "./send";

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

const CLAIM = /\/rpc\/api_claim_email_send$/;

const message = { to: "dana@example.com", subject: "Hello", html: "<p>Hi</p>", text: "Hi", locale: "en" } as const;

type Answer = Parameters<typeof endpoint>[2];

/** The requests go out together, so their order says nothing. */
function recipient(call: { json: () => unknown }): string {
  return (call.json() as { Destination: { ToAddresses: string[] } }).Destination.ToAddresses.join(",");
}

/** Holds the claims as the database does (supabase/tests/email_sends.test.sql). */
function world(answers: { amazon?: Answer; claim?: Answer; alertsToday?: number; suppressed?: string[] } = {}) {
  const waiting: { id: string; message: unknown }[] = [];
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
    endpoint("GET", /\/rest\/v1\/email_suppressions/, () => (answers.suppressed ?? []).map((email) => ({ email }))),
    endpoint("POST", /\/rest\/v1\/waiting_emails/, (call) => {
      const { message: kept } = call.json() as { message: unknown };
      waiting.push({ id: `waiting-${waiting.length + 1}`, message: kept });
      return new Response(null, { status: 201 });
    }),
    endpoint("POST", /\/rpc\/api_claim_waiting_emails$/, () => Response.json(waiting)),
    endpoint("DELETE", /\/rest\/v1\/waiting_emails/, (call) => {
      const at = waiting.findIndex(({ id }) => call.url.searchParams.get("id") === `eq.${id}`);
      waiting.splice(at, 1);
      return new Response(null, { status: 204 });
    }),
    endpoint("POST", AMAZON, answers.amazon ?? ((call) => ({ MessageId: `amazon:${recipient(call)}` }))),
  ]);
  stubFetch(harness.route);
  return {
    amazon: () => harness.callsTo("POST", AMAZON),
    claims: () => harness.callsTo("POST", CLAIM),
    waiting,
  };
}

const refusal = (status: number) => () => new Response("refused", { status });

/** Amazon refuses with this answer the first few times, then takes the email. */
function busyTimes(times: number, status: number): Answer {
  let left = times;
  return () => {
    left -= 1;
    return left >= 0 ? new Response("busy", { status }) : { MessageId: "amazon-1" };
  };
}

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
    const calls = w.amazon();
    expect(calls.map(recipient).toSorted()).toEqual(["dana@example.com", "sam@example.com"]);
    expect(calls[0].headers.get("authorization")).toMatch(
      /^AWS4-HMAC-SHA256 Credential=sample-id\/\d{8}\/ca-central-1\/ses\/aws4_request, /,
    );
    expect(calls[0].json()).toMatchObject({
      FromEmailAddress: env.EMAIL_FROM,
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
    await sendEmail({ ...env, EMAIL_FROM_CRITICAL: "Loonext <accounts@example.com>" }, { ...message, critical: true });
    expect(w.amazon()[0].json()).toMatchObject({ FromEmailAddress: "Loonext <accounts@example.com>" });
  });

  it.each([429, 500, 503])("is tried again at once when Amazon answers that it is busy (%s)", async (status) => {
    const w = world({ amazon: busyTimes(2, status) });
    await expect(sendEmail(env, message)).resolves.toEqual({ id: "amazon-1" });
    expect(w.amazon()).toHaveLength(3);
    expect(eventsCaptured("email_sent")).toHaveLength(1);
  });

  it("is the caller's to try later when Amazon stays busy", async () => {
    const w = world({ amazon: refusal(429) });
    await expect(sendEmail(env, { ...message, orThrow: true })).rejects.toThrow("HTTP 429");
    expect(w.amazon()).toHaveLength(3);
  });

  it("is refused once, as by a paused account, and the caller hears why", async () => {
    const w = world({ amazon: refusal(400) });
    await expect(sendEmail(env, { ...message, orThrow: true })).rejects.toThrow("HTTP 400 — refused");
    expect(w.amazon()).toHaveLength(1);
  });

  it("is not sent again when Amazon may have sent it", async () => {
    const w = world({ amazon: () => { throw new DOMException("The operation timed out.", "TimeoutError"); } });
    await expect(sendEmail(env, { ...message, orThrow: true })).rejects.toThrow("timed out");
    expect(w.amazon()).toHaveLength(1);
  });

  it("stops alerts at 5,000 a day, and says so once", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue();
    const w = world({ alertsToday: 4999 });
    const alert = { ...message, pushCarriesIt: true };
    await expect(sendEmail(env, alert)).resolves.toEqual({ id: "amazon:dana@example.com" });
    await expect(sendEmail(env, alert)).resolves.toEqual({ id: null });
    await expect(sendEmail(env, alert)).resolves.toEqual({ id: null });
    expect(w.amazon()).toHaveLength(1);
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
    });
    await expect(sendEmail(env, bill)).rejects.toThrow("HTTP 400");
    refuseSam = false;
    await sendEmail(env, bill);
    expect(w.amazon().map(recipient).filter((to) => to === "dana@example.com")).toHaveLength(1);
    expect(w.amazon().map(recipient).filter((to) => to === "sam@example.com")).toHaveLength(2);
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

describe("an email that nobody else tries again", () => {
  const notice = { ...message, to: ["dana@example.com", "sam@example.com"] };

  it("is kept when Amazon refuses it, for the person who didn't get it, and sent later", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue();
    let refuseSam = true;
    const w = world({
      amazon: (call) => (recipient(call) === "sam@example.com" && refuseSam
        ? new Response("", { status: 400 })
        : { MessageId: "amazon-1" }),
    });
    await expect(sendEmail(env, notice)).resolves.toEqual({ id: "amazon-1" });
    expect(w.waiting).toEqual([{ id: "waiting-1", message: expect.objectContaining({ to: ["sam@example.com"], subject: "Hello" }) }]);
    expect(logged).toHaveBeenCalledWith("email-kept-for-later:", expect.stringContaining("HTTP 400"));

    // Still refused: it stays, and the job goes on.
    await sendWaitingEmails(env);
    expect(w.waiting).toHaveLength(1);

    refuseSam = false;
    await sendWaitingEmails(env);
    expect(w.waiting).toEqual([]);
    // The first two leave together, in either order.
    expect(w.amazon().map(recipient).toSorted()).toEqual(["dana@example.com", "sam@example.com", "sam@example.com", "sam@example.com"]);
    expect(w.amazon().at(-1)?.json()).toEqual(w.amazon().at(-2)?.json());
  });

  it("is dropped when the address has bounced since", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const suppressed: string[] = [];
    const w = world({ amazon: refusal(400), suppressed });
    await expect(sendEmail(env, message)).resolves.toEqual({ id: null });
    suppressed.push("dana@example.com");
    await sendWaitingEmails(env);
    expect(w.waiting).toEqual([]);
    expect(w.amazon()).toHaveLength(1);
  });

  it("is never one with a code, an alert or an advert in it", async () => {
    const w = world({ amazon: refusal(400) });
    for (const kind of [
      { orThrow: true },
      { idempotencyKey: "receipt:1" },
      { pushCarriesIt: true },
      { kind: "commercial" as const },
    ]) {
      await expect(sendEmail(env, { ...message, ...kind })).rejects.toThrow("HTTP 400");
    }
    expect(w.waiting).toEqual([]);
  });
});

describe("on the rig", () => {
  it("goes to the guard with the rig's token, and carries no key of ours", async () => {
    const rig = getEnv(rigEnv());
    const guard: Request[] = [];
    stubFetch(async (url, request) => {
      if (url.pathname === "/rest/v1/email_suppressions") return Response.json([]);
      if (url.href !== `${rig.SES_API_BASE}/v2/email/outbound-emails`) return undefined;
      guard.push(request);
      return Response.json({ MessageId: "rig-1" });
    });
    await expect(sendEmail(rig, message)).resolves.toEqual({ id: "rig-1" });
    expect(guard.map((request) => request.headers.get("authorization"))).toEqual([
      `Bearer ${rig.TELNYX_API_KEY}`,
    ]);
  });
});
