import { AwsClient } from "aws4fetch";

import { MAILBOX_SCENARIO } from "../limits";
import type { Ctx } from "../context";
import { Refusal } from "../refusal";
import { liveLease } from "../state/lease";
import { heartbeatFresh, readMailStatus } from "../state/mail";

/**
 * Email through Amazon SES (docs/RIG.md). Recipients are the addresses of
 * Amazon's mailbox simulator, which never touch loonext.com's reputation, or
 * the robot's own mailbox during S34 while the edge's mail handler is provably
 * alive. Nothing else: a bounce or complaint can pause sending for the whole
 * account, and production's sign-in codes go out through the same one.
 */
const SEND_PATH = "/v2/email/outbound-emails";

const TEST_DOMAIN = "@simulator.amazonses.com";

/** The parts of a request that go on to Amazon. Anything else is refused by name. */
const FIELDS: ReadonlySet<string> = new Set([
  "FromEmailAddress",
  "Destination",
  "ReplyToAddresses",
  "ConfigurationSetName",
  "Content",
]);

/** The only field of `Destination`, so a copy can't leave unchecked. */
const RECIPIENTS = "ToAddresses";

/**
 * One bare address from `addr` or `Name <addr>`, or null for anything that
 * could be read as more than one: a comma or semicolon list, a second `@`, or
 * an address outside the brackets. Only what this returns is sent.
 */
export function addressOf(item: string): string | null {
  const text = item.trim();
  if (/[,;]/.test(text) || (text.match(/@/g) ?? []).length !== 1) return null;
  const angle = /^[^<>@]*<([^<>]+)>$/.exec(text);
  if (!angle && /[<>]/.test(text)) return null;
  const address = (angle ? angle[1] : text).trim().toLowerCase();
  return /^[^\s@<>"()]+@[^\s@<>"()]+$/.test(address) ? address : null;
}

function isTestAddress(address: string): boolean {
  const at = address.lastIndexOf("@");
  return at > 0 && address.slice(at) === TEST_DOMAIN && !address.slice(0, at).includes("@");
}

/**
 * The `+tag` of an address at the robot mailbox (null for the bare address),
 * or undefined when the address is not the robot's. The edge reports arrivals
 * by tag, so the tag is what a send is confirmed by.
 */
export function robotTag(address: string, mailbox: string | null): string | null | undefined {
  if (!mailbox) return undefined;
  const [local, domain] = mailbox.split("@");
  const at = address.lastIndexOf("@");
  if (!local || !domain || at <= 0 || address.slice(at + 1) !== domain) return undefined;
  const box = address.slice(0, at);
  if (box === local) return null;
  const tag = box.startsWith(`${local}+`) ? box.slice(local.length + 1) : "";
  return /^[a-z0-9._-]+$/.test(tag) ? tag : undefined;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** The bare addresses a request writes to. Throws when it asks for anything more than that. */
function recipientsOf(message: Record<string, unknown>): string[] {
  const destination = record(message.Destination);
  const content = record(message.Content);
  if (Object.keys(message).some((field) => !FIELDS.has(field))) throw new Refusal("email.field_refused");
  if (!content || Object.keys(content).some((field) => field !== "Simple")) throw new Refusal("email.field_refused");
  const list = destination?.[RECIPIENTS];
  if (!destination || Object.keys(destination).length !== 1 || !Array.isArray(list) || list.length === 0) {
    throw new Refusal("email.recipient_refused");
  }
  return list.map((item) => {
    const address = typeof item === "string" ? addressOf(item) : null;
    if (address === null) throw new Refusal("email.recipient_refused");
    return address;
  });
}

export async function handleEmail(ctx: Ctx, request: Request, path: string): Promise<Response> {
  if (request.method !== "POST" || path !== SEND_PATH) throw new Refusal("email.path_refused");
  const { sesKey } = ctx.config;
  if (!sesKey) throw new Refusal("email.key_missing");

  const message = record(await request.json().catch(() => null));
  if (!message) throw new Refusal("request.body_invalid");
  const recipients = recipientsOf(message);

  let robotRecipient = false;
  for (const address of recipients) {
    const tag = robotTag(address, ctx.config.robotMailbox);
    if (tag !== undefined) robotRecipient = true;
    else if (!isTestAddress(address)) throw new Refusal("email.recipient_refused");
  }
  if (robotRecipient) {
    const lease = await liveLease(ctx);
    if (!lease || lease.scenario !== MAILBOX_SCENARIO) throw new Refusal("email.robot_needs_lease");
    const status = await readMailStatus(ctx);
    if (!heartbeatFresh(status, ctx.now())) throw new Refusal("email.mail_heartbeat_stale");
  }

  const amazon = new AwsClient({ ...sesKey, service: "ses" });
  const response = await ctx.fetch(await amazon.sign(`https://email.${sesKey.region}.amazonaws.com${SEND_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...message, Destination: { [RECIPIENTS]: recipients } }),
  }));
  const text = await response.text();
  return new Response(text || null, {
    status: response.status,
    headers: { "content-type": response.headers.get("content-type") ?? "application/json" },
  });
}
