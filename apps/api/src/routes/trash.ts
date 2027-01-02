/**
 * #691 — deleting a message, a conversation, a call or a voicemail, and the
 * workspace Trash that holds them for 30 days. A file waits there too; its delete
 * route is in routes/attachments.ts, because its uploader may also delete it. So does a
 * task, with everything on it; its delete route is in routes/tasks.ts.
 *
 * Every route here asks for `records.delete`: owner and admin by default, never a
 * member. The one exception is somebody's own note, which its author can delete
 * and put back. Deleting is a soft move into the Trash: the item is hidden from every
 * read path at once and restorable until the daily job (or "Delete forever")
 * erases it. The #106 number-access list is applied INSIDE the SQL, so a member
 * who cannot see a number can neither delete nor restore anything on it.
 *
 * What does NOT happen here, deliberately:
 *   - Opt-outs are keyed on (company, phone) and are never read or written, so a
 *     STOP survives deleting its thread and its contact.
 *   - Usage, segment counts and call records are never touched; delete hides
 *     content, it does not change the meter.
 *   - A text already sent cannot be unsent. The clients say so; the API cannot.
 *
 * Audit events carry ids and kinds, never content.
 */
import { roleHasCapability } from "@loonext/shared";
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from "zod";

import { assertEgressWithinAllowance, assertMintRateWithinLimit } from "../attachments/egress";
import { recordAuditFromRequest } from "../audit/log";
import { requireCapability, roleRefused } from "../auth/company";
import { countAlsoDeleted, requireProofForMany, requireProofToErase } from "../auth/confirm-action";
import { resolveNumberAccess } from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { withOffers } from "../messaging/offers";
import type { StoredOffer } from "../messaging/offers";
import { ApiError, errorResponse } from "../http/errors";
import { buildPage } from "../http/pagination";
import { purgeTrashItem, TRASH_KINDS } from "../trash/purge";
import { enqueueWebhookEvent } from "../webhooks/outbound";
import { signObjects } from "./attachments";
import { ATTACHMENT_SIGNED_URL_TTL_SECONDS, ATTACHMENTS_BUCKET } from "./core/attachments";
import {
  parseCursor,
  parseJsonBody,
  parseLimit,
  parseWith,
  pathUuid,
  unwrap,
} from "./core/http";

export const trashRoutes = new Hono<AppEnv>();

const MAX_BULK_DELETE = 100;

const kindSchema = z.enum(TRASH_KINDS);
const sourceKindSchema = z.enum(["message", "call"]);

export const restoreSchema = z.object({ kind: kindSchema, id: z.uuid() });

export const bulkDeleteSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(MAX_BULK_DELETE),
});

type Ctx = Context<AppEnv>;

interface LinkedTrashTask {
  id: string;
  number: number;
  title: string;
  trashed: boolean;
}

async function whoIs(c: Ctx) {
  const db = getDb(getEnv(c.env));
  const companyId = c.get("companyId");
  const access = await resolveNumberAccess(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
  });
  return {
    db,
    companyId,
    userId: c.get("userId"),
    hidden: access.hiddenNumberIds,
  };
}

/**
 * Whether this person may delete a message, or put back one that is `deleted`.
 * Somebody who can't delete records can still do both to a note they wrote,
 * unless somebody else deleted it.
 */
async function mayMoveMessage(c: Ctx, id: string, deleted: boolean): Promise<boolean> {
  const userId = c.get("userId");
  if (roleHasCapability(c.get("role"), "records.delete")) return true;
  const notes = getDb(getEnv(c.env))
    .from("messages")
    .select("id")
    .eq("company_id", c.get("companyId"))
    .eq("id", id)
    .eq("direction", "note")
    .eq("sent_by_user_id", userId);
  const own = unwrap<{ id: string }[]>(
    await (deleted ? notes.eq("deleted_by_user_id", userId) : notes.is("deleted_at", null)).limit(1),
    "own note lookup",
  );
  return own.length > 0;
}

function notInTrash(c: Ctx) {
  return errorResponse(c, "not_found", "That item is not in the Trash.", { key: "apiRefusals.notInTrash" });
}

/** DELETE /v1/messages/:id — one message or internal note into the Trash. */
trashRoutes.delete(
  "/messages/:id",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    if (!(await mayMoveMessage(c, id, false))) return roleRefused(c);
    const refused = await requireProofForMany(c, 1);
    if (refused) return refused;
    const who = await whoIs(c);
    const withTasks = c.req.query("include_tasks") === "true"
      && roleHasCapability(c.get("role"), "records.delete");

    const result = unwrap<{
      outcome: string;
      conversation_id?: string;
      direction?: string;
      linked_tasks?: LinkedTrashTask[];
    }>(
      await who.db.rpc("api_trash_message", {
        p_company_id: who.companyId,
        p_user_id: who.userId,
        p_message_id: id,
        p_hidden_number_ids: who.hidden,
        p_include_tasks: withTasks,
      }),
      "message trash",
    );
    if (result.outcome !== "trashed") {
      return errorResponse(c, "not_found", "No such message.");
    }
    if (withTasks) await countAlsoDeleted(c, result.linked_tasks?.length ?? 0);

    await recordAuditFromRequest(who.db, c, {
      companyId: who.companyId,
      action: "record.deleted",
      targetType: "message",
      targetId: id,
      after: { direction: result.direction ?? null },
    });
    await enqueueWebhookEvent(who.db, {
      companyId: who.companyId,
      type: "message.deleted",
      data: { id, conversation_id: result.conversation_id ?? null },
    });
    return c.json({ kind: "message", id, linked_tasks: result.linked_tasks ?? [] });
  },
);

async function trashConversations(c: Ctx, ids: string[]): Promise<string[]> {
  const who = await whoIs(c);
  const result = unwrap<{ trashed: string[]; calls: number }>(
    await who.db.rpc("api_trash_conversations", {
      p_company_id: who.companyId,
      p_user_id: who.userId,
      p_ids: ids,
      p_hidden_number_ids: who.hidden,
    }),
    "conversation trash",
  );
  const trashed = result.trashed ?? [];
  await Promise.all(
    trashed.flatMap((id) => [
      recordAuditFromRequest(who.db, c, {
        companyId: who.companyId,
        action: "record.deleted",
        targetType: "conversation",
        targetId: id,
        after: { bulk: ids.length > 1 },
      }),
      enqueueWebhookEvent(who.db, {
        companyId: who.companyId,
        type: "conversation.deleted",
        data: { id },
      }),
    ]),
  );
  return trashed;
}

/** DELETE /v1/conversations/:id — a whole thread, and its calls, into the Trash. */
trashRoutes.delete(
  "/conversations/:id",
  requireCapability("records.delete"),
  async (c) => {
    const id = pathUuid(c, "id");
    const refused = await requireProofForMany(c, 1);
    if (refused) return refused;
    const trashed = await trashConversations(c, [id]);
    if (trashed.length === 0) {
      return errorResponse(c, "not_found", "No such conversation.");
    }
    return c.json({ kind: "conversation", id });
  },
);

/**
 * POST /v1/conversations/delete — the inbox's bulk select. A POST with ids and not
 * a DELETE with a body, because proxies and several HTTP clients drop DELETE
 * bodies. Ids only: there is no "delete everything matching this filter".
 */
trashRoutes.post(
  "/conversations/delete",
  requireCapability("records.delete"),
  async (c) => {
    const body = await parseJsonBody(c, bulkDeleteSchema);
    const ids = [...new Set(body.ids)];
    const refused = await requireProofForMany(c, ids.length);
    if (refused) return refused;
    const trashed = await trashConversations(c, ids);
    return c.json({ deleted: trashed });
  },
);

async function trashCall(c: Ctx, id: string, voicemailOnly: boolean) {
  const who = await whoIs(c);
  const withTasks = !voicemailOnly && c.req.query("include_tasks") === "true";
  const result = unwrap<{ outcome: string; linked_tasks?: LinkedTrashTask[] }>(
    await who.db.rpc("api_trash_call", {
      p_company_id: who.companyId,
      p_user_id: who.userId,
      p_call_id: id,
      p_voicemail_only: voicemailOnly,
      p_hidden_number_ids: who.hidden,
      p_include_tasks: withTasks,
    }),
    "call trash",
  );
  if (result.outcome !== "trashed") return null;
  if (withTasks) await countAlsoDeleted(c, result.linked_tasks?.length ?? 0);
  await recordAuditFromRequest(who.db, c, {
    companyId: who.companyId,
    action: "record.deleted",
    targetType: voicemailOnly ? "voicemail" : "call",
    targetId: id,
  });
  await enqueueWebhookEvent(who.db, {
    companyId: who.companyId,
    type: "call.deleted",
    data: { id, voicemail_only: voicemailOnly },
  });
  return result;
}

/** DELETE /v1/calls/:id/voicemail — the recording and its words, not the call. */
trashRoutes.delete(
  "/calls/:id/voicemail",
  requireCapability("records.delete"),
  async (c) => {
    const id = pathUuid(c, "id");
    const refused = await requireProofForMany(c, 1);
    if (refused) return refused;
    if (!(await trashCall(c, id, true))) {
      return errorResponse(c, "not_found", "No voicemail on this call.");
    }
    return c.json({ kind: "voicemail", id });
  },
);

/** DELETE /v1/calls/:id — a call-log entry, with its voicemail. */
trashRoutes.delete(
  "/calls/:id",
  requireCapability("records.delete"),
  async (c) => {
    const id = pathUuid(c, "id");
    const refused = await requireProofForMany(c, 1);
    if (refused) return refused;
    const result = await trashCall(c, id, false);
    if (!result) {
      return errorResponse(c, "not_found", "No such call.");
    }
    return c.json({ kind: "call", id, linked_tasks: result.linked_tasks ?? [] });
  },
);

trashRoutes.get("/trash/source-tasks/:kind/:id", requireCapability("records.delete"), async (c) => {
  const kind = parseWith(sourceKindSchema, c.req.param("kind"));
  const id = pathUuid(c, "id");
  const who = await whoIs(c);
  const linkedTasks = unwrap<LinkedTrashTask[]>(
    await who.db.rpc("api_trash_source_tasks_preview", {
      p_company_id: who.companyId,
      p_kind: kind,
      p_id: id,
      p_hidden_number_ids: who.hidden,
    }),
    "linked trash tasks",
  );
  return c.json({ linked_tasks: linkedTasks });
});

/**
 * GET /v1/trash — what is in the Trash, newest deletion first. `include=files,tasks` adds
 * deleted files and tasks. An app that does not ask for them was made before they were
 * kept here, and could not show one.
 */
trashRoutes.get("/trash", requireCapability("records.delete"), async (c) => {
  const limit = parseLimit(c, 25, 100);
  const cursor = parseCursor(c);
  const include = c.req.query("include")?.split(",");
  const who = await whoIs(c);

  const rows = unwrap<({ id: string; deleted_at: string } & Record<string, unknown>)[]>(
    await who.db.rpc("api_list_trash", {
      p_company_id: who.companyId,
      p_limit: limit + 1,
      p_cursor_ts: cursor?.ts ?? null,
      p_cursor_id: cursor?.id ?? null,
      p_hidden_number_ids: who.hidden,
      p_include_files: include?.includes("files") ?? false,
      p_include_tasks: include?.includes("tasks") ?? false,
    }),
    "trash list",
  );
  return c.json(buildPage(rows.map(nestTrashDetails), limit, "deleted_at"));
});

/**
 * GET /v1/trash/file/:id/url: a short-lived link to a deleted photo, so that somebody
 * can see it before they restore it. `api_trashed_photo` answers only for the rows the
 * list above shows this person, and never for a photo that was reported. The limits on
 * how much is downloaded are the ones every other file link has.
 */
trashRoutes.get("/trash/file/:id/url", requireCapability("records.delete"), async (c) => {
  const id = pathUuid(c, "id");
  const who = await whoIs(c);
  await assertMintRateWithinLimit(getEnv(c.env), who.companyId, who.userId);

  const [photo] = unwrap<
    {
      storage_path: string;
      size_bytes: number | null;
      preview_path: string | null;
      preview_bytes: number | null;
      content_type: string;
    }[]
  >(
    await who.db.rpc("api_trashed_photo", {
      p_company_id: who.companyId,
      p_id: id,
      p_hidden_number_ids: who.hidden,
    }),
    "trashed photo",
  );
  if (!photo) return notInTrash(c);

  const served = photo.preview_path
    ? { path: photo.preview_path, sizeBytes: photo.preview_bytes }
    : { path: photo.storage_path, sizeBytes: photo.size_bytes };
  const object = {
    ...served,
    bucket: ATTACHMENTS_BUCKET,
    ttlSeconds: ATTACHMENT_SIGNED_URL_TTL_SECONDS,
    contentType: photo.content_type,
  };
  await assertEgressWithinAllowance(who.db, who.companyId, [object], object.ttlSeconds);
  const [signed] = await signObjects(who.db, [object]);
  if ("error" in signed) throw new Error(`trashed photo link failed: ${signed.error}`);
  return c.json({
    url: signed.url,
    expires_at: signed.expiresAt,
    ttl_seconds: object.ttlSeconds,
  });
});

const TRASH_ROW_FIELDS = new Set(["kind", "id", "deleted_at", "deleted_by_user_id", "purge_after"]);

/**
 * `api_list_trash` returns each row's details flat beside its id; every client
 * reads them under the row's kind (`row.conversation.contact_name`). Reading
 * the flat row crashed the web Trash page on its first conversation.
 */
export function nestTrashDetails<T extends { id: string; deleted_at: string } & Record<string, unknown>>(
  row: T,
): T {
  const base: Record<string, unknown> = {};
  const details: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (TRASH_ROW_FIELDS.has(key)) base[key] = value;
    else details[key] = value;
  }
  return { ...base, [String(row.kind)]: details } as T;
}

/** POST /v1/trash/restore — put one item back. */
trashRoutes.post(
  "/trash/restore",
  requireCapability("conversations.note"),
  async (c) => {
    const body = await parseJsonBody(c, restoreSchema);
    const allowed = body.kind === "message"
      ? await mayMoveMessage(c, body.id, true)
      : roleHasCapability(c.get("role"), "records.delete");
    if (!allowed) return roleRefused(c);
    const who = await whoIs(c);

    const result = unwrap<{
      outcome: string;
      scheduled_restored?: number;
      scheduled_missed?: number;
      /** The customer had been told that the visit was off. */
      offers?: StoredOffer[];
    }>(
      await who.db.rpc("api_restore_trash", {
        p_company_id: who.companyId,
        p_user_id: who.userId,
        p_kind: body.kind,
        p_id: body.id,
        p_hidden_number_ids: who.hidden,
      }),
      "trash restore",
    );
    if (result.outcome === "conversation_trashed") {
      throw new ApiError(
        "conflict",
        "Its conversation is in the Trash. Restore the conversation first.",
        { key: "apiRefusals.conversationInTrashFirst" },
      );
    }
    if (result.outcome !== "restored") {
      return notInTrash(c);
    }
    await recordAuditFromRequest(who.db, c, {
      companyId: who.companyId,
      action: "record.restored",
      targetType: body.kind,
      targetId: body.id,
    });
    return c.json({
      kind: body.kind,
      id: body.id,
      ...(body.kind === "conversation" && {
        scheduled_restored: result.scheduled_restored ?? 0,
        scheduled_missed: result.scheduled_missed ?? 0,
      }),
      ...(await withOffers(who.db, who.companyId, result.offers)),
    });
  },
);

/** DELETE /v1/trash/:kind/:id — Delete forever. Reaches only what is in the Trash. */
trashRoutes.delete(
  "/trash/:kind/:id",
  requireCapability("records.delete"),
  async (c) => {
    const kind = parseWith(kindSchema, c.req.param("kind"));
    const id = pathUuid(c, "id");
    const refused = await requireProofToErase(c);
    if (refused) return refused;
    const who = await whoIs(c);

    const result = await purgeTrashItem(who.db, kind, id, who.userId, {
      companyId: who.companyId,
      hiddenNumberIds: who.hidden,
    });
    if (result.outcome === "legal_hold") {
      throw new ApiError(
        "conflict",
        "This workspace is under a legal hold, so nothing can be erased yet.",
        { key: "apiRefusals.legalHold" },
      );
    }
    if (result.outcome !== "purged") {
      return notInTrash(c);
    }
    return c.body(null, 204);
  },
);
