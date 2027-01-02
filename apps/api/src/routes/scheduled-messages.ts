/**
 * #233 — scheduling a text, changing your mind, and seeing what is queued.
 *
 * ---------------------------------------------------------------------------
 * QUIET HOURS ARE CHECKED AGAINST THE FIRE INSTANT, HERE
 *
 * #233 asks that scheduled sends "respect quiet hours (#225) rather than
 * bypassing them", and the interesting question is WHEN to ask. Not at fire
 * time: at 8am on Monday there is nobody to answer a confirmation prompt, and a
 * send that silently holds because of a window the sender already thought about
 * is the silent disappearance docs/DECISIONS.md rules out.
 *
 * So the gate runs at SCHEDULE time, evaluated against `send_at` rather than
 * now — `resolveDestinationClock` takes the instant for exactly this reason
 * ("callers pass the FIRE instant, never the queue one"). The person choosing
 * 11pm is warned and may confirm, which is #225 ask 2: warned, never blocked.
 * The person choosing 8am is not asked anything, because there is nothing to
 * warn about.
 *
 * That is also what makes this feature the escape hatch #233 describes rather
 * than a way around the rule. A tech blocked at 9:40pm schedules for 8am and
 * meets no gate at all, because 8am is not a quiet hour.
 *
 * ---------------------------------------------------------------------------
 * THE CLOCK IS RESOLVED ONCE, HERE, AND STORED
 *
 * The rung that answered ('contact', 'area_code' or 'company') is written onto
 * the row so the clients can say whose 8am this is. Deliberately not
 * re-resolved at fire time: a contact edited in between must not silently move
 * a send somebody already scheduled, and a UI that showed one clock at
 * scheduling and another afterwards would be lying about one of them.
 */
import {
  SCHEDULED_BODY_MAX,
  SCHEDULED_HOLD_REASON_KEYS,
  SCHEDULED_HOLD_REASONS,
  SCHEDULED_HORIZON_DAYS,
  stateMachines,
} from "@loonext/shared";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { requireCapability } from "../auth/company";
import {
  assertNumberLevel,
  requireConversationAccess,
  resolveNumberAccess,
} from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { ApiError } from "../http/errors";
import { loadAutomaticTextSettings } from "../messaging/automatic-text-settings";
import { resolveDestinationClock } from "../messaging/destination-clock";
import {
  decodeOutboundMedia,
  MAX_OUTBOUND_MEDIA_BODY_BYTES,
  MAX_OUTBOUND_MEDIA_ITEMS,
} from "../messaging/media";
import { sendOffers } from "../messaging/offers";
import {
  scheduledHorizonError,
  scheduledMediaSummary,
  scheduledQuietHoursError,
  scheduleText,
} from "../messaging/schedule-text";
import {
  assertBodyWithinLimit,
  expectOk,
  optionalIdempotencyKey,
  parseJsonBody,
  pathUuid,
  unwrap,
  unwrapOptional,
} from "./core/http";
import { optedOutPhones } from "./core/opt-outs";
import { mediaItemSchema } from "./messages";

export const scheduledMessageRoutes = new Hono<AppEnv>();

export const scheduleSchema = z.object({
  conversation_id: z.uuid(),
  body: z.string().trim().max(SCHEDULED_BODY_MAX).default(""),
  send_at: z.iso.datetime(),
  /**
   * Mirrors compose's flag. A caller that has shown the person the quiet-hours
   * warning sends this back; one that has not gets the 409.
   */
  quiet_hours_confirmed: z.boolean().optional(),
  /** The same files a text sent now can carry. */
  media: z.array(mediaItemSchema).min(1).max(MAX_OUTBOUND_MEDIA_ITEMS).optional(),
}).refine((value) => value.body !== "" || value.media !== undefined, {
  error: "Provide a body, media, or both.",
});

/**
 * How long after `send_at` a message stays worth sending. The workspace sets the
 * number (scheduled_text_expiry_hours); 24 is the default.
 *
 * Rule 3 (docs/DECISIONS.md) says time-sensitive work expires rather than
 * arriving late, and this is where "late" gets a number. A day: a follow-up
 * that goes out the morning after it was meant to is still recognisably the
 * message somebody wrote, and one that goes out three days later is a business
 * that looks like it forgot. Long enough to ride out an outage, short enough
 * that it cannot arrive in a different week.
 */

scheduledMessageRoutes.post(
  "/scheduled-messages",
  requireCapability("conversations.send"),
  async (c) => {
    const companyId = c.get("companyId");
    const userId = c.get("userId");
    const db = getDb(getEnv(c.env));
    const idempotencyKey = optionalIdempotencyKey(c);
    assertBodyWithinLimit(c, MAX_OUTBOUND_MEDIA_BODY_BYTES);

    // The shared parser, so a malformed body fails with the same envelope and
    // the same field-level summary as every other route rather than a sentence
    // written here.
    const { conversation_id, body, send_at, quiet_hours_confirmed, media } =
      await parseJsonBody(c, scheduleSchema);
    const sendAt = new Date(send_at);

    if (Number.isNaN(sendAt.getTime())) {
      throw new ApiError("validation_failed", "That is not a time we understand.");
    }

    // The destination, and the conversation's own scope. Read before anything
    // else so a thread in another workspace is a 404 rather than a validation
    // message that confirms it exists.
    const conversation = unwrapOptional<{
      // #291: the number this THREAD is with — where the text will actually
      // go when it fires. The contact's timezone still comes from the contact:
      // a second number does not put somebody in a second country.
      contact_phone_e164: string | null;
      phone_number_id: string | null;
      contacts: { timezone: string | null } | null;
    }>(
      await db
        .from("conversations")
        .select("contact_phone_e164,phone_number_id,contacts(timezone)")
        .eq("id", conversation_id)
        .eq("company_id", companyId)
        .maybeSingle(),
      "conversation lookup",
    );
    const destination = conversation?.contact_phone_e164;
    if (!destination) {
      throw new ApiError("not_found", "That conversation is not here.");
    }
    await assertNumberLevel(db, {
      companyId,
      userId,
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id,
      need: "text",
    });

    // Asked about the FIRE instant, not now. See the header.
    const clock = await resolveDestinationClock(db, {
      companyId,
      phoneE164: destination,
      atUtc: sendAt,
      contactTimezone: conversation?.contacts?.timezone ?? null,
    });

    const needsQuietConfirmation = clock.quiet && !quiet_hours_confirmed;
    if (needsQuietConfirmation && idempotencyKey === null) {
      throw scheduledQuietHoursError(clock.localHour);
    }

    const { scheduledMessage, replayed } = await scheduleText(db, {
      companyId,
      conversationId: conversation_id,
      userId,
      body,
      sendAt,
      clock,
      needsQuietConfirmation,
      idempotencyKey,
      media: media ? decodeOutboundMedia(media) : [],
    });
    return c.json({ scheduled_message: scheduledMessage }, replayed ? 200 : 201);
  },
);

/**
 * What is queued.
 *
 * Two reads in one route: a thread's, and the whole workspace's. #233 asks for
 * "a workspace-level view of everything scheduled, so nobody is surprised",
 * and the same shape answers the thread bubble.
 *
 * Live rows by default. The finished ones are history and a list that grows
 * forever is a list nobody opens — but `?status=all` is there, because
 * "why did that never send" is a question somebody will have.
 */
const listSchema = z.object({
  conversation_id: z.uuid().optional(),
  phone_number_id: z.uuid().optional(),
  status: z.enum(["live", "all"]).optional(),
});

scheduledMessageRoutes.get(
  "/scheduled-messages",
  requireCapability("conversations.read"),
  async (c) => {
    const companyId = c.get("companyId");
    const userId = c.get("userId");
    const role = c.get("role");
    const db = getDb(getEnv(c.env));

    const parsed = listSchema.safeParse(c.req.query());
    if (!parsed.success) {
      throw new ApiError("validation_failed", "Check the filters.");
    }
    if (parsed.data.conversation_id) {
      await requireConversationAccess(db, {
        companyId,
        userId,
        role,
        conversationId: parsed.data.conversation_id,
        need: "read",
      });
    }
    const access = await resolveNumberAccess(db, { companyId, userId, role });

    let query = db
      .from("scheduled_messages")
      .select(
        "id,conversation_id,body,send_at,clock_timezone,clock_source,status," +
          "held_reason,held_reason_key,held_at,expires_at,sent_message_id,created_by,created_at,media,needs_yes,task_id," +
          // WHO this is going to. The thread strip does not need it — the
          // customer's name is already in the header above it — but the
          // workspace view is a list of texts to DIFFERENT people, and a list
          // of bodies with no names is the surprise #233 asks us to prevent
          // rather than the answer to it. Embedded rather than fetched per row
          // by each client: three clients each doing an N+1 over conversations
          // is the same query written three times, badly.
          "conversations!inner(phone_number_id,contact_phone_e164,contacts(name,phone_e164))",
      )
      .eq("company_id", companyId)
      .is("conversations.deleted_at", null)
      .is("conversations.purged_at", null)
      .order("send_at", { ascending: true })
      .limit(200);

    if (parsed.data.conversation_id) {
      query = query.eq("conversation_id", parsed.data.conversation_id);
    }
    if (parsed.data.phone_number_id) {
      query = query.eq("conversations.phone_number_id", parsed.data.phone_number_id);
    }
    if (access.hiddenNumberIds?.length) {
      query = query.or(
        `phone_number_id.is.null,phone_number_id.not.in.(${access.hiddenNumberIds.join(",")})`,
        { referencedTable: "conversations" },
      );
    }
    if (parsed.data.status !== "all") {
      query = query.in("status", ["pending", "held"]);
    }

    const rows = unwrap<unknown>(
      await query,
      "scheduled message list",
    ) as Record<string, unknown>[];
    type Conversation = { phone_number_id?: string | null; contact_phone_e164?: string | null } | null;
    // D317: a text nobody has said yes to can't be sent to somebody who replied STOP.
    const optedOut = await optedOutPhones(db, companyId, rows.flatMap((row) =>
      row.needs_yes === true ? [(row.conversations as Conversation)?.contact_phone_e164 ?? ""] : []));
    // #722: what this member may do to each text in its state, from the shared
    // machine, so every client shows Edit and Cancel exactly when they work.
    return c.json({
      scheduled_messages: rows.map((row) => {
        const conversation = row.conversations as Conversation;
        const canText =
          access.levelFor(conversation?.phone_number_id ?? null) === "text";
        const allowed = stateMachines.allowedActions(
          stateMachines.scheduledMessageMachine,
          row.status as stateMachines.ScheduledMessageState,
          role,
        );
        const unreachable = row.needs_yes === true && optedOut.has(conversation?.contact_phone_e164 ?? "");
        return {
          ...row,
          media: scheduledMediaSummary(row.media),
          ...(unreachable && {
            held_reason: SCHEDULED_HOLD_REASONS.needs_yes_opted_out,
            held_reason_key: SCHEDULED_HOLD_REASON_KEYS.needs_yes_opted_out,
          }),
          allowed_actions: allowed.filter((action) =>
            action === "edit" ? canText && !unreachable : (action !== "cancel" || canText)),
        };
      }),
    });
  },
);

/**
 * Change your mind about the time or the words.
 *
 * Only while it is still live — editing a sent message is not an edit, it is a
 * second message, and letting the call succeed would tell somebody they had
 * changed something they had not.
 */
export const updateSchema = z.object({
  /** Empty only when its files say it all. */
  body: z.string().trim().max(SCHEDULED_BODY_MAX).optional(),
  send_at: z.iso.datetime().optional(),
  /** Goes out with the next run, within a minute. Read by our clock, not theirs. */
  send_now: z.literal(true).optional(),
  quiet_hours_confirmed: z.boolean().optional(),
});

scheduledMessageRoutes.patch(
  "/scheduled-messages/:id",
  requireCapability("conversations.send"),
  async (c) => {
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));
    const id = pathUuid(c, "id");

    const patchBody = await parseJsonBody(c, updateSchema);

    const existing = unwrapOptional<{
      status: string;
      body: string;
      send_at: string;
      media: unknown[];
      conversation_id: string;
      created_by: string;
      needs_yes: boolean;
      expires_at: string;
      conversations: {
        phone_number_id: string | null;
        contact_phone_e164: string | null;
        contacts: { timezone: string | null } | null;
      } | null;
    }>(
      await db
        .from("scheduled_messages")
        .select(
          "status,body,send_at,media,conversation_id,created_by,needs_yes,expires_at," +
            "conversations(phone_number_id,contact_phone_e164,contacts(timezone))",
        )
        .eq("id", id)
        .eq("company_id", companyId)
        .maybeSingle(),
      "scheduled message lookup",
    );
    if (!existing) throw new ApiError("not_found", "That message is not here.");
    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: existing.conversations?.phone_number_id ?? null,
      need: "text",
    });
    // #722: the shared machine decides whether this text may still be edited.
    if (
      !stateMachines
        .allowedActions(
          stateMachines.scheduledMessageMachine,
          existing.status as stateMachines.ScheduledMessageState,
          c.get("role"),
        )
        .includes("edit")
    ) {
      throw new ApiError(
        "validation_failed",
        "That message is no longer waiting to send.",
        { key: "apiRefusals.messageNotWaiting" },
      );
    }

    const userId = c.get("userId");
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patchBody.body === "" && existing.media.length === 0) {
      throw new ApiError("validation_failed", "Provide a body, media, or both.");
    }
    if (patchBody.body !== undefined) patch.body = patchBody.body;

    if (patchBody.send_now || patchBody.send_at !== undefined) {
      const now = Date.now();
      const sendAt = new Date(patchBody.send_now ? now : patchBody.send_at ?? "");
      if (!patchBody.send_now && (Number.isNaN(sendAt.getTime()) || sendAt.getTime() <= now)) {
        throw new ApiError(
          "validation_failed",
          "That time has already passed. Pick one in the future.",
          { key: "apiRefusals.timeAlreadyPassed" },
        );
      }
      if (sendAt.getTime() > now + SCHEDULED_HORIZON_DAYS * 86_400_000) {
        throw scheduledHorizonError(SCHEDULED_HORIZON_DAYS);
      }
      const destination = existing.conversations?.contact_phone_e164;
      if (destination) {
        // Re-asked against the NEW instant: moving a send from 8am to 11pm has
        // to meet the same gate the original choice did, or the edit is the
        // way around it.
        const clock = await resolveDestinationClock(db, {
          companyId,
          phoneE164: destination,
          atUtc: sendAt,
          contactTimezone: existing.conversations?.contacts?.timezone ?? null,
        });
        if (clock.quiet && !patchBody.quiet_hours_confirmed) {
          throw scheduledQuietHoursError(clock.localHour);
        }
        patch.clock_timezone = clock.timezone;
        patch.clock_source = clock.source;
      }
      patch.send_at = sendAt.toISOString();
      const settings = await loadAutomaticTextSettings(db, companyId);
      const lastInbound = unwrapOptional<{ created_at: string }>(
        await db.from("messages")
          .select("created_at")
          .eq("company_id", companyId)
          .eq("conversation_id", existing.conversation_id)
          .eq("direction", "inbound")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        "scheduled text's newest customer reply",
      );
      patch.inbound_watermark = lastInbound?.created_at ?? null;
      patch.expires_at = new Date(
        sendAt.getTime() + settings.scheduled_text_expiry_hours * 3_600_000,
      ).toISOString();
      if (existing.needs_yes) {
        // Choosing when it goes is the yes it waited for. It keeps the time after which it says nothing.
        patch.approved_at = new Date(now).toISOString();
        patch.approved_by = userId;
        patch.created_by = userId;
        if (Date.parse(existing.expires_at) > sendAt.getTime()) patch.expires_at = existing.expires_at;
      }
      // Rescheduling a held message puts it back in the queue: the person has
      // looked at it and decided it should still go.
      patch.status = "pending";
      patch.held_reason = null;
      // #722: the key is what clients translate; left set, a rescheduled text
      // still read as held for its old reason.
      patch.held_reason_key = null;
      patch.held_at = null;
      patch.next_attempt_at = null;
      // A text needs an author who may text from this line. When the first one can
      // no longer do that, the person who picks the new time takes it over.
      if (!existing.needs_yes && existing.created_by !== userId) {
        const authorMayText = unwrap<boolean>(
          await db.rpc("member_may_text_from", {
            p_company_id: companyId,
            p_user_id: existing.created_by,
            p_phone_number_id: existing.conversations?.phone_number_id ?? null,
          }),
          "scheduled text author lookup",
        );
        if (!authorMayText) patch.created_by = userId;
      }
    }

    // Words or a time somebody changed are theirs. A task's reminders are planned again after
    // every change to the task, and that leaves one of them that says who changed it.
    const reworded = patchBody.body !== undefined && patchBody.body !== existing.body;
    const moved = typeof patch.send_at === "string" && Date.parse(patch.send_at) !== Date.parse(existing.send_at);
    if (reworded || moved) patch.edited_by = userId;

    const updated = unwrap<Record<string, unknown>[]>(
      await db
        .from("scheduled_messages")
        .update({ ...patch, claimed_at: null })
        .eq("id", id)
        .eq("company_id", companyId)
        .in("status", ["pending", "held"])
        .select(),
      "scheduled message update",
    );
    if (updated.length === 0) {
      // It fired or was cancelled between the read and the write.
      throw new ApiError(
        "validation_failed",
        "That message is no longer waiting to send.",
        { key: "apiRefusals.messageNotWaiting" },
      );
    }
    const [row] = updated;
    return c.json({ scheduled_message: { ...row, media: scheduledMediaSummary(row.media) } });
  },
);

export const sendOffersSchema = z.object({
  /** With `body` when somebody changed the words first. */
  texts: z.array(z.object({
    id: z.uuid(), body: z.string().trim().min(1).max(SCHEDULED_BODY_MAX).optional(),
  })).min(1).max(500),
});
export const dropOffersSchema = z.object({ ids: z.array(z.uuid()).min(1).max(500) });

/** Send: the yes that a text which follows from something else waits for (D317). */
scheduledMessageRoutes.post(
  "/scheduled-messages/send",
  requireCapability("conversations.send"),
  async (c) => {
    const { texts } = await parseJsonBody(c, sendOffersSchema);
    return c.json(await sendOffers(getDb(getEnv(c.env)), {
      companyId: c.get("companyId"), userId: c.get("userId"), texts,
    }));
  },
);

/** Don't send. */
scheduledMessageRoutes.post(
  "/scheduled-messages/drop",
  requireCapability("conversations.send"),
  async (c) => {
    const { ids } = await parseJsonBody(c, dropOffersSchema);
    expectOk(await getDb(getEnv(c.env)).rpc("api_drop_offered_texts", {
      p_company_id: c.get("companyId"), p_user_id: c.get("userId"), p_ids: ids,
    }), "drop offered texts");
    return c.body(null, 204);
  },
);

async function requireScheduledTextAccess(c: Context<AppEnv>) {
  const companyId = c.get("companyId");
  const userId = c.get("userId");
  const db = getDb(getEnv(c.env));
  const id = pathUuid(c, "id");

  const existing = unwrapOptional<{
    conversations: { phone_number_id: string | null } | null;
  }>(
    await db
      .from("scheduled_messages")
      .select("conversations(phone_number_id)")
      .eq("id", id)
      .eq("company_id", companyId)
      .maybeSingle(),
    "scheduled message lookup",
  );
  if (!existing) throw new ApiError("not_found", "That message is not here.");
  await assertNumberLevel(db, {
    companyId,
    userId,
    role: c.get("role"),
    phoneNumberId: existing.conversations?.phone_number_id ?? null,
    need: "text",
  });
  return { companyId, userId, db, id };
}

scheduledMessageRoutes.delete(
  "/scheduled-messages/:id",
  requireCapability("conversations.send"),
  async (c) => {
    const { companyId, userId, db, id } = await requireScheduledTextAccess(c);
    const result = unwrap<{ outcome: string; scheduled_message?: { canceled_at: string } }>(
      await db.rpc("api_cancel_scheduled_message", {
        p_id: id,
        p_company_id: companyId,
        p_user_id: userId,
      }),
      "cancel scheduled message",
    );
    if (result.outcome !== "canceled") {
      throw new ApiError("not_found", "That message is not waiting to send.", { key: "apiRefusals.messageNotWaiting" });
    }
    if (c.req.query("undo_receipt") === "1" && result.scheduled_message) {
      return c.json({ canceled_at: result.scheduled_message.canceled_at });
    }
    return c.body(null, 204);
  },
);

export const restoreSchema = z.object({ canceled_at: z.iso.datetime({ offset: true }) });

scheduledMessageRoutes.post(
  "/scheduled-messages/:id/restore",
  requireCapability("conversations.send"),
  async (c) => {
    const { companyId, userId, db, id } = await requireScheduledTextAccess(c);
    const { canceled_at } = await parseJsonBody(c, restoreSchema);
    const restored = unwrap<boolean>(
      await db.rpc("api_restore_scheduled_message", {
        p_id: id,
        p_company_id: companyId,
        p_user_id: userId,
        p_canceled_at: canceled_at,
      }),
      "restore scheduled message",
    );
    if (!restored) {
      throw new ApiError("conflict", "That scheduled text can no longer be restored.", {
        key: "thread.scheduledRestoreFailed",
      });
    }
    return c.json({ restored: true });
  },
);
