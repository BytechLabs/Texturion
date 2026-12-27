/** D266: bounces and complaints from Amazon reach the same list as Resend's. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventsCaptured, resetCaptures } from "../test/capture-mock";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import type { Env } from "../env";
import { amazonEmailWebhookRoute } from "./amazon-email";

vi.mock(import("../observability/capture"), async () =>
  (await import("../test/capture-mock")).captureModuleMock(),
);

const KEY = "sample-events-key-".repeat(3);
const env: Env = { ...completeEnv(), SES_EVENTS_KEY: KEY };

function world() {
  const sb = supabaseStub(env);
  const recorded: unknown[] = [];
  sb.on("POST", "/rest/v1/rpc/record_email_event", (call) => {
    recorded.push(call.body);
    return { suppressed: false };
  });
  stubFetch(sb.route);
  return recorded;
}

function post(detail: unknown, options: { key?: string; env?: Env } = {}) {
  return amazonEmailWebhookRoute.request("/", {
    method: "POST",
    headers: { "content-type": "application/json", "x-loonext-events-key": options.key ?? KEY },
    body: JSON.stringify({ time: "2026-12-27T10:00:00Z", source: "aws.ses", detail }),
  }, options.env ?? env);
}

const mail = {
  messageId: "amazon-1",
  destination: ["dana@example.com"],
  commonHeaders: { subject: "New text from Sam" },
};

beforeEach(resetCaptures);
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("who may call it", () => {
  it("refuses a wrong password", async () => {
    const recorded = world();
    const response = await post({ eventType: "Complaint", mail, complaint: {} }, { key: "wrong" });
    expect(response.status).toBe(401);
    expect(recorded).toEqual([]);
  });

  it("refuses everybody until a password is set", async () => {
    const recorded = world();
    const response = await post({ eventType: "Complaint", mail, complaint: {} }, { env: completeEnv() });
    expect(response.status).toBe(503);
    expect(recorded).toEqual([]);
  });

  it("answers 400 to something that isn't an email event", async () => {
    world();
    expect((await post({ hello: "world" })).status).toBe(400);
  });
});

describe("what it writes down", () => {
  it.each(["Permanent", "Transient", "Undetermined"])("a bounce with Amazon's verdict: %s", async (bounceType) => {
    const recorded = world();
    const response = await post({ eventType: "Bounce", mail, bounce: { bounceType } });
    expect(response.status).toBe(200);
    expect(recorded).toEqual([{
      p_email: "dana@example.com",
      p_event: "bounced",
      p_occurred_at: "2026-12-27T10:00:00Z",
      p_bounce_type: bounceType,
      p_resend_id: "amazon-1",
      p_subject: "New text from Sam",
    }]);
    expect(eventsCaptured("email_bounced")).toMatchObject([{ properties: { kind: "bounce" } }]);
  });

  it("a complaint", async () => {
    const recorded = world();
    await post({ eventType: "Complaint", mail, complaint: { complaintFeedbackType: "abuse" } });
    expect(recorded).toMatchObject([{ p_event: "complained", p_bounce_type: null }]);
    expect(eventsCaptured("email_bounced")).toMatchObject([{ properties: { kind: "complaint" } }]);
  });

  it("a delivery, which counts against nobody", async () => {
    const recorded = world();
    await post({ eventType: "Delivery", mail });
    expect(recorded).toMatchObject([{ p_event: "delivered" }]);
    expect(eventsCaptured("email_bounced")).toEqual([]);
  });

  it.each([
    ["taken out of the spam folder", { eventType: "Complaint", mail, complaint: { complaintFeedbackType: "not-spam" } }],
    ["another kind of event", { eventType: "Open", mail }],
    ["several people, so nobody knows whose it is", {
      eventType: "Bounce",
      mail: { ...mail, destination: ["dana@example.com", "sam@example.com"] },
      bounce: { bounceType: "Permanent" },
    }],
  ])("nothing for one that is %s", async (_name, detail) => {
    const recorded = world();
    expect((await post(detail)).status).toBe(200);
    expect(recorded).toEqual([]);
  });

  it("answers with an error when it can't be saved, so that Amazon sends it again", async () => {
    const sb = supabaseStub(env);
    sb.on("POST", "/rest/v1/rpc/record_email_event", () => Response.json({ message: "down" }, { status: 500 }));
    stubFetch(sb.route);
    expect((await post({ eventType: "Bounce", mail, bounce: { bounceType: "Permanent" } })).status).toBe(500);
  });
});
