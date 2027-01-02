/**
 * Message routes (SPEC §7, §8) — any active member. Mounted by the
 * integration layer at /v1 (paths here are /v1-relative):
 *
 *   POST /v1/messages/send        { conversation_id, body?, media? } +
 *        Idempotency-Key. Gate order exactly per §7: membership (middleware)
 *        → subscription active (402) → destination US/CA (422) →
 *        per-destination registration (403) → opt-out (403) → rate/cap
 *        (429/402) via gate_outbound_send → insert → Telnyx. Media: max
 *        3 × ≤1 MB jpeg/png/gif base64 (422), uploaded to Storage, 24 h
 *        signed media_urls.
 *   POST /v1/messages/:id/retry   re-send a `failed` outbound ONLY while
 *        telnyx_message_id IS NULL (the API call failed before an id was
 *        assigned); carrier-finalized failures → 409 `conflict`, except a text
 *        with a private link, which goes out as a new text with new links,
 *        since nobody can write that link again by hand. Also accepts
 *        a `queued` outbound stuck without a telnyx_message_id beyond the
 *        #20 safety window (a send that crashed before the Telnyx call).
 *        The requeue is ATOMIC (#19/#47): the claim_message_retry RPC
 *        re-checks eligibility, re-runs the SQL rate/cap gates, and flips
 *        failed→queued under row locks — a concurrent duplicate retry loses
 *        with 409, never a second Telnyx call.
 *   PATCH /v1/messages/:id        { done: boolean } — D14 done state. Any
 *        member; company-scoped 404; idempotent (marking done twice is a
 *        no-op returning the row). done=true stamps done_at +
 *        done_by_user_id, done=false clears both; the DB broadcast trigger
 *        emits `message.status` so all open clients update. Applies to
 *        inbound, outbound, and notes alike. On a REAL done↔undone transition
 *        it additionally appends one `conversation_events` audit row
 *        (`message_done`/`message_undone`, actor-stamped, payload {message_id})
 *        per D22 — the no-op path writes none. This is also the ONE completion
 *        path for a promoted task (D17/TASKS.md T2): the handler has no
 *        task-awareness; a task's done state derives from this same done_at.
 *   GET  /v1/conversations/:id/messages   cursor list, newest-first (?only=notes: the crew's notes),
 *        (created_at, id) DESC, default 50 max 100; message objects carry
 *        `attachments: [{ id, content_type, size_bytes }]`, and a note's files
 *        carry `file_name` too.
 */

import { estimateSegments, onTheWay, sendFailureAction, stateMachines } from "@loonext/shared";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { requireCapability, roleRefused } from "../auth/company";
import {
  assertNumberLevel,
  requireConversationAccess,
} from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import type { Env } from "../env";
import { notifyPromotedMessageDone } from "../tasks/notify";
import { syncReferences } from "../tasks/references";
import { afterTasksCompleted, syncRemindersAfterWrite } from "../tasks/follow-ups";
import { takeVisit } from "../tasks/take-visit";
import { ApiError } from "../http/errors";
import { reportHandledFailure } from "../observability/capture";
import { encodeCursor } from '../http/pagination';
import type { Cursor } from '../http/pagination';
import {
  decodeOutboundMedia,
  MAX_OUTBOUND_MEDIA_BODY_BYTES,
  MAX_OUTBOUND_MEDIA_BYTES,
  MAX_OUTBOUND_MEDIA_ITEMS,
  signedMediaUrls,
  uploadOutboundMedia,
} from "../messaging/media";

import {
  claimMessageRetry,
  dispatchOutbound,
  gateOutboundSend,
  persistSendInterruption,
  recordOutboundTemplateUse,
  runPreSendGates,
  STUCK_SEND_SECONDS,
} from "../messaging/send";
import {
  loadSendView,
  prepareSend,
  requireActiveSendingNumber,
} from "../messaging/send-text";
import type { AttachmentSummary, MessageRow } from "../messaging/types";
import { remintOutboundLinks } from "../public-links/outbound";
import {
  assertBodyWithinLimit,
  executionCtxOf,
  keysetFilter,
  parseCursor,
  parseJsonBody,
  parseLimit,
  pathUuid,
  unwrap,
} from "./core/http";
import {
  loadMessageTaskFlags,
  loadNoteTaskLinks,
} from "./core/message-tasks";
import { loadAlsoTo } from "./core/also-to";
import { loadNoteFiles } from "./core/note-files";

/** SPEC §7: sends and composes REQUIRE an Idempotency-Key header. */
export function requireIdempotencyKey(c: Context): string {
  const key = c.req.header("Idempotency-Key")?.trim();
  if (!key || key.length > 255) {
    throw new ApiError(
      "validation_failed",
      "Idempotency-Key header is required.",
    );
  }
  return key;
}

/**
 * Shared outbound-media item shape — reused by the compose route (§7).
 * `content_type` is shape-checked here only; decodeOutboundMedia is the ONE
 * allow-list gate (#189) — it canonicalizes vendor aliases (audio/x-wav …)
 * and names the allowed set in its 422, which a zod enum can't do.
 */
export const mediaItemSchema = z.object({
  content_type: z.string().min(1).max(255),
  // Schema-level ceiling (defense-in-depth): the decoded 1 MB cap × ~2 for
  // base64 expansion + whitespace. The real guard is the Content-Length
  // pre-check on the routes (zod runs only after the body is buffered).
  base64: z.string().min(1).max(MAX_OUTBOUND_MEDIA_BYTES * 2),
});

export const sendSchema = z
  .object({
    conversation_id: z.uuid(),
    body: z.string().max(4096).optional().default(""),
    media: z
      .array(mediaItemSchema)
      .min(1)
      .max(MAX_OUTBOUND_MEDIA_ITEMS)
      .optional(),
    /**
     * #475: the saved reply this message was built from, if any.
     *
     * Client-declared, and that is the only place it CAN come from — the body
     * that arrives has already had merge fields resolved and may have been
     * edited, so the server cannot recover which template it started as by
     * comparing strings. A wrong value costs a wrong counter and nothing else,
     * which is the right amount of trust for bookkeeping.
     */
    template_id: z.uuid().optional(),
    /**
     * #274 item 3: whether the sender changed the words before sending.
     *
     * The more valuable half of the signal. "A template edited every single
     * time is a defect report nobody filed, and it is the cheapest possible
     * input to writing better default copy."
     */
    template_edited: z.boolean().optional(),
  })
  .refine(
    (value) => value.body.trim().length > 0 || (value.media?.length ?? 0) > 0,
    { error: "Provide a body, media, or both." },
  );

/**
 * PATCH /v1/messages/:id — flip exactly ONE message facet: `done` (D14) or
 * `pinned` (#3). Each is a single boolean routed through its own security-
 * definer RPC. Exactly-one keeps the request unambiguous (one facet, one
 * broadcast) and mirrors the done surface's minimalism.
 */
export const messagePatchSchema = z
  .object({
    done: z.boolean().optional(),
    pinned: z.boolean().optional(),
    /** New words for a note, from the person who wrote it. Empty when its files say it all. */
    body: z.string().trim().max(4096).optional(),
  })
  .refine((v) => Object.values(v).filter((value) => value !== undefined).length === 1, {
    error: "Set exactly one of `done`, `pinned` or `body`.",
  });

type Db = ReturnType<typeof getDb>;

function noSuchMessage(): ApiError {
  return new ApiError("not_found", "No such message.");
}

/** Attachment summaries for a set of message rows, keyed by message id. */
export async function loadAttachments(
  db: Db,
  companyId: string,
  messageIds: string[],
): Promise<Map<string, AttachmentSummary[]>> {
  const map = new Map<string, AttachmentSummary[]>();
  if (messageIds.length === 0) return map;
  const rows = unwrap<
    (AttachmentSummary & { message_id: string })[]
  >(
    await db
      .from("message_attachments")
      .select("id,message_id,content_type,size_bytes,quarantined_at")
      .eq("company_id", companyId)
      .in("message_id", messageIds)
      .order("storage_path", { ascending: true }),
    "attachments lookup",
  );
  for (const row of rows) {
    const list = map.get(row.message_id) ?? [];
    list.push({
      id: row.id,
      content_type: row.content_type,
      size_bytes: row.size_bytes,
      quarantined_at: row.quarantined_at,
    });
    map.set(row.message_id, list);
  }
  return map;
}

/**
 * The message columns the API ever reads — every field of MessageRow, and
 * deliberately NOT the generated `body_tsv` tsvector, which is search-only and
 * can be large. `select("*")` would drag it over the PostgREST→Worker wire on
 * every row only for messageJson to delete it again; naming the columns keeps
 * the fetch lean. Keep in sync with MessageRow.
 */
export const MESSAGE_COLUMNS =
  "id,company_id,conversation_id,direction,body,telnyx_message_id,status," +
  "segments,encoding,sent_by_user_id,error_code,error_reason,error_detail,idempotency_key," +
  "provider_cost,done_at,done_by_user_id,pinned_at,pinned_by_user_id," +
  // #263: the retry compares this against the media rows it is about to
  // re-send, so a message whose photos were cleaned up is refused rather than
  // dispatched two-thirds complete.
  "media_count," +
  // #725: a text a machine wrote, and which machine.
  "automated,automation," +
  "reaction_to_message_id,reaction_emoji,reaction_removed," +
  "edited_at,created_at,updated_at";

/** SPEC §7 message object: row + attachments summary, tsv column dropped. */
export function messageJson(
  row: MessageRow,
  attachments: AttachmentSummary[],
): Record<string, unknown> {
  // Internal-only columns, SELECTed because server code needs them (cost
  // roll-ups, send dedup) but never ours to publish. `provider_cost` is what we
  // paid the carrier for that one text, from which anyone on the account can
  // derive our margin. Stripped here because this is the one function every
  // message response goes through, so no route can forget.
  const {
    body_tsv: _searchVector,
    provider_cost: _carrierCost,
    idempotency_key: _idempotencyKey,
    // Bare numbers. A route that shows who else got it adds them with their names (loadAlsoTo).
    also_to: _others,
    ...rest
  } = row as MessageRow & { body_tsv?: unknown; also_to?: unknown };
  return { ...rest, attachments };
}

export const messageRoutes = new Hono<AppEnv>();

messageRoutes.post("/messages/send", requireCapability("conversations.send"), async (c) => {
  const env = getEnv(c.env);
  const companyId = c.get("companyId");
  const idempotencyKey = requireIdempotencyKey(c);
  // Reject an oversized media payload on Content-Length BEFORE c.req.json()
  // buffers the whole body into Worker memory (SPEC §10) — the per-item decoded
  // cap in decodeOutboundMedia runs only after the full buffer + a base64 copy.
  assertBodyWithinLimit(c, MAX_OUTBOUND_MEDIA_BODY_BYTES);
  const body = await parseJsonBody(c, sendSchema);
  const media = body.media ? decodeOutboundMedia(body.media) : [];

  const db = getDb(env);

  // #243: the load, the number level, the pre-send gates, the merge fields and
  // the segment estimate all live in `prepareSend` now, because the public API
  // sends too and the ORDER is a safety rule. Two copies of it would put the
  // opt-out gate in two places, and opt-out is carrier truth.
  const prepared = await prepareSend(env, db, {
    companyId,
    conversationId: body.conversation_id,
    userId: c.get("userId"),
    role: c.get("role"),
    body: body.body,
    hasMedia: media.length > 0,
    manual: true,
  });
  const { view, fromNumber, clearance } = prepared;

  // #97: picture messages are ungated — MMS meters as 3 segments through
  // gateOutboundSend, counting against the plan allowance + the #85 fair-use
  // overage exactly like text. No paid module, no separate MMS cap. (Incoming
  // pictures are always free — this path is outbound-only.)
  const {text} = prepared;
  const {segmentsEstimate} = prepared;

  // §7/§10: opt-out → rate → cap, atomic with the queued insert.
  const { message, existing } = await gateOutboundSend(db, {
    env,
    companyId,
    conversationId: view.id,
    senderUserId: c.get("userId"),
    body: text,
    idempotencyKey,
    segmentsEstimate,
  });

  if (existing) {
    // Duplicate request (§7): return the existing row, 200, no Telnyx call.
    if (message.conversation_id !== view.id) {
      throw new ApiError(
        "conflict",
        "Idempotency-Key was already used for a different conversation.",
      );
    }
    const attachments = await loadAttachments(db, companyId, [message.id]);
    return c.json(messageJson(message, attachments.get(message.id) ?? []), 200);
  }

  let mediaUrls: string[] = [];
  let attachments: AttachmentSummary[] = [];
  if (media.length > 0) {
    // #20: these steps run AFTER the gate inserted the queued row but BEFORE
    // dispatch — a throw here used to leave the row stuck 'queued' forever
    // (undeliverable, unretryable, still counting against the cap). Fail the
    // row out instead so the thread shows a retryable failure immediately;
    // the fail-stuck sweeper cron is the backstop for crashes this can't see.
    try {
      const uploaded = await uploadOutboundMedia(db, {
        companyId,
        messageId: message.id,
        items: media,
      });
      attachments = uploaded.summaries;
      mediaUrls = await signedMediaUrls(db, uploaded.storagePaths);
    } catch (error) {
      await persistSendInterruption(
        db,
        message,
        "The send was interrupted before reaching the carrier.",
      );
      throw error;
    }
  }

  const sent = await dispatchOutbound(env, db, message, {
    from: fromNumber,
    to: view.contact_phone_e164,
    text,
    mediaUrls,
    clearance,
  });

  if (body.template_id) {
    await recordOutboundTemplateUse(env, db, companyId, body.template_id, body.template_edited ?? false);
  }
  await goToVisit(env, db, { companyId, userId: c.get("userId"), message: sent });

  return c.json(messageJson(sent, attachments), 201);
});

/** "On my way" is out by now, so not finding the visit is no reason to say that the text failed. */
async function goToVisit(env: Env, db: ReturnType<typeof getDb>, sent: { companyId: string; userId: string; message: MessageRow }) {
  const { companyId, userId, message } = sent;
  const now = new Date();
  if (!onTheWay([message], now.toISOString())?.driving) return;
  await takeVisit(db, { companyId, userId, conversationId: message.conversation_id, now })
    .catch((error: unknown) => reportHandledFailure(env, "take-visit", error));
}

/**
 * What a quote or a payment request says about its texts, once one went out
 * again: in a new text it is now carried by that one, and a reminder that left
 * after all counts from now, so the next one waits its turn.
 */
async function carryOver(db: ReturnType<typeof getDb>, companyId: string, from: string, to: string | null) {
  const at = new Date().toISOString();
  const carriedBy = to === null ? [] : [
    ["quotes", "message_id", { message_id: to, sent_at: at }],
    ["payment_requests", "message_id", { message_id: to }],
  ] as const;
  const reminder = { reminded_at: at, reminder_message_id: to ?? from };
  for (const [table, column, patch] of [
    ...carriedBy,
    ["quotes", "reminder_message_id", reminder],
    ["payment_requests", "reminder_message_id", reminder],
  ] as const) {
    unwrap(
      await db.from(table).update({ ...patch, updated_at: at })
        .eq("company_id", companyId).eq(column, from).select("id"),
      `${table} resend`,
    );
  }
}

messageRoutes.post("/messages/:id/retry", requireCapability("conversations.send"), async (c) => {
  const env = getEnv(c.env);
  const companyId = c.get("companyId");
  const messageId = pathUuid(c, "id");
  const db = getDb(env);

  const rows = unwrap<unknown>(
    await db
      .from("messages")
      .select(MESSAGE_COLUMNS)
      .eq("company_id", companyId)
      .eq("id", messageId)
      // #691: a message in the Trash cannot be retried, pinned or marked done.
      .is("deleted_at", null)
      .limit(1),
    "message lookup",
  ) as MessageRow[];
  const [message] = rows;
  if (!message) throw noSuchMessage();

  // §7: retry an API-failure row — failed AND never assigned a Telnyx id
  // (carrier-finalized failures, 40300 etc., are not retryable) — or a #20
  // stuck-queued row: still 'queued' with no Telnyx id and untouched beyond
  // the safety window (the send crashed before the Telnyx call). This is the
  // cheap pre-check for a friendly 409; claim_message_retry re-asserts it
  // ATOMICALLY below.
  const stuckQueued =
    message.status === "queued" &&
    Date.parse(message.updated_at) < Date.now() - STUCK_SEND_SECONDS * 1000;
  // #722: a failed send is retryable by the shared machine; a stuck-queued one
  // is the route's own extra case, which the machine cannot know (it is a
  // matter of time, not state).
  const mayRetry =
    stateMachines
      .allowedActions(
        stateMachines.messageMachine,
        (message.status ?? "received"),
        c.get("role"),
      )
      .includes("retry") || stuckQueued;
  const needsNewLinks = message.status === "failed" && message.telnyx_message_id !== null &&
    (message.public_link_ids ?? []).length > 0 && (message.media_count ?? 0) === 0 &&
    sendFailureAction(message.error_reason, message.error_code) === "send_again";
  if (
    message.direction !== "outbound" ||
    (message.telnyx_message_id !== null && !needsNewLinks) ||
    !mayRetry
  ) {
    throw new ApiError(
      "conflict",
      "Only failed sends without a carrier message id can be retried.",
    );
  }

  const view = await loadSendView(db, companyId, message.conversation_id);
  // #106: a retry re-sends to the customer — same level-'text' bar as a send.
  await assertNumberLevel(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
    phoneNumberId: view.phone_number_id ?? null,
    need: "text",
  });
  const fromNumber = requireActiveSendingNumber(view);

  // Gates re-run: the world may have changed since the failed attempt. The
  // opt-out check used to be duplicated here; it now lives inside
  // runPreSendGates so every send path gets it, not just this one.
  const clearance = await runPreSendGates(
    env,
    companyId,
    view.contact_phone_e164,
    undefined,
    message.automated ? undefined : "manual",
  );

  if (needsNewLinks) {
    const text = await remintOutboundLinks(db, env.APP_ORIGIN, message);
    // Keyed on the text that failed, so two presses are one new text.
    const { message: fresh, existing } = await gateOutboundSend(db, {
      env,
      companyId,
      conversationId: message.conversation_id,
      senderUserId: c.get("userId"),
      body: text,
      idempotencyKey: message.id,
      segmentsEstimate: estimateSegments(text).segments,
    });
    await carryOver(db, companyId, message.id, fresh.id);
    if (existing) return c.json(messageJson(fresh, []));
    const resent = await dispatchOutbound(env, db, fresh, {
      from: fromNumber,
      to: view.contact_phone_e164,
      text,
      mediaUrls: [],
      clearance,
    });
    return c.json(messageJson(resent, []));
  }

  // Stored outbound media, loaded up front so its signed URLs can be re-minted
  // BEFORE the atomic claim (below). #97: a picture re-send is ungated — it
  // meters as segments like any send, with no module gate.
  const attachmentRows = unwrap<
    (AttachmentSummary & { storage_path: string })[]
  >(
    await db
      .from("message_attachments")
      .select("id,content_type,size_bytes,storage_path")
      .eq("company_id", companyId)
      .eq("message_id", message.id)
      .order("storage_path", { ascending: true }),
    "attachments lookup",
  );

  // #263: REFUSE rather than truncate. The rebuild above takes whatever rows
  // exist, and before this it dispatched them with a 200 — so a send whose third
  // photo never persisted was retried as a two-photo message, the thread showed
  // success, and nothing anywhere said a photo had been dropped. The customer got
  // a partial quote and the sender believed it went.
  //
  // `media_count` is the send's own record of what it was created with (set before
  // any upload, so it survives every failure in the media path). A shortfall means
  // the bytes are gone and unrecoverable — the API never keeps the original
  // payload — so the only honest answer is to say so and let the sender re-attach.
  // Null skips the check: that is every text message and every row written before
  // the column existed, so nothing historical becomes un-retryable.
  if (
    typeof message.media_count === "number" &&
    attachmentRows.length < message.media_count
  ) {
    throw new ApiError(
      "conflict",
      attachmentRows.length === 0
        ? `The ${message.media_count === 1 ? "photo" : "photos"} on this message ` +
          `weren't saved, so it can't be sent again as-is. Write it again and ` +
          `re-attach ${message.media_count === 1 ? "it" : "them"}.`
        : `Only ${attachmentRows.length} of ${message.media_count} attachments ` +
          `were saved, so sending this again would drop the rest. Write it again ` +
          `and re-attach them.`,
    );
  }

  // Re-mint signed URLs for any stored outbound media (24 h TTL, §8) BEFORE
  // the atomic claim — signing has no side effects, so a signing failure
  // never leaves the row half-requeued.
  const mediaUrls = await signedMediaUrls(
    db,
    attachmentRows.map((row) => row.storage_path),
  );

  // Same row, new Telnyx call (§7). The RPC is the arbiter (#19/#20/#47):
  // eligibility + the SQL rate/cap gates + the failed→queued flip run under
  // row locks, so of two concurrent retries exactly ONE gets the requeued row
  // back — the loser (and an over-cap/rate-limited retry) gets a typed error
  // and never reaches Telnyx.
  const requeued = await claimMessageRetry(db, {
    companyId,
    messageId: message.id,
    stuckAfterSeconds: STUCK_SEND_SECONDS,
  });

  const sent = await dispatchOutbound(env, db, requeued, {
    from: fromNumber,
    to: view.contact_phone_e164,
    text: requeued.body,
    refreshPublicLinks: true,
    mediaUrls,
    clearance,
  });
  // A reminder that goes out after all counts from now, so the next one waits its turn.
  if (sent.telnyx_message_id) await carryOver(db, companyId, message.id, null);
  return c.json(
    messageJson(
      sent,
      attachmentRows.map(({ id, content_type, size_bytes }) => ({
        id,
        content_type,
        size_bytes,
      })),
    ),
    200,
  );
});

messageRoutes.patch("/messages/:id", requireCapability("conversations.note"), async (c) => {
  const env = getEnv(c.env);
  const companyId = c.get("companyId");
  const messageId = pathUuid(c, "id");
  const body = await parseJsonBody(c, messagePatchSchema);
  const db = getDb(env);

  // Company-scoped fetch (§10): a message outside the caller's company is
  // indistinguishable from a missing one — 404 either way.
  const rows = unwrap<unknown>(
    await db
      .from("messages")
      .select(MESSAGE_COLUMNS)
      .eq("company_id", companyId)
      .eq("id", messageId)
      // #691: a message in the Trash cannot be retried, pinned or marked done.
      .is("deleted_at", null)
      .limit(1),
    "message lookup",
  ) as MessageRow[];
  const [message] = rows;
  if (!message) throw noSuchMessage();

  // #106: done/pin are workflow actions — any visible level ('note'+) may
  // flip them; a hidden number's messages 404 like a wrong id.
  await requireConversationAccess(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
    conversationId: message.conversation_id,
    need: "note",
  });

  if (body.body !== undefined) {
    const files = await loadNoteFiles(db, companyId, [message]);
    const note = await changeNote(c, db, message, body.body, files.has(message.id));
    if (note instanceof Response) return note;
    return c.json(messageJson(note, files.get(message.id) ?? []));
  }

  // D14/D22: the flip AND its audit event are ONE atomic transaction via the
  // set_message_done security-definer RPC — never two PostgREST round-trips (a
  // crash between them left the audit and the done-state permanently
  // inconsistent, and for a promoted message dropped its ONE completion audit).
  // The RPC is company-scoped (§10), idempotent (a redundant mark-done writes
  // nothing and returns 'unchanged' — no update, no broadcast, no done_at/done_by
  // churn), and audits ONLY a real done↔undone transition (message_done/
  // message_undone, body NEVER copied into the payload — D8/D22 PII posture; the
  // timeline joins the live message by message_id). For a promoted message this
  // is the ONE completion audit — tasks never re-audit done (TASKS.md T2.1). The
  // shipped broadcast_message_change trigger fires `message.status` off the
  // UPDATE for free (§8 broadcast-from-DB).
  // #3: pinning reuses the exact same atomic-RPC shape as done — company-
  // scoped, row-locked, idempotent ('unchanged' on a redundant toggle → no
  // write, no broadcast), and the shipped broadcast_message_change trigger
  // fires `message.status` off the UPDATE (§8). Pinning carries no audit event
  // (it's organizational, not an audited transition like done).
  const userId = c.get("userId");
  const { data, error } =
    body.pinned === undefined
      ? await db.rpc("set_message_done", {
          p_company_id: companyId,
          p_message_id: message.id,
          p_done: body.done,
          p_actor_user_id: userId,
        })
      : await db.rpc("set_message_pinned", {
          p_company_id: companyId,
          p_message_id: message.id,
          p_pinned: body.pinned,
          p_actor_user_id: userId,
        });
  if (error) {
    const fn = body.pinned === undefined ? "set_message_done" : "set_message_pinned";
    throw new Error(`${fn} failed: ${error.message}`);
  }
  const result = data as {
    outcome: "updated" | "unchanged" | "not_found";
    message: MessageRow | null;
  };
  if (result.outcome === "not_found" || !result.message) {
    throw noSuchMessage();
  }

  const updated = result.message;

  if (result.outcome === "updated" && body.done !== undefined) {
    await afterPromotedMessageDoneChange(c, db, {
      companyId,
      messageId: updated.id,
      userId,
      done: body.done,
      askForRating: updated.direction !== "note",
    });
    const alert = notifyPromotedMessageDone(env, {
      companyId,
      messageId: updated.id,
      actorUserId: userId,
      done: body.done,
    }).catch((error_: unknown) =>
      reportHandledFailure(env, "task-done-alert", error_),
    );
    executionCtxOf(c)?.waitUntil(alert);
  }

  const [attachments, alsoTo] = await Promise.all([
    loadAttachments(db, companyId, [updated.id]),
    loadAlsoTo(db, companyId, [updated]),
  ]);
  return c.json({ ...messageJson(updated, attachments.get(updated.id) ?? []), also_to: alsoTo.get(updated.id) ?? null });
});

/** Only its author changes a note's words, and a text already sent can't be changed at all. */
async function changeNote(
  c: Context<AppEnv>,
  db: Db,
  message: MessageRow,
  words: string,
  hasFiles: boolean,
): Promise<MessageRow | Response> {
  const userId = c.get("userId");
  if (message.direction !== "note" || message.sent_by_user_id !== userId) {
    return roleRefused(c);
  }
  if (words === "" && !hasFiles) {
    throw new ApiError("validation_failed", "body: a note needs words or a file.");
  }
  const [note] = unwrap<unknown>(
    await db
      .from("messages")
      .update({ body: words, edited_at: new Date().toISOString() })
      .eq("company_id", message.company_id)
      .eq("id", message.id)
      .eq("direction", "note")
      .eq("sent_by_user_id", userId)
      .is("deleted_at", null)
      .select(MESSAGE_COLUMNS),
    "note update",
  ) as MessageRow[];
  if (!note) throw noSuchMessage();
  await syncReferences(c, db, { sourceKind: "note", sourceId: note.id, text: words });
  return note;
}

async function afterPromotedMessageDoneChange(
  c: Context<AppEnv>,
  db: ReturnType<typeof getDb>,
  input: {
    companyId: string;
    messageId: string;
    userId: string;
    done: boolean;
    askForRating: boolean;
  },
): Promise<void> {
  const env = getEnv(c.env);
  const work = (async () => {
    const tasks = unwrap<{ id: string; title: string | null }[]>(
      await db
        .from("tasks")
        .select("id,title")
        .eq("company_id", input.companyId)
        .eq("message_id", input.messageId)
        .eq("independent_source", false)
        .is("deleted_at", null)
        .limit(1),
      "promoted task lookup",
    );
    const [task] = tasks;
    if (!task) return;
    await syncRemindersAfterWrite(c, {
      companyId: input.companyId,
      taskId: task.id,
      userId: input.userId,
    });
    if (input.done) {
      await afterTasksCompleted(c, {
        companyId: input.companyId,
        userId: input.userId,
        tasks: [{
          ...task,
          source: { kind: "message", id: input.messageId },
          askForRating: input.askForRating,
        }],
      });
    }
  })().catch((error: unknown) => reportHandledFailure(env, "task-completion-follow-up", error));
  const ctx = executionCtxOf(c);
  if (ctx) ctx.waitUntil(work);
  else await work;
}

/** Keyset for rows strictly NEWER than the cursor, (created_at, id) ascending. */
function newerKeysetFilter(cursor: Cursor): string {
  return `created_at.gt.${cursor.ts},and(created_at.eq.${cursor.ts},id.gt.${cursor.id})`;
}

/** `?direction=newer` pages toward the newest message; absent means older. */
function parseDirection(c: Context): "older" | "newer" {
  const raw = c.req.query("direction");
  if (raw === undefined || raw === "older") return "older";
  if (raw === "newer") return "newer";
  throw new ApiError("validation_failed", "direction must be older or newer.");
}

/** `?around=<message id>`: a malformed id is a client error, not a miss. */
function parseAround(c: Context): string | null {
  const raw = c.req.query("around");
  if (raw === undefined) return null;
  const parsed = z.uuid().safeParse(raw);
  if (!parsed.success) {
    throw new ApiError("validation_failed", "around must be a message id.");
  }
  return parsed.data;
}

/** `?only=notes`: the crew's notes, which the apps show apart from the texts. */
function parseOnly(c: Context): boolean {
  const raw = c.req.query("only");
  if (raw === undefined || raw === "notes") return raw === "notes";
  throw new ApiError("validation_failed", "only must be notes.");
}

messageRoutes.get(
  "/conversations/:id/messages",
  requireCapability("conversations.read"),
  async (c) => {
    const env = getEnv(c.env);
    const companyId = c.get("companyId");
    const conversationId = pathUuid(c, "id");
    const limit = parseLimit(c, 50, 100);
    const cursor = parseCursor(c);
    const direction = parseDirection(c);
    const around = parseAround(c);
    const notesOnly = parseOnly(c);
    const db = getDb(env);

    // Company-scoped existence check (§10) — 404 before listing.
    const conversations = unwrap<{ id: string; phone_number_id: string | null }[]>(
      await db
        .from("conversations")
        .select("id,phone_number_id")
        .eq("company_id", companyId)
        .eq("id", conversationId)
        .is("deleted_at", null)
        .limit(1),
      "conversation lookup",
    );
    if (conversations.length === 0) {
      throw new ApiError("not_found", "No such conversation.");
    }
    // #106: a hidden number's thread 404s exactly like a wrong id.
    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversations[0].phone_number_id,
      need: "read",
    });

    const MESSAGE_SELECT =
      "id,conversation_id,direction,body,status,segments,encoding," +
      "sent_by_user_id,error_code,error_reason,error_detail,telnyx_message_id," +
      "done_at,done_by_user_id,pinned_at,pinned_by_user_id,task_id," +
      "edited_at,also_to,created_at,message_attachments(id,content_type,size_bytes,quarantined_at)";
    type Row = Record<string, unknown> & {
      id: string;
      created_at: string;
      message_attachments?: AttachmentSummary[];
    };
    const base = () => {
      const all = db
        .from("messages")
        .select(MESSAGE_SELECT)
        .eq("company_id", companyId)
        .eq("conversation_id", conversationId)
        .is("deleted_at", null);
      return notesOnly ? all.eq("direction", "note") : all;
    };
    const cursorOf = (row: Row): string =>
      encodeCursor({ ts: row.created_at, id: row.id });
    /** Up to `count` rows strictly older than `from`, newest-first. */
    const olderThan = async (from: Cursor | null, count: number) => {
      let q = base()
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(count + 1);
      if (from) q = q.or(keysetFilter("created_at", from));
      const rows = unwrap<unknown>(await q, "messages list") as Row[];
      return { rows: rows.slice(0, count), more: rows.length > count };
    };
    /** Up to `count` rows strictly newer than `from`, returned newest-first. */
    const newerThan = async (from: Cursor, count: number) => {
      const q = base()
        .or(newerKeysetFilter(from))
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .limit(count + 1);
      const rows = unwrap<unknown>(await q, "messages newer list") as Row[];
      return {
        rows: rows.slice(0, count).toReversed(),
        more: rows.length > count,
      };
    };

    let rows: Row[];
    let nextCursor: string | null;
    let newerCursor: string | null = null;
    let anchorId: string | null = null;
    let anchorMissing = false;

    if (direction === "newer") {
      if (!cursor) {
        throw new ApiError(
          "validation_failed",
          "direction=newer needs a cursor.",
        );
      }
      const page = await newerThan(cursor, limit);
      ({ rows } = page);
      newerCursor = page.more && rows.length > 0 ? cursorOf(rows[0]) : null;
      // Continues downward from this page's oldest row, which is what lets a
      // client refetch a stack of newer pages by following next_cursor alone.
      nextCursor = rows.length > 0 ? cursorOf(rows[rows.length - 1]) : null;
    } else if (around === null) {
      const page = await olderThan(cursor, limit);
      ({ rows } = page);
      nextCursor = page.more ? cursorOf(rows[rows.length - 1]) : null;
    } else {
      const anchors = unwrap<unknown>(
        await base().eq("id", around).limit(1),
        "message anchor lookup",
      ) as Row[];
      const [anchor] = anchors;
      if (anchor) {
        anchorId = anchor.id;
        const half = Math.floor((limit - 1) / 2);
        const at = { ts: anchor.created_at, id: anchor.id };
        const [older, newer] = await Promise.all([
          olderThan(at, limit - 1 - half),
          newerThan(at, half),
        ]);
        rows = [...newer.rows, anchor, ...older.rows];
        nextCursor = older.more
          ? cursorOf(older.rows[older.rows.length - 1])
          : null;
        newerCursor = newer.more ? cursorOf(newer.rows[0]) : null;
      } else {
        anchorMissing = true;
        const page = await olderThan(cursor, limit);
        ({ rows } = page);
        nextCursor = page.more ? cursorOf(rows[rows.length - 1]) : null;
      }
    }

    const page = { data: rows };
    // Three independent per-page annotations, resolved in ONE parallel
    // round-trip: D17/T5.1 flags messages that carry a live task (the stone
    // task indicator on a promoted message), and TASKS-V2 D-D resolves the
    // linked task { id, title } for task-linked notes (the "on: <title>" chip).
    // The third is the files on the page's notes.
    const [promoted, taskLinks, noteFiles, alsoTo] = await Promise.all([
      loadMessageTaskFlags(
        db,
        companyId,
        page.data.map((row) => row.id),
      ),
      loadNoteTaskLinks(
        db,
        companyId,
        page.data
          .map((row) => row.task_id)
          .filter((v): v is string => typeof v === "string"),
      ),
      loadNoteFiles(db, companyId, page.data),
      loadAlsoTo(db, companyId, page.data),
    ]);
    return c.json({
      data: page.data.map(({ message_attachments, ...rest }) => ({
        ...rest,
        also_to: alsoTo.get(rest.id) ?? null,
        attachments: noteFiles.get(rest.id) ?? message_attachments ?? [],
        has_task: promoted.has(rest.id),
        promoted_task: promoted.get(rest.id)?.[0] ?? null,
        promoted_tasks: promoted.get(rest.id) ?? [],
        task:
          typeof rest.task_id === "string"
            ? taskLinks.get(rest.task_id) ?? null
            : null,
      })),
      next_cursor: nextCursor,
      newer_cursor: newerCursor,
      anchor_id: anchorId,
      ...(anchorMissing ? { anchor_missing: true } : {}),
    });
  },
);
