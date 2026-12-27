import { Hono } from "hono";
import { z } from "zod";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { captureEvent, SYSTEM_DISTINCT_ID } from "../observability/capture";
import { timingSafeEqual } from "./timing-safe-equal";

/**
 * D266: what became of an email Amazon sent, the same three answers the Resend
 * webhook takes. Amazon EventBridge calls it with the password in a header, set
 * up by docs/deploy/amazon-email.yaml.
 *
 * There is no ledger. EventBridge repeats an event for a day until we answer
 * with success, so a failed write answers 500 and comes back.
 */
export const amazonEmailWebhookRoute = new Hono<AppEnv>();

const KEY_HEADER = "x-loonext-events-key";

const eventSchema = z.object({
  time: z.string(),
  detail: z.object({
    eventType: z.string(),
    mail: z.object({
      messageId: z.string(),
      destination: z.array(z.string()).default([]),
      commonHeaders: z.object({ subject: z.string().optional() }).optional(),
    }),
    bounce: z.object({
      bounceType: z.string(),
    }).optional(),
    complaint: z.object({ complaintFeedbackType: z.string().nullish() }).optional(),
  }),
});

type AmazonEmailEvent = z.infer<typeof eventSchema>["detail"];

/** Null for an event that changes nothing here. */
function outcomeOf(event: AmazonEmailEvent): { kind: "delivered" | "bounced" | "complained"; bounceType?: string } | null {
  if (event.eventType === "Delivery") return { kind: "delivered" };
  if (event.eventType === "Bounce" && event.bounce) return { kind: "bounced", bounceType: event.bounce.bounceType };
  // "not-spam" is somebody taking a message out of their spam folder.
  if (event.eventType === "Complaint" && event.complaint?.complaintFeedbackType !== "not-spam") return { kind: "complained" };
  return null;
}

amazonEmailWebhookRoute.post("/", async (c) => {
  const env = getEnv(c.env);
  // Without a password anybody could stop our email to any address.
  if (!env.SES_EVENTS_KEY) return c.json({ error: "amazon email events are not configured" }, 503);
  if (!timingSafeEqual(c.req.header(KEY_HEADER) ?? "", env.SES_EVENTS_KEY)) {
    return c.json({ error: "wrong key" }, 401);
  }

  const parsed = eventSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "malformed payload" }, 400);
  const { time, detail } = parsed.data;
  const outcome = outcomeOf(detail);
  if (!outcome) return c.json({ received: true });

  // Every message we send has one recipient, and it is the address we know. The
  // one in the bounce can be where that mailbox forwards to.
  const [address] = detail.mail.destination;
  if (address === undefined || detail.mail.destination.length > 1) return c.json({ received: true });

  const { error } = await getDb(env).rpc("record_email_event", {
    p_email: address,
    p_event: outcome.kind,
    p_occurred_at: time,
    // 'Permanent', 'Transient' or 'Undetermined'. Only the first one stops our email.
    p_bounce_type: outcome.bounceType ?? null,
    p_resend_id: detail.mail.messageId,
    p_subject: detail.mail.commonHeaders?.subject ?? null,
  });
  if (error) throw new Error(`record_email_event failed: ${error.message}`);

  if (outcome.kind !== "delivered") {
    void captureEvent(env, "email_bounced", SYSTEM_DISTINCT_ID, {
      kind: outcome.kind === "bounced" ? "bounce" : "complaint",
    });
  }
  return c.json({ received: true });
});
