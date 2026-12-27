import { describe, expect, it } from "vitest";

import { robotTag } from "../src/vendors/email";
import { harness, lease, liveMailbox, ready, ROBOT_MAILBOX, ruleOf } from './support';
import type { Harness } from './support';

const PATH = "/email/v2/email/outbound-emails";
const AMAZON = "https://email.us-east-2.amazonaws.com/v2/email/outbound-emails";

/** An address Amazon's simulator takes, whose email goes nowhere. */
const TEST = "success@simulator.amazonses.com";

function mail(to: unknown, extra: Record<string, unknown> = {}) {
  return {
    FromEmailAddress: "Loonext <noreply@loonext.com>",
    Destination: { ToAddresses: to },
    ReplyToAddresses: ["support@loonext.com"],
    ConfigurationSetName: "loonext",
    Content: { Simple: { Subject: { Data: "Invite" }, Body: { Html: { Data: "<p>hi</p>" } } } },
    ...extra,
  };
}

function send(h: Harness, to: unknown, extra: Record<string, unknown> = {}) {
  return h.call(PATH, { body: mail(to, extra) });
}

const sentTo = (h: Harness) => h.outbound.filter((item) => item.url === AMAZON);

describe("email", () => {
  it("answers for Amazon, and sends nothing to a test address", async () => {
    const h = harness({ env: { SES_ACCESS_KEY_ID: "", SES_SECRET_ACCESS_KEY: "" } });
    const response = await send(h, [TEST, "Bounce <Bounce+s34@simulator.amazonses.com>"]);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ MessageId: expect.stringMatching(/^rig-[0-9a-f-]{36}$/) });
    expect(h.outbound).toEqual([]);
  });

  it("refuses any sender but ours", async () => {
    const h = harness();
    for (const FromEmailAddress of ["support@loonext.com", "Loonext <noreply@example.com>", "a@b.co, noreply@loonext.com", undefined]) {
      await expect(ruleOf(await send(h, [TEST], { FromEmailAddress }))).resolves.toBe("email.sender_refused");
    }
  });

  it("refuses a recipient string that could be read as more than one address", async () => {
    const h = harness();
    for (const to of [
      `customer@example.com, Test <${TEST}>`,
      `customer@example.com <${TEST}>`,
      `customer@example.com; ${TEST}`,
      `<customer@example.com> <${TEST}>`,
      `${TEST} <customer@example.com>`,
      `Test <${TEST}> trailing`,
      // One address, but a separator that a mail server could split on.
      `Doe, Jane <${TEST}>`,
      `${TEST},`,
    ]) {
      await expect(ruleOf(await send(h, [to]))).resolves.toBe("email.recipient_refused");
    }
    expect(h.outbound).toEqual([]);
  });

  it("refuses any other recipient, and any other way to name one", async () => {
    const h = harness();
    for (const to of [
      ["someone@example.com"],
      [TEST, "customer@example.com"],
      ["success@simulator.amazonses.com.example.com"],
      ["x@simulator.amazonses.com@example.com"],
      ["rig-robot+bad tag@loonext.com"],
      [],
      [42],
      TEST,
      undefined,
    ]) {
      await expect(ruleOf(await send(h, to))).resolves.toBe("email.recipient_refused");
    }
    for (const Destination of [
      { ToAddresses: [TEST], CcAddresses: ["customer@example.com"] },
      { ToAddresses: [TEST], BccAddresses: ["customer@example.com"] },
      null,
    ]) {
      await expect(ruleOf(await send(h, [TEST], { Destination }))).resolves.toBe("email.recipient_refused");
    }
    expect(h.outbound).toEqual([]);
  });

  it("refuses a field it doesn't know, and a message written whole by the caller", async () => {
    const h = harness();
    for (const extra of [
      { FeedbackForwardingEmailAddress: "customer@example.com" },
      { ListManagementOptions: { ContactListName: "x" } },
      { Content: { Raw: { Data: "" } } },
      { Content: { Template: { TemplateName: "x" } } },
      { Content: null },
    ]) {
      await expect(ruleOf(await send(h, [TEST], extra))).resolves.toBe("email.field_refused");
    }
    await expect(ruleOf(await h.call(PATH, { body: [mail([TEST])] }))).resolves.toBe("request.body_invalid");
    expect(h.outbound).toEqual([]);
  });

  it("sends to the robot mailbox only under the S34 lease, while the edge reports it alive", async () => {
    const h = await ready();
    const robot = ["rig-robot+invite@loonext.com"];
    await expect(ruleOf(await send(h, robot))).resolves.toBe("email.robot_needs_lease");
    await lease(h, "S34", "rig-api");
    // The edge unreachable reads as a dead mailbox.
    await expect(ruleOf(await send(h, robot))).resolves.toBe("email.mail_heartbeat_stale");
    liveMailbox(h);
    h.advance(21 * 60 * 1000);
    await lease(h, "S34", "rig-api");
    await expect(ruleOf(await send(h, robot))).resolves.toBe("email.mail_heartbeat_stale");
    liveMailbox(h);
    const response = await send(h, [...robot, TEST]);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ MessageId: "email-1" });
    const [sent] = sentTo(h);
    expect(sent.headers.get("authorization")).toMatch(
      /^AWS4-HMAC-SHA256 Credential=test-ses-id\/\d{8}\/us-east-2\/ses\/aws4_request, /,
    );
    // Only the robot's address, and without the set that reports to production.
    const { ConfigurationSetName: _, ...rest } = mail(robot);
    expect(JSON.parse(sent.body)).toEqual(rest);
  });

  it("still sends to a healthy mailbox after a late delivery", async () => {
    const h = await ready();
    await lease(h, "S34", "rig-api");
    liveMailbox(h);
    expect((await send(h, ["rig-robot+a@loonext.com"])).status).toBe(200);
    h.advance(11 * 60 * 1000);
    liveMailbox(h);
    expect((await send(h, ["rig-robot+b@loonext.com"])).status).toBe(200);
  });

  it("fails closed without its whole key, and on any path but the one that sends", async () => {
    for (const name of ["SES_ACCESS_KEY_ID", "SES_SECRET_ACCESS_KEY", "SES_REGION"]) {
      const h = await ready({ env: { [name]: "" } });
      await lease(h, "S34", "rig-api");
      liveMailbox(h);
      await expect(ruleOf(await send(h, ["rig-robot@loonext.com"])), name).resolves.toBe("email.key_missing");
    }
    const keyed = harness();
    for (const path of ["/email/v2/email/identities", "/email/v2/email/outbound-bulk-emails", `${PATH}/`]) {
      await expect(ruleOf(await keyed.call(path, { body: mail([TEST]) })), path).resolves.toBe("email.path_refused");
    }
    await expect(ruleOf(await keyed.call(PATH))).resolves.toBe("email.path_refused");
  });

  it("reads the robot address's tag, and only the robot's", () => {
    expect(robotTag("rig-robot@loonext.com", ROBOT_MAILBOX)).toBeNull();
    expect(robotTag("rig-robot+s34-invite@loonext.com", ROBOT_MAILBOX)).toBe("s34-invite");
    expect(robotTag("rig-robotx@loonext.com", ROBOT_MAILBOX)).toBeUndefined();
    expect(robotTag("rig-robot@loonext.com.example", ROBOT_MAILBOX)).toBeUndefined();
    expect(robotTag("support@loonext.com", ROBOT_MAILBOX)).toBeUndefined();
    expect(robotTag("rig-robot+@loonext.com", ROBOT_MAILBOX)).toBeUndefined();
    expect(robotTag("rig-robot@loonext.com", null)).toBeUndefined();
  });
});
