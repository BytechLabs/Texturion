/**
 * "For You" home read-model (D23, HOME-AND-VIEWS.md) — the crew member's focus
 * queue. Mounted at /v1; any active member.
 *
 *   GET /v1/for-you  → a WORKING QUEUE ("what do I do next?"), not a
 *        notification log. One object with four urgency-sorted, bounded
 *        sections, all DERIVED over existing tables (conversations,
 *        conversation_reads, tasks, messages) via the api_for_you RPC:
 *
 *          waiting_on_you  conversations assigned to me, open|waiting, not
 *                          spam/closed; urgency-sorted (overdue-linked-task >
 *                          waiting > unread > new), most-recent activity next.
 *          my_tasks        my live OPEN tasks (completion derived from the
 *                          joined messages.done_at, D17); OVERDUE pinned first.
 *          unread          my conversations (assigned to me OR unassigned/open)
 *                          with unread inbound.
 *          triage          owner/admin ONLY — the "needs an owner" strip:
 *                          unassigned open conversations + unassigned open
 *                          tasks. null for a plain member (never leaked).
 *
 *        Company-scoped (§10) and user-scoped: the RPC takes an explicit
 *        p_company_id + p_user_id + the caller's lead flag (owner/admin). No
 *        cursor — each section is a small bounded card list (D23); the Worker
 *        injects the clock so "overdue" is testable.
 *
 *        Every conversation row carries `last_message`, the same preview the
 *        inbox list embeds, so a member can tell what somebody wants without
 *        opening the thread.
 */
import { Hono } from "hono";
import { z } from "zod";

import { mmsMediaKind } from "@loonext/shared";

import { requireCapability } from "../auth/company";
import { resolveNumberAccess } from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { parseWith, unwrap } from "./core/http";

export const forYouRoutes = new Hono<AppEnv>();

/**
 * Per-section cap. The focus queue shows the most-urgent handful, not a
 * paginated list (D23 "calm card list"); if a member has more than this in a
 * single section, the surplus lives in the full Inbox / /tasks views.
 */
const SECTION_LIMIT = 20;
const lineQuery = z.uuid().optional();

/** The inbox list's preview length (api_list_conversations). */
const PREVIEW_CHARS = 160;

/** Which kind names a mixed set of attachments, in the inbox list's order. */
const NAMED_KINDS = ["image", "audio", "video"] as const;

interface QueueRow {
  conversation_id: string;
}

interface Queue {
  follow_ups?: QueueRow[];
  waiting_on_you: QueueRow[];
  unread: QueueRow[];
  triage: { conversations: QueueRow[] } | null;
}

interface NewestMessage {
  id: string;
  direction: string;
  body: string;
  created_at: string;
  message_attachments: { content_type: string | null }[];
}

function toPreview(message: NewestMessage) {
  const kinds = message.message_attachments.map((a) => mmsMediaKind(a.content_type));
  return {
    id: message.id,
    direction: message.direction,
    body: message.body.slice(0, PREVIEW_CHARS),
    created_at: message.created_at,
    has_attachments: kinds.length > 0,
    attachment_count: kinds.length,
    attachment_kind:
      kinds.length === 0 ? null : (NAMED_KINDS.find((kind) => kinds.includes(kind)) ?? "file"),
  };
}

/** Adds each row's newest message. The queue has already dropped hidden numbers. */
async function withPreviews<T extends Queue>(
  db: ReturnType<typeof getDb>,
  companyId: string,
  queue: T,
): Promise<T> {
  const sections = [
    queue.follow_ups ?? [],
    queue.waiting_on_you,
    queue.unread,
    queue.triage?.conversations ?? [],
  ];
  const ids = [...new Set(sections.flat().map((row) => row.conversation_id))];
  if (ids.length === 0) return queue;

  const rows = unwrap<{ id: string; messages: NewestMessage[] }[]>(
    await db
      .from("conversations")
      .select("id,messages(id,direction,body,created_at,message_attachments(content_type))")
      .eq("company_id", companyId)
      .in("id", ids)
      .is("messages.deleted_at", null)
      .order("created_at", { referencedTable: "messages", ascending: false })
      .order("id", { referencedTable: "messages", ascending: false })
      .limit(1, { referencedTable: "messages" }),
    "for-you previews",
  );
  const newest = new Map(rows.map((row) => [row.id, row.messages[0]]));
  const add = <R extends QueueRow>(row: R) => {
    const message = newest.get(row.conversation_id);
    return { ...row, last_message: message ? toPreview(message) : null };
  };
  return {
    ...queue,
    ...(queue.follow_ups ? { follow_ups: queue.follow_ups.map(add) } : {}),
    waiting_on_you: queue.waiting_on_you.map(add),
    unread: queue.unread.map(add),
    triage: queue.triage
      ? { ...queue.triage, conversations: queue.triage.conversations.map(add) }
      : null,
  };
}

forYouRoutes.get("/for-you", requireCapability("conversations.read"), async (c) => {
  const lineId = parseWith(lineQuery, c.req.query("phone_number_id"));
  const db = getDb(getEnv(c.env));
  const role = c.get("role");
  // #416/D53 opened the unclaimed queue to everyone — a crew of 1-10 has no
  // dispatcher, and the notification about unclaimed work already went to all
  // of them. #454: the `p_is_lead` argument that gate used to read is no longer
  // sent. The 6-arg signature survives as a forwarding shim for one release
  // (see 20260730120000) because `supabase db push` runs BEFORE
  // `wrangler deploy`, so dropping it in the same release would 500 every
  // /v1/for-you for the length of the Worker deploy.

  // #106: a restricted member's queue must exclude hidden-number work (leads
  // resolve unrestricted → null → no filter).
  const access = await resolveNumberAccess(db, {
    companyId: c.get("companyId"),
    userId: c.get("userId"),
    role,
  });

  const queue = unwrap<Queue>(
    await db.rpc(lineId ? "api_for_you_by_line" : "api_for_you", {
      p_company_id: c.get("companyId"),
      p_user_id: c.get("userId"),
      p_now: new Date().toISOString(),
      p_limit: SECTION_LIMIT,
      p_hidden_number_ids: access.hiddenNumberIds,
      ...(lineId ? { p_phone_number_id: lineId } : {}),
    }),
    "for-you read-model",
  );

  return c.json(await withPreviews(db, c.get("companyId"), queue));
});
