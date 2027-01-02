/**
 * "For You" home read-model (D23, HOME-AND-VIEWS.md) — the crew member's focus
 * queue. Mounted at /v1; any active member.
 *
 *   GET /v1/for-you  → a WORKING QUEUE ("what do I do next?"), not a
 *        notification log. One object with urgency-sorted, bounded
 *        sections, all DERIVED over existing tables (conversations,
 *        conversation_reads, tasks, messages) via the api_for_you RPC:
 *
 *          waiting_on_you  conversations assigned to me that need an answer:
 *                          unread, the customer spoke last, or a teammate's
 *                          task is late. Late task first, then unread.
 *          my_tasks        my live OPEN tasks (completion derived from the
 *                          joined messages.done_at, D17), soonest first. A
 *                          visit booked in Planner, mine or a teammate's, is
 *                          the task's date, then its due date.
 *          triage          unassigned conversations that need an answer, by
 *                          the same rule, + unassigned open tasks.
 *          covering        conversations of somebody who is off today that need an
 *                          answer, by the same rule, with that person's name (D350).
 *          unread          always []. Installed phone apps still read the key.
 *          disputes        card payments their bank took back that wait for an answer in
 *                          Stripe, for whoever can give it (D365)
 *          not_told        customers whose visit changed after they were told
 *                          about it, with the text nobody has sent (D317).
 *
 *        Company-scoped (§10) and user-scoped: the RPC takes an explicit
 *        p_company_id + p_user_id + the caller's lead flag (owner/admin). No
 *        cursor — each section is a small bounded card list (D23); the Worker
 *        injects the clock so "overdue" is testable.
 *
 *        Every conversation row carries `last_message`, the same preview the
 *        inbox list embeds, so a member can tell what somebody wants without
 *        opening the thread, and `missed_call` when a call nobody has returned
 *        is the last thing between them.
 */
import { roleHasCapability } from "@loonext/shared";
import { Hono } from "hono";
import { z } from "zod";

import { requireCapability } from "../auth/company";
import { resolveNumberAccess } from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { textOffers } from "../messaging/offers";
import type { StoredOffer } from "../messaging/offers";
import { parseWith, unwrap } from "./core/http";

export const forYouRoutes = new Hono<AppEnv>();

/**
 * Per-section cap. The focus queue shows the most-urgent handful, not a
 * paginated list (D23 "calm card list"); if a member has more than this in a
 * single section, the surplus lives in the full Inbox / /tasks views.
 */
const SECTION_LIMIT = 20;
const lineQuery = z.uuid().optional();

interface QueueRow {
  conversation_id: string;
}

interface Queue {
  follow_ups?: QueueRow[];
  waiting_on_you: QueueRow[];
  covering?: QueueRow[];
  unread: QueueRow[];
  triage: { conversations: QueueRow[] } | null;
}

interface NewestCall {
  direction: string;
  outcome: string | null;
  started_at: string;
}

interface CallRow {
  id: string;
  calls: NewestCall[];
  conversation_unread_basis: { customer_said_at: string | null; crew_said_at: string | null } | null;
}

/** The calls api_for_you counts: answered by the customer, or theirs whatever came of it. */
const COUNTED_CALLS =
  "and(direction.eq.inbound,outcome.in.(answered,missed,voicemail))," +
  "and(direction.eq.outbound,answered_by_user_id.not.is.null,or(outcome.eq.answered,forward_seconds.gte.10))";

/** A call from the customer that nobody took, with nothing said on either side since. */
function toMissedCall({ calls: [call], conversation_unread_basis: said }: CallRow) {
  if (call?.direction !== "inbound" || call.outcome === "answered") return null;
  const at = Date.parse(call.started_at);
  const since = [said?.customer_said_at, said?.crew_said_at].some((time) => time && Date.parse(time) > at);
  return since ? null : { at: call.started_at, voicemail: call.outcome === "voicemail" };
}

/** Adds the line the inbox shows for each row, and the call nobody returned. The queue has already dropped hidden numbers. */
async function withPreviews<T extends Queue>(
  db: ReturnType<typeof getDb>,
  companyId: string,
  userId: string,
  queue: T,
): Promise<T> {
  const sections = [
    queue.follow_ups ?? [],
    queue.waiting_on_you,
    queue.covering ?? [],
    queue.unread,
    queue.triage?.conversations ?? [],
  ];
  const ids = [...new Set(sections.flat().map((row) => row.conversation_id))];
  if (ids.length === 0) return queue;

  const [said, called] = await Promise.all([
    db.rpc("conversation_previews", { p_company: companyId, p_reader: userId, p_conversations: ids }),
    db
      .from("conversations")
      .select(
        "id,calls(direction,outcome,started_at),conversation_unread_basis(customer_said_at,crew_said_at)",
      )
      .eq("company_id", companyId)
      .in("id", ids)
      .is("calls.deleted_at", null)
      .or(COUNTED_CALLS, { referencedTable: "calls" })
      .order("started_at", { referencedTable: "calls", ascending: false })
      .limit(1, { referencedTable: "calls" }),
  ]);
  const previews = unwrap<{ conversation_id: string; last_message: unknown }[]>(said, "for-you previews");
  const messages = new Map(previews.map((row) => [row.conversation_id, row.last_message]));
  const rows = unwrap(called, "for-you calls") as unknown as CallRow[];
  const read = new Map(rows.map((row) => [row.id, row]));
  const add = <R extends QueueRow>(row: R) => {
    const found = read.get(row.conversation_id);
    return {
      ...row,
      last_message: messages.get(row.conversation_id) ?? null,
      missed_call: found ? toMissedCall(found) : null,
    };
  };
  return {
    ...queue,
    ...(queue.follow_ups ? { follow_ups: queue.follow_ups.map(add) } : {}),
    waiting_on_you: queue.waiting_on_you.map(add),
    ...(queue.covering ? { covering: queue.covering.map(add) } : {}),
    unread: queue.unread.map(add),
    triage: queue.triage
      ? { ...queue.triage, conversations: queue.triage.conversations.map(add) }
      : null,
  };
}

/** Soonest first: the money is gone if nobody answers in time. */
async function disputesToAnswer(db: ReturnType<typeof getDb>, companyId: string, hidden: string[] | null, lineId?: string) {
  let query = db
    .from("payment_requests")
    .select("conversation_id,amount_cents,currency,dispute_answer_by,contact:contacts!contact_id(id,name,phone_e164),conversations!inner(phone_number_id)")
    .eq("company_id", companyId)
    .eq("status", "paid")
    .gt("dispute_answer_by", new Date().toISOString())
    .is("conversations.deleted_at", null)
    .is("conversations.purged_at", null)
    .order("dispute_answer_by", { ascending: true })
    .limit(SECTION_LIMIT);
  if (lineId) query = query.eq("conversations.phone_number_id", lineId);
  if (hidden?.length) {
    query = query.or(`phone_number_id.is.null,phone_number_id.not.in.(${hidden.join(",")})`, { referencedTable: "conversations" });
  }
  const rows = unwrap<unknown>(await query, "disputes to answer") as {
    conversation_id: string;
    amount_cents: number;
    currency: string;
    dispute_answer_by: string;
    contact: { id: string; name: string | null; phone_e164: string } | null;
  }[];
  return rows.flatMap(({ conversation_id, amount_cents, currency, dispute_answer_by: answer_by, contact }) =>
    contact ? [{ conversation_id, amount_cents, currency, answer_by, contact }] : []);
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

  const [read, disputes, untold, crew] = await Promise.all([
    db.rpc(lineId ? "api_for_you_by_line" : "api_for_you", {
      p_company_id: c.get("companyId"),
      p_user_id: c.get("userId"),
      p_now: new Date().toISOString(),
      p_limit: SECTION_LIMIT,
      p_hidden_number_ids: access.hiddenNumberIds,
      ...(lineId ? { p_phone_number_id: lineId } : {}),
    }),
    roleHasCapability(role, "billing.manage") ? disputesToAnswer(db, c.get("companyId"), access.hiddenNumberIds, lineId) : [],
    db.rpc("customers_not_told", {
      p_company_id: c.get("companyId"),
      p_user_id: c.get("userId"),
      p_limit: SECTION_LIMIT,
    }),
    db
      .from("company_members")
      .select("user_id")
      .eq("company_id", c.get("companyId"))
      .is("deactivated_at", null)
      .limit(2),
  ]);
  const queue = unwrap<Queue>(read, "for-you read-model");
  // Whether nobody having a customer yet is worth saying: somebody alone has them all.
  const hasTeammates = unwrap<unknown[]>(crew, "for-you crew").length > 1;

  const notTold = unwrap<StoredOffer[]>(untold, "customers who weren't told")
    .filter((text) => !lineId || text.phone_number_id === lineId);

  const [previewed, not_told] = await Promise.all([
    withPreviews(db, c.get("companyId"), c.get("userId"), queue), textOffers(db, c.get("companyId"), notTold),
  ]);
  return c.json({ ...previewed, disputes, not_told, has_teammates: hasTeammates });
});
