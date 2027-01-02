/**
 * A task's own history and comments (#689 E). Mounted at /v1.
 *
 *   GET    /v1/tasks/:id/activity            R: what changed on the task, what
 *          the crew said about it, and (for a task promoted from a thread note)
 *          that note. Oldest first within a page; the page is the newest
 *          `limit` entries and `next_cursor` fetches the entries before it.
 *          { data, next_cursor }. Each item is one of
 *            { kind: "event",   id, event, from, to, from_user, to_user, actor, created_at }
 *            { kind: "comment", id, body, author, edited_at, attachments, created_at }
 *            { kind: "note",    id, body, author, attachments, created_at }
 *            { kind: "reference", id, direction: "in" | "out", source_kind:
 *              "note" | "task_description" | "task_comment", target_kind?,
 *              conversation_id, contact: {id, name} | null,
 *              task: {id, number, title} | null, author, created_at }
 *          A "reference" is a back-reference (direction "in": a note, task or
 *          comment elsewhere points at this task) or something this task's own
 *          text points at (direction "out"). A back-reference whose source
 *          conversation is on a number the caller is denied is not returned.
 *          `event` is a task_events.kind. `from` and `to` are the stored
 *          values (a string, an ISO time, a boolean, an address object or null);
 *          for an `assignee`, `assignee_added` or `assignee_removed` event they
 *          are user ids and `from_user` / `to_user` carry the names
 *          (`assignee_added` has a `to`, `assignee_removed` a `from`).
 *   POST   /v1/tasks/:id/comments            N: { body, mention_user_ids? } -> 201 the
 *          comment. `body` is "" for a comment that is only its files.
 *          Commenting subscribes the author; every id in
 *          mention_user_ids (up to 10, teammates who can see the task) is
 *          subscribed too, even if they had unfollowed, and is pushed a mention.
 *          The task's other followers are pushed the comment (#689 D).
 *   PATCH  /v1/tasks/:id/comments/:commentId N: { body }; the author only.
 *   DELETE /v1/tasks/:id/comments/:commentId N: soft delete; the author, or an
 *          owner/admin (the same rule as deleting a task). Its files go with it.
 *
 *   POST   /v1/tasks/:id/subscription        R: Follow -> 200 { subscribed: true }.
 *   DELETE /v1/tasks/:id/subscription        R: Unfollow -> 200 { subscribed: false }.
 *          Sticky: a later comment does not re-subscribe, an assignment or a
 *          mention does. Following is how a member opts in to a task's pushes,
 *          so it needs only read access; a task the caller cannot see is a 404.
 *
 * Files on a comment are `attachments` rows with owner_type "task_comment",
 * uploaded through POST /v1/attachments and served through
 * GET /v1/attachments/:id/url like every other file.
 *
 * ACCESS is the task's own (D148): a task with a conversation is gated like that
 * conversation, a task without one is visible to every active member. A task
 * the caller cannot see is a 404, never a 403. Writing a comment is a note-level
 * act, so a member who may only read the conversation cannot comment on its task.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { recordActivity } from "../activity/record";
import { requireCapability } from "../auth/company";
import { requireProofForMany } from "../auth/confirm-action";
import {
  requireConversationAccess,
  resolveNumberAccess,
} from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { ApiError, errorResponse, usedKeyResponse } from "../http/errors";
import { buildPage, decodeCursor } from "../http/pagination";
import { filterToTaskViewers, notifyTaskChangeSafely } from "../tasks/notify";
import { mayHoldReference, syncReferences } from "../tasks/references";
import { previewFlag } from "./core/attachments";
import {
  executionCtxOf,
  isUniqueViolation,
  optionalIdempotencyKey,
  parseJsonBody,
  parseLimit,
  pathUuid,
  unwrap,
} from "./core/http";

type Db = ReturnType<typeof getDb>;

const COMMENT_BODY_MAX = 4000;

export const commentSchema = z.object({
  /** Empty when the comment is only its files, which upload after it (POST /v1/attachments). */
  body: z
    .string()
    .trim()
    .max(COMMENT_BODY_MAX, `body: at most ${COMMENT_BODY_MAX} characters.`),
  /** Teammates named in the comment (#689 D). The client sends ids, like a note's mentions. */
  mention_user_ids: z.array(z.uuid()).max(10).optional(),
});

interface Person {
  user_id: string;
  display_name: string | null;
}

interface FileRef {
  id: string;
  file_name: string | null;
  content_type: string | null;
  size_bytes: number | null;
  created_at: string;
  uploaded_by_user_id: string | null;
  has_preview?: true;
}

interface ActivityRow {
  kind: "event" | "comment" | "note" | "reference";
  id: string;
  at: string;
  user_id: string | null;
  detail: Record<string, unknown>;
}

const activityOutcomeSchema = z.object({
  outcome: z.enum(["ok", "not_found"]),
  items: z
    .array(
      z.object({
        kind: z.enum(["event", "comment", "note", "reference"]),
        id: z.string(),
        at: z.string(),
        user_id: z.string().nullable(),
        detail: z.record(z.string(), z.unknown()),
      }),
    )
    .optional(),
});

async function loadPeople(db: Db, ids: string[]): Promise<Map<string, Person>> {
  const unique = [...new Set(ids)];
  const people = new Map<string, Person>();
  if (unique.length === 0) return people;
  const rows = unwrap<Person[]>(
    await db.from("profiles").select("user_id,display_name").in("user_id", unique),
    "task activity profiles",
  );
  for (const row of rows) people.set(row.user_id, row);
  return people;
}

/** The events whose from / to values are user ids. */
const NAMED_EVENTS = new Set(["assignee", "assignee_added", "assignee_removed"]);

const personOf = (people: Map<string, Person>, id: string | null): Person | null => {
  if (!id) return null;
  return people.get(id) ?? { user_id: id, display_name: null };
};

async function loadFiles(
  db: Db,
  companyId: string,
  ownerIds: string[],
): Promise<Map<string, FileRef[]>> {
  const files = new Map<string, FileRef[]>();
  if (ownerIds.length === 0) return files;
  const rows = unwrap<(FileRef & { owner_id: string; preview_path: string | null })[]>(
    await db
      .from("attachments")
      .select("id,owner_id,file_name,content_type,size_bytes,created_at,uploaded_by_user_id,preview_path")
      .eq("company_id", companyId)
      .in("owner_type", ["task_comment", "note"])
      .in("owner_id", ownerIds)
      .is("deleted_at", null)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    "task activity files",
  );
  for (const row of rows) {
    const { owner_id, preview_path, ...file } = row;
    files.set(owner_id, [...(files.get(owner_id) ?? []), { ...file, ...previewFlag(preview_path) }]);
  }
  return files;
}

function shapeItems(
  rows: ActivityRow[],
  people: Map<string, Person>,
  files: Map<string, FileRef[]>,
): Record<string, unknown>[] {
  return rows.map((row) => {
    if (row.kind === "event") {
      const {event} = row.detail;
      const from = row.detail.from ?? null;
      const to = row.detail.to ?? null;
      const named = NAMED_EVENTS.has(String(event));
      return {
        kind: "event",
        id: row.id,
        event,
        from,
        to,
        from_user: named && typeof from === "string" ? personOf(people, from) : null,
        to_user: named && typeof to === "string" ? personOf(people, to) : null,
        actor: personOf(people, row.user_id),
        created_at: row.at,
      };
    }
    if (row.kind === "comment") {
      return {
        kind: "comment",
        id: row.id,
        body: row.detail.body,
        author: personOf(people, row.user_id),
        edited_at: row.detail.edited_at ?? null,
        attachments: files.get(row.id) ?? [],
        created_at: row.at,
      };
    }
    if (row.kind === "reference") {
      const d = row.detail;
      return {
        kind: "reference",
        id: row.id,
        direction: d.direction,
        source_kind: d.source_kind,
        target_kind: d.target_kind ?? null,
        conversation_id: d.conversation_id ?? null,
        contact: d.contact_id
          ? { id: d.contact_id, name: (d.contact_name as string | null) ?? null }
          : null,
        task: d.task_id
          ? {
              id: d.task_id,
              number: d.task_number,
              title: (d.task_title as string | null) ?? null,
            }
          : null,
        author: personOf(people, row.user_id),
        created_at: row.at,
      };
    }
    return {
      kind: "note",
      id: row.id,
      body: row.detail.body,
      author: personOf(people, row.user_id),
      edited_at: row.detail.edited_at ?? null,
      attachments: files.get(row.id) ?? [],
      created_at: row.at,
    };
  });
}

interface TaskGate {
  id: string;
  conversation_id: string | null;
}

/**
 * The live task, or a 404 for one that is missing, deleted, another company's or
 * on a number the caller is denied. `need` is the level a conversation-linked
 * task requires: "read" to look, "note" to write.
 */
export async function requireTask(
  c: Context<AppEnv>,
  db: Db,
  taskId: string,
  need: "read" | "note",
): Promise<TaskGate | Response> {
  const companyId = c.get("companyId");
  const rows = unwrap<TaskGate[]>(
    await db
      .from("tasks")
      .select("id,conversation_id")
      .eq("company_id", companyId)
      .eq("id", taskId)
      .is("deleted_at", null)
      .limit(1),
    "task gate lookup",
  );
  const [task] = rows;
  if (!task) return errorResponse(c, "not_found", "No such task.");
  if (task.conversation_id) {
    try {
      await requireConversationAccess(db, {
        companyId,
        userId: c.get("userId"),
        role: c.get("role"),
        conversationId: task.conversation_id,
        need,
      });
    } catch {
      return errorResponse(c, "not_found", "No such task.");
    }
  }
  return task;
}

async function loadComment(
  db: Db,
  companyId: string,
  taskId: string,
  commentId: string,
): Promise<{ id: string; author_user_id: string } | null> {
  const rows = unwrap<{ id: string; author_user_id: string }[]>(
    await db
      .from("task_comments")
      .select("id,author_user_id")
      .eq("company_id", companyId)
      .eq("task_id", taskId)
      .eq("id", commentId)
      .is("deleted_at", null)
      .limit(1),
    "task comment lookup",
  );
  return rows[0] ?? null;
}

async function commentItem(
  db: Db,
  companyId: string,
  row: {
    id: string;
    author_user_id: string;
    body: string;
    created_at: string;
    edited_at: string | null;
  },
): Promise<Record<string, unknown>> {
  const [people, files] = await Promise.all([
    loadPeople(db, [row.author_user_id]),
    loadFiles(db, companyId, [row.id]),
  ]);
  return shapeItems(
    [
      {
        kind: "comment",
        id: row.id,
        at: row.created_at,
        user_id: row.author_user_id,
        detail: { body: row.body, edited_at: row.edited_at },
      },
    ],
    people,
    files,
  )[0];
}

const COMMENT_COLUMNS = "id,author_user_id,body,created_at,edited_at";

interface CommentRow {
  id: string;
  author_user_id: string;
  body: string;
  created_at: string;
  edited_at: string | null;
}

/** The app's own id for the comment, so sending it twice saves it once. */
function commentIdFrom(c: Context<AppEnv>): string | null {
  const key = optionalIdempotencyKey(c);
  if (key !== null && !z.uuid().safeParse(key).success) {
    throw new ApiError("validation_failed", "Idempotency-Key must be a UUID.");
  }
  return key;
}

export const taskActivityRoutes = new Hono<AppEnv>();

taskActivityRoutes.get(
  "/tasks/:id/activity",
  requireCapability("conversations.read"),
  async (c) => {
    const taskId = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const limit = parseLimit(c, 50, 100);
    const rawCursor = c.req.query("cursor");
    const cursor = rawCursor === undefined ? null : decodeCursor(rawCursor);
    const db = getDb(getEnv(c.env));

    const access = await resolveNumberAccess(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
    });
    const { data, error } = await db.rpc("api_task_activity", {
      p_company_id: companyId,
      p_task_id: taskId,
      p_hidden_number_ids: access.hiddenNumberIds,
      // One more than the page, which only signals that an older page exists.
      p_limit: limit + 1,
      p_before_ts: cursor?.ts ?? null,
      p_before_id: cursor?.id ?? null,
    });
    if (error) throw new Error(`api_task_activity failed: ${error.message}`);
    const parsed = activityOutcomeSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error(`api_task_activity returned an unexpected shape: ${parsed.error}`);
    }
    if (parsed.data.outcome === "not_found") {
      return errorResponse(c, "not_found", "No such task.");
    }

    const rows = (parsed.data.items ?? []).map((item) => ({
      ...item,
      created_at: item.at,
    }));
    const page = buildPage(rows, limit, "created_at");
    const pageRows = [...page.data].toReversed() as ActivityRow[];

    const userIds: string[] = [];
    for (const row of pageRows) {
      if (row.user_id) userIds.push(row.user_id);
      if (row.kind === "event" && NAMED_EVENTS.has(String(row.detail.event))) {
        for (const v of [row.detail.from, row.detail.to]) {
          if (typeof v === "string") userIds.push(v);
        }
      }
    }
    const [people, files] = await Promise.all([
      loadPeople(db, userIds),
      loadFiles(
        db,
        companyId,
        pageRows
          .filter((row) => row.kind === "comment" || row.kind === "note")
          .map((row) => row.id),
      ),
    ]);

    return c.json({
      data: shapeItems(pageRows, people, files),
      next_cursor: page.next_cursor,
    });
  },
);

taskActivityRoutes.post(
  "/tasks/:id/comments",
  requireCapability("conversations.note"),
  async (c) => {
    const taskId = pathUuid(c, "id");
    const body = await parseJsonBody(c, commentSchema);
    const commentId = commentIdFrom(c);
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const gate = await requireTask(c, db, taskId, "note");
    if (gate instanceof Response) return gate;

    // A mention names one teammate, so the id must be somebody who can see this
    // task: the same rule the push re-checks. Refused before anything is written.
    const userId = c.get("userId");
    const mentionIds = [...new Set(body.mention_user_ids)].filter(
      (id) => id !== userId,
    );
    if (mentionIds.length > 0) {
      const visible = new Set(
        await filterToTaskViewers(db, companyId, gate.conversation_id, mentionIds),
      );
      if (mentionIds.some((id) => !visible.has(id))) {
        return errorResponse(
          c,
          "validation_failed",
          "mention_user_ids: not a teammate who can see this task.",
        );
      }
    }

    const { data: inserted, error: insertError } = await db
      .from("task_comments")
      .insert({
        ...(commentId === null ? {} : { id: commentId }),
        company_id: companyId,
        task_id: taskId,
        author_user_id: userId,
        body: body.body,
      })
      .select(COMMENT_COLUMNS);
    // D226: a phone that lost our answer sends the note again. The first one stands.
    if (commentId !== null && isUniqueViolation(insertError)) {
      const [saved] = unwrap<CommentRow[]>(
        await db
          .from("task_comments")
          .select(COMMENT_COLUMNS)
          .eq("company_id", companyId)
          .eq("id", commentId)
          .eq("task_id", taskId)
          .eq("author_user_id", userId)
          .limit(1),
        "saved comment lookup",
      );
      if (!saved) {
        return usedKeyResponse(c);
      }
      return c.json(await commentItem(db, companyId, saved), 200);
    }
    if (insertError) throw new Error(`task comment insert failed: ${insertError.message}`);
    const rows = inserted as CommentRow[];

    // #690: a `#T-142` in the comment is a reference.
    if (mayHoldReference(body.body)) {
      await syncReferences(c, db, {
        sourceKind: "task_comment",
        sourceId: rows[0].id,
        text: body.body,
      });
    }

    // #714: naming a teammate is on the task, by whom.
    for (const mentioned of mentionIds) {
      await recordActivity(db, {
        companyId,
        recordType: "task",
        recordId: taskId,
        kind: "mentioned",
        actorUserId: userId,
        payload: { user_id: mentioned },
        sourceType: "task_comment",
        sourceId: rows[0].id,
        conversationId: gate.conversation_id,
      });
    }

    // Naming somebody asks for them, so it lifts an earlier unfollow.
    for (const mentioned of mentionIds) {
      const { error } = await db.rpc("task_subscribe", {
        p_company_id: companyId,
        p_task_id: taskId,
        p_user_id: mentioned,
        p_reason: "mentioned",
        p_resubscribe: true,
      });
      if (error) throw new Error(`task_subscribe failed: ${error.message}`);
    }

    // The comment is saved; telling people about it must not be able to fail it.
    const alerts = Promise.all([
      mentionIds.length > 0
        ? notifyTaskChangeSafely(getEnv(c.env), {
            companyId,
            taskId,
            actorUserId: userId,
            kind: "mentioned",
            mentionedUserIds: mentionIds,
            commentBody: body.body,
          })
        : Promise.resolve(),
      notifyTaskChangeSafely(getEnv(c.env), {
        companyId,
        taskId,
        actorUserId: userId,
        kind: "comment",
        mentionedUserIds: mentionIds,
        commentBody: body.body,
      }),
    ]).then(() => undefined);
    const ctx = executionCtxOf(c);
    if (ctx) ctx.waitUntil(alerts);
    else await alerts;

    return c.json(await commentItem(db, companyId, rows[0]), 201);
  },
);

taskActivityRoutes.patch(
  "/tasks/:id/comments/:commentId",
  requireCapability("conversations.note"),
  async (c) => {
    const taskId = pathUuid(c, "id");
    const commentId = pathUuid(c, "commentId");
    const body = await parseJsonBody(c, commentSchema);
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const gate = await requireTask(c, db, taskId, "note");
    if (gate instanceof Response) return gate;
    const existing = await loadComment(db, companyId, taskId, commentId);
    if (!existing) return errorResponse(c, "not_found", "No such comment.");
    if (existing.author_user_id !== c.get("userId")) {
      return errorResponse(c, "forbidden", "Only the author can edit a comment.", { key: "apiRefusals.commentAuthorOnlyEdit" });
    }

    const rows = unwrap<
      {
        id: string;
        author_user_id: string;
        body: string;
        created_at: string;
        edited_at: string | null;
      }[]
    >(
      await db
        .from("task_comments")
        .update({ body: body.body, edited_at: new Date().toISOString() })
        .eq("company_id", companyId)
        .eq("task_id", taskId)
        .eq("id", commentId)
        .is("deleted_at", null)
        .select(COMMENT_COLUMNS),
      "task comment update",
    );
    if (!rows[0]) return errorResponse(c, "not_found", "No such comment.");
    await syncReferences(c, db, {
      sourceKind: "task_comment",
      sourceId: commentId,
      text: body.body,
    });
    return c.json(await commentItem(db, companyId, rows[0]));
  },
);

taskActivityRoutes.delete(
  "/tasks/:id/comments/:commentId",
  requireCapability("conversations.note"),
  async (c) => {
    const taskId = pathUuid(c, "id");
    const commentId = pathUuid(c, "commentId");
    const companyId = c.get("companyId");
    const role = c.get("role");
    const db = getDb(getEnv(c.env));

    const gate = await requireTask(c, db, taskId, "note");
    if (gate instanceof Response) return gate;
    const existing = await loadComment(db, companyId, taskId, commentId);
    if (!existing) return errorResponse(c, "not_found", "No such comment.");
    const privileged = role === "owner" || role === "admin";
    if (!privileged && existing.author_user_id !== c.get("userId")) {
      return errorResponse(
        c,
        "forbidden",
        "Only the author, or an owner or admin, can delete a comment.",
        { key: "apiRefusals.commentAuthorOnlyDelete" },
      );
    }
    const refused = await requireProofForMany(c, 1);
    if (refused) return refused;

    const now = new Date().toISOString();
    const gone = unwrap<{ id: string }[]>(
      await db
        .from("task_comments")
        .update({ deleted_at: now })
        .eq("company_id", companyId)
        .eq("task_id", taskId)
        .eq("id", commentId)
        .is("deleted_at", null)
        .select("id"),
      "task comment delete",
    );
    if (!gone[0]) return errorResponse(c, "not_found", "No such comment.");
    // Its files go with it; the storage sweep removes the objects later.
    unwrap<{ id: string }[]>(
      await db
        .from("attachments")
        .update({ deleted_at: now })
        .eq("company_id", companyId)
        .eq("owner_type", "task_comment")
        .eq("owner_id", commentId)
        .is("deleted_at", null)
        .select("id"),
      "task comment files delete",
    );
    return c.body(null, 204);
  },
);

async function setSubscription(
  c: Context<AppEnv>,
  subscribed: boolean,
): Promise<Response> {
  const taskId = pathUuid(c, "id");
  const companyId = c.get("companyId");
  const db = getDb(getEnv(c.env));

  const gate = await requireTask(c, db, taskId, "read");
  if (gate instanceof Response) return gate;

  const { error } = subscribed
    ? await db.rpc("task_subscribe", {
        p_company_id: companyId,
        p_task_id: taskId,
        p_user_id: c.get("userId"),
        p_reason: "manual",
        p_resubscribe: true,
      })
    : await db.rpc("task_unsubscribe", {
        p_company_id: companyId,
        p_task_id: taskId,
        p_user_id: c.get("userId"),
      });
  if (error) {
    throw new Error(
      `${subscribed ? "task_subscribe" : "task_unsubscribe"} failed: ${error.message}`,
    );
  }
  return c.json({ subscribed });
}

taskActivityRoutes.post(
  "/tasks/:id/subscription",
  requireCapability("conversations.read"),
  (c) => setSubscription(c, true),
);

taskActivityRoutes.delete(
  "/tasks/:id/subscription",
  requireCapability("conversations.read"),
  (c) => setSubscription(c, false),
);
