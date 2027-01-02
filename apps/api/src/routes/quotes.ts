import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { canRemindAboutQuote, chosenQuoteWork, effectiveQuoteStatus, estimateSegments, highestQuotePrice, isQuoteOutstanding, lowestQuotePrice, QUOTE_OPTION_NAME_MAX, QUOTE_OPTIONS_MAX, QUOTE_STATUSES, quoteSms, roleHasCapability, stateMachines } from '@loonext/shared';
import type { MemberRole, QuoteOption, QuoteState } from '@loonext/shared';

import { getDb } from "../db";
import { getEnv } from "../env";
import { reportHandledFailure } from "../observability/capture";
import type { AppEnv } from "../context";
import { requireCapability } from "../auth/company";
import { loadConnectAccount } from "../billing/connect";
import {
  requireConversationAccess,
  resolveNumberAccess,
} from "../auth/number-access";
import { ApiError, errorResponse } from "../http/errors";
import { claimMessageRetry, dispatchOutbound, gateOutboundSend, runPreSendGates, STUCK_SEND_SECONDS } from "../messaging/send";
import { CARRIED_BY_EMBED, failedText, lastTextFailed } from "../messaging/failed-text";
import type { CarriedRow } from "../messaging/failed-text";
import { planQuoteReminders } from "../messaging/quote-reminder-plan";
import { loadQuoteSendView, mintQuoteText, textQuoteReminder } from "../messaging/quote-texts";
import type { MessageRow } from "../messaging/types";
import { startQuotedWork } from "../tasks/quoted-work";
import { isSettled, workToBill } from "../tasks/work-to-bill";
import { conversationForContact } from "./compose";
import { insertConversationEvents } from "./core/events";
import { parseJsonBody, pathUuid, unwrap } from "./core/http";
import { lastAskedFor, workspaceCurrency } from "./payments";

/**
 * #287 — quotes: the authenticated half.
 *
 * A quote is the answer to "how much", and until now it has been a paragraph
 * in a thread. These routes give it an object; the public half — the link the
 * customer opens and accepts without an account — lands on `public_links` and
 * is deliberately separate, because the two have completely different readers
 * and completely different authorization.
 *
 * # What is NOT here
 *
 * No line items, no tax, no invoice. The migration's header makes that case at
 * length: this is a doorway to an estimating package we should not build, and
 * the boundary is easier to hold in a schema than in a code review.
 *
 * # Why status is not writable directly
 *
 * There is no `PATCH /quotes/:id { status }`. Every status change is a named
 * action — send, accept, decline — because "what happened to this quote" is a
 * record somebody may later dispute, and a free-form status field lets a
 * client write `accepted` without anything having accepted it. The transitions
 * live in `packages/shared/src/quotes.ts` and the routes ask them.
 */

const QUOTE_COLUMNS =
  "id,conversation_id,contact_id,amount_cents,currency,description,options,chosen_option," +
  "status,expires_at,sent_at,viewed_at,decided_at,decided_by_name,decided_by_user_id,decline_reason,created_by,created_at,updated_at," +
  `sending_at,message_id,reminded_at,replaces_quote_id,auto_remind,next_reminder_at,settled_at,${CARRIED_BY_EMBED}`;

/** Who it is for, so a list of quotes reads as a list of people. */
const CONTACT_EMBED = "contact:contacts!contact_id(name,phone_e164)";

const SEND_LEASE_MS = 2 * 60_000;

/** A quote row as the wire carries it, plus the status a reader should see. */
interface QuoteRow extends QuoteState, CarriedRow {
  id: string;
  /*
   * #287: the four the SEND actually reads, named rather than left to the index
   * signature below. They were `unknown` while nothing composed a text; the
   * moment something did, an index signature is how a money amount reaches a
   * customer's SMS as `[object Object]`.
   */
  conversation_id: string;
  amount_cents: number;
  currency: string;
  description: string;
  options: QuoteOption[] | null;
  updated_at: string;
  sending_at: string | null;
  sent_at: string | null;
  viewed_at: string | null;
  reminded_at: string | null;
  replaces_quote_id: string | null;
  auto_remind: boolean;
  next_reminder_at: string | null;
  settled_at: string | null;
  message_id: string | null;
  decided_by_user_id: string | null;
  [key: string]: unknown;
}

/**
 * The stored row PLUS `effective_status`, which is what a client renders.
 *
 * Both, not one. `status` is what a person did and is what a transition is
 * checked against; `effective_status` folds in an expiry that nothing wrote.
 * A response that carried only the stored one would make every client derive
 * expiry itself, which is three implementations of a rule that has one home.
 */
function withEffectiveStatus(
  { sending_at, message_id, message, reminder_message_id, reminder, ...row }: QuoteRow,
  now: Date,
  role: MemberRole,
): Record<string, unknown> {
  const status = effectiveQuoteStatus(row, now);
  const actions = [...stateMachines.allowedActions(stateMachines.quoteMachine, status, role)];
  // Once they opened it, or its time ran out, what became of the text says nothing.
  const failed = status === "draft" || isQuoteOutstanding(row, now)
    ? lastTextFailed({ message_id, message: status === "viewed" ? null : message, reminder_message_id, reminder }, row.viewed_at)
    : null;
  // A draft on its way out. One whose text never arrived is still theirs to change or delete.
  const locked = status === "draft" && (sending_at !== null || (message_id !== null && failed === null));
  const offerExpired = Date.parse(row.expires_at) <= now.getTime();
  // Past the day only a yes that somebody here wrote down can be taken back.
  const reopens = !offerExpired || row.decided_by_user_id !== null;
  // A yes heard on the phone is taken back by whoever can record one. One the
  // customer gave themselves stays with those who run the business.
  if (canTakeBackYes(row, role) && !actions.includes("undo_acceptance")) actions.push("undo_acceptance");
  return {
    ...row,
    effective_status: status,
    // What was planned before they answered is no longer coming.
    next_reminder_at: isQuoteOutstanding(row, now) ? row.next_reminder_at : null,
    failed_text: failed,
    allowed_actions: actions.filter((action) =>
      !(locked && (action === "edit" || action === "delete")) &&
      !(offerExpired && action === "send") &&
      (action !== "undo_acceptance" || reopens) &&
      (action !== "remind" || canRemindAboutQuote(row, now))
    ),
  };
}

function canTakeBackYes(row: Pick<QuoteRow, "status" | "decided_by_user_id">, role: MemberRole): boolean {
  if (row.status !== "accepted") return false;
  return roleHasCapability(role, row.decided_by_user_id === null ? "settings.manage" : "conversations.send");
}

export const createSchema = z.object({
  conversation_id: z.uuid().optional(),
  /** Instead of a conversation: this customer's, started if they have none (D233). */
  contact_id: z.uuid().optional(),
  /*
   * NOT ACCEPTED from the client. A conversation threads by
   * contact-relationship (D7), so it already knows whose number this is —
   * reading it here is one less thing a caller can get wrong, and one less
   * prop to thread through a composer to satisfy a field the server can see.
   *
   * It is still stored on the quote rather than joined at read time: the row
   * records who the number belonged to WHEN THE MONEY WAS NAMED, and a
   * conversation can outlive a contact edit.
   */
  // Cents, and positive. A zero quote is not a quote and a negative one is a
  // refund, which is not this feature.
  amount_cents: z.number().int().positive().max(100_000_000),
  /*
   * OPTIONAL, and resolved from the workspace when absent. A crew member
   * naming a price should not be asked which currency they bill in — they bill
   * in one, it is on their invoices, and offering the choice invites a quote
   * denominated in a currency the business cannot take payment in. The
   * payment-request route already works this way.
   */
  currency: z.enum(["usd", "cad"]).optional(),
  description: z.string().trim().min(1).max(2000),
  /**
   * Two or three prices for the customer to pick from (D282). `amount_cents` is
   * then the lowest of them, whatever was sent.
   */
  options: z.array(z.object({
    name: z.string().trim().min(1).max(QUOTE_OPTION_NAME_MAX),
    amount_cents: z.number().int().positive().max(100_000_000),
  }).strict()).min(2).max(QUOTE_OPTIONS_MAX).nullable().optional(),
  /** ISO 8601. Required: a quote with no expiry binds the business forever. */
  expires_at: z.iso.datetime(),
  /** The quote this one stands in for, withdrawn once this one is sent (D223). */
  replaces_quote_id: z.uuid().optional(),
  /** Remind the customer by itself while they haven't answered (D290). */
  auto_remind: z.boolean().optional(),
});

export const editDraftSchema = createSchema.omit({ conversation_id: true, contact_id: true, replaces_quote_id: true }).partial().strict();
/** Which price they said yes to, counted from 0. Only a quote with several asks. */
export const acceptSchema = z.object({ option: z.number().int().min(0).max(QUOTE_OPTIONS_MAX - 1).optional() });
export const remindersSchema = z.object({ on: z.boolean() });
export const settledSchema = z.object({ settled: z.boolean() });
export const declineSchema = z.object({ reason: z.string().trim().min(1).max(500) });

/** The columns the prices are kept in. */
function pricesOf(options: QuoteOption[] | null | undefined, amountCents: number | undefined) {
  return options
    ? { options, amount_cents: lowestQuotePrice(options) }
    : { options: null, ...(amountCents === undefined ? {} : { amount_cents: amountCents }) };
}

/**
 * Release a send's claim after a send that did not happen. The quote stays a
 * draft throughout, so there is nothing to undo but the lease.
 *
 * Best-effort and deliberately quiet: the caller is already throwing the real
 * reason, and a failure to tidy up must not replace it with a worse message.
 * Losing this only delays a retry until the lease runs out.
 */
async function releaseSend(db: ReturnType<typeof getDb>, companyId: string, id: string) {
  const { error } = await db
    .from("quotes")
    .update({ sending_at: null })
    .eq("company_id", companyId)
    .eq("id", id)
    .eq("status", "draft");
  if (error) console.error(`quote send release failed: ${error.message}`);
}

/**
 * The task each accepted quote became, and how far it is, so the quote can
 * offer to book it or to ask for its money. A quote with no task has neither.
 */
async function acceptedWork(
  db: ReturnType<typeof getDb>,
  companyId: string,
  rows: QuoteRow[],
): Promise<Map<string, { task: { id: string; booked: boolean; done: boolean }; doneAt: string | null }>> {
  const messageIds = rows.flatMap((row) => (row.status === "accepted" ? row.message_id ?? [] : []));
  if (messageIds.length === 0) return new Map();
  const tasks = unwrap<{
    id: string;
    message_id: string;
    due_on: string | null;
    done_state: string | null;
    task_schedule_blocks: { id: string }[];
  }[]>(
    await db
      .from("tasks")
      .select("id,message_id,due_on,done_state:task_done_at,task_schedule_blocks(id)")
      .eq("company_id", companyId)
      .in("message_id", messageIds)
      .is("deleted_at", null)
      .is("purged_at", null)
      .order("created_at", { ascending: false }),
    "accepted quote tasks",
  );
  return new Map(tasks.map(({ id, message_id, due_on, done_state: doneAt, task_schedule_blocks: days }) => [message_id, {
    task: { id, booked: due_on !== null || doneAt !== null || days.length > 0, done: doneAt !== null },
    doneAt,
  }]));
}

export const quotesRoutes = new Hono<AppEnv>();

function quoteAlreadyAccepted(c: Context<AppEnv>) {
  return errorResponse(c, "conflict", "The customer just accepted the earlier quote.", {
    key: "apiRefusals.quoteAlreadyAccepted",
  });
}

async function requireQuoteTextAccess(c: Context<AppEnv>) {
  const id = pathUuid(c, "id");
  const companyId = c.get("companyId");
  const db = getDb(getEnv(c.env));
  const [quote] = unwrap<Pick<QuoteRow, "id" | "conversation_id" | "message_id" | "description" | "options" | "status" | "decided_by_user_id">[]>(
    await db.from("quotes").select("id,conversation_id,message_id,description,options,status,decided_by_user_id")
      .eq("company_id", companyId).eq("id", id).limit(1),
    "quote lookup",
  );
  if (!quote) {
    throw new ApiError("not_found", "No such quote.", { key: "apiRefusals.quoteNotFound" });
  }
  await requireConversationAccess(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
    conversationId: quote.conversation_id,
    need: "text",
  });
  return { db, companyId, id, quote };
}

/** The text that carried a quote and never arrived. */
async function lostTextOf(db: ReturnType<typeof getDb>, companyId: string, id: string) {
  const [quote] = unwrap<unknown>(
    await db.from("quotes").select(QUOTE_COLUMNS).eq("company_id", companyId).eq("id", id).limit(1),
    "quote draft lookup",
  ) as QuoteRow[];
  return quote ? failedText(quote.message_id, quote.message) : null;
}

/**
 * A quote that was changed or deleted has nothing to do any more with the text
 * that never arrived: its link opens nothing, and the quote goes out in a new text.
 */
async function letGoOfLostText(db: ReturnType<typeof getDb>, companyId: string, id: string, messageId: string) {
  unwrap(
    await db.from("public_links").update({ revoked_at: new Date().toISOString(), revoke_reason: "quote changed" })
      .eq("company_id", companyId).eq("subject_type", "quote").eq("subject_id", id).is("revoked_at", null).select("id"),
    "lost quote links",
  );
  unwrap(
    await db.from("messages").update({ idempotency_key: null })
      .eq("company_id", companyId).eq("id", messageId).eq("status", "failed").select("id"),
    "lost quote text",
  );
}

quotesRoutes.patch("/quotes/:id", requireCapability("conversations.send"), async (c) => {
  const { db, companyId, id } = await requireQuoteTextAccess(c);
  const changes = await parseJsonBody(c, editDraftSchema);
  // An app that knows one price only writes one, and the others would no longer add up.
  const priced = changes.options || changes.amount_cents !== undefined
    ? { ...changes, ...pricesOf(changes.options, changes.amount_cents) }
    : changes;
  const now = new Date();
  if (changes.expires_at && Date.parse(changes.expires_at) <= now.getTime()) {
    return errorResponse(c, "validation_failed", "Choose a future expiry for this quote.", {
      key: "apiRefusals.quoteExpiryFuture",
    });
  }

  const lost = await lostTextOf(db, companyId, id);
  const unsent = db.from("quotes").update({ ...priced, message_id: null, updated_at: now.toISOString() })
    .eq("company_id", companyId).eq("id", id).eq("status", "draft").is("sending_at", null);
  const [updated] = unwrap<unknown>(
    await (lost ? unsent.eq("message_id", lost.message_id) : unsent.is("message_id", null)).select(QUOTE_COLUMNS),
    "quote draft update",
  ) as QuoteRow[];
  if (!updated) {
    return errorResponse(c, "conflict", "This quote draft can no longer be changed.", {
      key: "apiRefusals.quoteDraftLocked",
    });
  }
  if (lost) await letGoOfLostText(db, companyId, id, lost.message_id);
  return c.json(withEffectiveStatus(updated, now, c.get("role")));
});

quotesRoutes.delete("/quotes/:id", requireCapability("conversations.send"), async (c) => {
  const { db, companyId, id } = await requireQuoteTextAccess(c);
  const lost = await lostTextOf(db, companyId, id);
  const unsent = db.from("quotes").delete()
    .eq("company_id", companyId).eq("id", id).eq("status", "draft").is("sending_at", null);
  const [deleted] = unwrap<{ id: string }[]>(
    await (lost ? unsent.eq("message_id", lost.message_id) : unsent.is("message_id", null)).select("id"),
    "quote draft delete",
  );
  if (!deleted) {
    return errorResponse(c, "conflict", "This quote draft can no longer be changed.", {
      key: "apiRefusals.quoteDraftLocked",
    });
  }
  if (lost) await letGoOfLostText(db, companyId, id, lost.message_id);
  return c.json({ deleted: true });
});

quotesRoutes.post("/quotes/:id/withdraw", requireCapability("conversations.send"), async (c) => {
  const { db, companyId, id } = await requireQuoteTextAccess(c);
  const withdrawn = unwrap<boolean>(await db.rpc("api_withdraw_quote", {
    p_company_id: companyId,
    p_quote_id: id,
    p_actor: c.get("userId"),
  }), "quote withdrawal");
  if (!withdrawn) {
    return errorResponse(c, "conflict", "This quote can no longer be withdrawn.", {
      key: "apiRefusals.quoteWithdrawalUnavailable",
    });
  }
  return c.json({ withdrawn: true });
});

quotesRoutes.post("/quotes/:id/decline", requireCapability("conversations.send"), async (c) => {
  const { db, companyId, id } = await requireQuoteTextAccess(c);
  const { reason } = await parseJsonBody(c, declineSchema);
  const declined = unwrap<boolean>(await db.rpc("api_record_quote_decision", {
    p_company_id: companyId,
    p_quote_id: id,
    p_decision: "declined",
    p_actor: c.get("userId"),
    p_link_id: null,
    p_name: null,
    p_reason: reason,
    p_country: null,
  }), "quote decline");
  if (!declined) {
    return errorResponse(c, "conflict", "This quote can no longer be declined.", {
      key: "apiRefusals.quoteDeclineUnavailable",
    });
  }
  return c.json({ declined: true });
});

/** The customer said yes on the phone, so there is no link to say it from. */
quotesRoutes.post("/quotes/:id/accept", requireCapability("conversations.send"), async (c) => {
  const { db, companyId, id, quote } = await requireQuoteTextAccess(c);
  // Apps from before D282 send no body.
  const { option } = acceptSchema.catch({}).parse(await c.req.json().catch(() => ({})));
  const chosen = option === undefined ? undefined : quote.options?.[option];
  if (quote.options && !chosen) {
    return errorResponse(c, "validation_failed", "Choose which price they said yes to.", {
      key: "apiRefusals.quotePriceNeeded",
    });
  }
  const userId = c.get("userId");
  const accepted = unwrap<boolean>(await db.rpc("api_record_quote_decision", {
    p_company_id: companyId,
    p_quote_id: id,
    p_decision: "accepted",
    p_actor: userId,
    p_link_id: null,
    p_name: null,
    p_reason: null,
    p_country: null,
    p_option: chosen ? option : null,
  }), "quote yes on the phone");
  if (!accepted) {
    return errorResponse(c, "conflict", "This quote can no longer be accepted.", {
      key: "apiRefusals.quoteAcceptUnavailable",
    });
  }
  await startQuotedWork(c, {
    companyId,
    actorId: userId,
    quote: chosen ? { ...quote, description: chosenQuoteWork(quote.description, chosen) } : quote,
  });
  return c.json({ accepted: true });
});

quotesRoutes.post("/quotes/:id/undo-acceptance", requireCapability("conversations.send"), async (c) => {
  const { db, companyId, id, quote } = await requireQuoteTextAccess(c);
  if (quote.status === "accepted" && !canTakeBackYes(quote, c.get("role"))) {
    return errorResponse(c, "forbidden", "Insufficient role for this action.");
  }
  const reopened = unwrap<boolean>(await db.rpc("api_undo_quote_acceptance", {
    p_company_id: companyId,
    p_quote_id: id,
    p_actor: c.get("userId"),
  }), "reopen accepted quote");
  if (!reopened) {
    return errorResponse(c, "conflict", "This quote can no longer be reopened.", {
      key: "apiRefusals.quoteUndoUnavailable",
    });
  }
  return c.json({ reopened: true });
});

/**
 * The outstanding queue, and the rest on request.
 *
 * `?status=outstanding` is the one the owner opens every morning: money asked
 * for, not yet answered, and with no reminder still to go out by itself. Filter by status and expiry before counting or
 * taking the oldest rows.
 */
quotesRoutes.get("/quotes", requireCapability("conversations.read"), async (c) => {
  const db = getDb(getEnv(c.env));
  const status = c.req.query("status");
  const outstanding = status === "outstanding";
  if (status !== undefined && status !== "outstanding" && !QUOTE_STATUSES.includes(status as never)) {
    return errorResponse(c, "validation_failed", `unknown status filter: ${status}`);
  }

  /*
   * Scoped to one thread when asked. Found while building the composer
   * strip: without this the client would fetch the workspace's quotes and
   * filter locally, which breaks against the 500-row cap the moment a busy
   * workspace has more quotes than one thread's worth.
   */
  const conversationId = c.req.query("conversation_id");

  /*
   * #106 — a member denied a phone line must not read the quotes on it.
   *
   * A quote carries the amount, the free-text scope and the conversation id of
   * work on a line this member's inbox already refuses to show them. Without
   * this the list handed over the whole workspace's prices, and — worse — the
   * conversation ids needed to then send a quote FROM the denied line.
   *
   * Filtered through `conversations`, because a quote has no phone_number_id
   * of its own; the thread it belongs to has one. The #368 roster only knows
   * about RPCs taking `p_hidden_number_ids`, which is why a plain `.from()`
   * read like this one was invisible to it.
   */
  const access = await resolveNumberAccess(db, {
    companyId: c.get("companyId"),
    userId: c.get("userId"),
    role: c.get("role"),
  });

  const now = new Date();
  let query = db
    .from("quotes")
    .select(`${QUOTE_COLUMNS},${CONTACT_EMBED},conversations!inner(phone_number_id)`, outstanding ? { count: "exact" } : undefined)
    .eq("company_id", c.get("companyId"))
    .is("conversations.deleted_at", null)
    .is("conversations.purged_at", null);
  if (conversationId) query = query.eq("conversation_id", conversationId);
  if (access.hiddenNumberIds !== null && access.hiddenNumberIds.length > 0) {
    // A thread with no number is not on a denied one, so it stays visible —
    // the same rule `levelFor` applies, kept in step by construction.
    query = query.or(
      `phone_number_id.is.null,phone_number_id.not.in.(${access.hiddenNumberIds.join(",")})`,
      { referencedTable: "conversations" },
    );
  }

  query = outstanding
    ? query.in("status", ["sent", "viewed"]).gt("expires_at", now.toISOString())
      .is("next_reminder_at", null)
      .order("sent_at", { ascending: true, nullsFirst: false }).order("id")
    : query.order("created_at", { ascending: false });
  const result = await query.limit(500);
  const rows = unwrap<unknown>(result, "quotes list") as QuoteRow[];

  // A quote that another one took over is history, not something to act on.
  const replaced = new Set(rows.flatMap((row) => (row.sent_at ? row.replaces_quote_id ?? [] : [])));
  const filtered = rows.filter((row: QuoteRow) => {
    if (replaced.has(row.id)) return false;
    if (status === undefined) return true;
    if (status === "outstanding") return isQuoteOutstanding(row, now);
    return effectiveQuoteStatus(row, now) === status;
  });

  const work = await acceptedWork(db, c.get("companyId"), filtered);
  const toBill = new Map([...work.values()].some(({ task }) => task.done)
    ? (await workToBill(db, c.get("companyId"), { conversationId })).map((one) => [one.quote_id, one.amount_cents])
    : []);
  const asked = await lastAskedFor(db, c.get("companyId"), filtered.flatMap((row) => (row.settled_at ? row.id : [])));
  return c.json({
    data: filtered.map((row: QuoteRow) => {
      const { task = null, doneAt = null } = work.get(row.message_id ?? "") ?? {};
      return {
        ...withEffectiveStatus(row, now, c.get("role")),
        task,
        to_bill_cents: toBill.get(row.id) ?? null,
        settled: isSettled(row.settled_at, doneAt, asked.get(row.id)),
      };
    }),
    ...(outstanding ? { total: result.count ?? filtered.length } : {}),
    next_cursor: null,
  });
});

/** Whether the last quote reminded by itself, so the next one starts the same way: this member's own first. */
quotesRoutes.get("/quotes/last-choice", requireCapability("conversations.send"), async (c) => {
  const db = getDb(getEnv(c.env));
  const last = () => db.from("quotes").select("auto_remind")
    .eq("company_id", c.get("companyId")).not("sent_at", "is", null)
    .order("sent_at", { ascending: false }).limit(1);
  const mine = unwrap<{ auto_remind: boolean }[]>(await last().eq("created_by", c.get("userId")), "own last quote");
  const [choice] = mine.length > 0 ? mine : unwrap<{ auto_remind: boolean }[]>(await last(), "last quote");
  return c.json({ auto_remind: choice?.auto_remind ?? false });
});

quotesRoutes.get("/quotes/:id", requireCapability("conversations.read"), async (c) => {
  const id = pathUuid(c, "id");
  const db = getDb(getEnv(c.env));
  const rows = unwrap<unknown>(
    await db
      .from("quotes")
      .select(`${QUOTE_COLUMNS},conversations!inner()`)
      .eq("company_id", c.get("companyId"))
      .eq("id", id)
      .is("conversations.deleted_at", null)
      .is("conversations.purged_at", null)
      .limit(1),
    "quote read",
  ) as QuoteRow[];
  /*
   * #106 — checked AFTER the row is found, because the check needs the
   * conversation the quote hangs off. Both failures answer "No such
   * conversation", so a denied member cannot tell a quote they may not see
   * from one that does not exist.
   */
  if (rows[0]) {
    await requireConversationAccess(db, {
      companyId: c.get("companyId"),
      userId: c.get("userId"),
      role: c.get("role"),
      conversationId: rows[0].conversation_id,
      need: "read",
    });
  }
  const [row] = rows;
  if (!row) return errorResponse(c, "not_found", "no such quote");
  return c.json(withEffectiveStatus(row, new Date(), c.get("role")));
});

/** A new quote belongs to one conversation or to one customer, never both. */
export const createForOneSchema = createSchema.refine(
  (value) => (value.conversation_id === undefined) !== (value.contact_id === undefined),
  { error: "Provide exactly one of conversation_id or contact_id." },
);

/**
 * Write one. `conversations.send` rather than `.note`: naming a price is
 * speaking for the business, which is the same authority as sending a text.
 *
 * Created as a DRAFT always. Sending is its own action, because the moment an
 * offer becomes an offer is a fact worth recording separately from the moment
 * somebody typed it.
 */
quotesRoutes.post("/quotes", requireCapability("conversations.send"), async (c) => {
  const body = await parseJsonBody(c, createForOneSchema);
  const companyId = c.get("companyId");
  const db = getDb(getEnv(c.env));

  // An expiry in the past is a quote that is dead on arrival. Refused here
  // rather than stored, because the alternative is a row that every reader
  // has to explain.
  if (Date.parse(body.expires_at) <= Date.now()) {
    return errorResponse(c, "validation_failed", "expires_at is already in the past");
  }

  const conversationId = body.conversation_id ?? await conversationForContact(c, body.contact_id ?? "");

  /*
   * The conversation and the contact are verified to belong to THIS workspace
   * before anything is written. The columns are foreign keys, so the database
   * would refuse a row pointing at a table that does not hold them — but it
   * would happily accept one pointing at ANOTHER company's conversation,
   * because the constraint knows nothing about tenancy. That is the #347 rule:
   * the API scopes every query, and the database is not a second opinion.
   */
  const conversations = unwrap<{ id: string; contact_id: string | null }[]>(
    await db
      .from("conversations")
      .select("id,contact_id")
      .eq("company_id", companyId)
      .eq("id", conversationId)
      .limit(1),
    "quote conversation check",
  );
  const [conversation] = conversations;
  if (!conversation) {
    return errorResponse(c, "not_found", "no such conversation");
  }
  /*
   * #106 — a quote is a draft of a text, so drafting one on a thread this
   * member cannot see is the first half of sending from a line they are
   * denied. 'read' rather than 'text': the draft itself reaches nobody, and
   * the send below asks for the level that does.
   */
  await requireConversationAccess(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
    conversationId: conversation.id,
    need: "read",
  });
  if (!conversation.contact_id) {
    // A thread with no contact has nobody to quote. Rare, and refused here
    // rather than written as a row with a dangling reference.
    return errorResponse(
      c,
      "conflict",
      "this conversation has no contact to quote",
    );
  }

  if (body.replaces_quote_id) {
    const [replaced] = unwrap<{ status: string }[]>(
      await db.from("quotes").select("status")
        .eq("company_id", companyId).eq("conversation_id", conversationId)
        .eq("id", body.replaces_quote_id).limit(1),
      "replaced quote lookup",
    );
    if (!replaced) {
      return errorResponse(c, "not_found", "No such quote.", { key: "apiRefusals.quoteNotFound" });
    }
    if (replaced.status === "accepted") return quoteAlreadyAccepted(c);
  }

  // What they are paid in, not what they pay us in: an accepted quote becomes a payment.
  const currency = body.currency ?? await workspaceCurrency(db, companyId, await loadConnectAccount(db, companyId));

  const rows = unwrap<QuoteRow[]>(
    await db
      .from("quotes")
      .insert({
        company_id: companyId,
        conversation_id: conversationId,
        contact_id: conversation.contact_id,
        ...pricesOf(body.options, body.amount_cents),
        currency,
        description: body.description,
        status: "draft",
        expires_at: body.expires_at,
        created_by: c.get("userId"),
        auto_remind: body.auto_remind ?? false,
        ...(body.replaces_quote_id ? { replaces_quote_id: body.replaces_quote_id } : {}),
      })
      .select(QUOTE_COLUMNS),
    "quote create",
  );

  return c.json(withEffectiveStatus(rows[0], new Date(), c.get("role")), 201);
});

/**
 * Send it: the moment a draft becomes an offer.
 *
 * Only carrier dispatch receives the live view URL. The customer page uses it
 * to get separate, single-use accept and decline credentials. All share the
 * quote's expiry.
 */
quotesRoutes.post(
  "/quotes/:id/send",
  requireCapability("conversations.send"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const env = getEnv(c.env);
    const db = getDb(env);

    const [row] = unwrap<unknown>(
      await db
        .from("quotes")
        .select(QUOTE_COLUMNS)
        .eq("company_id", companyId)
        .eq("id", id)
        .limit(1),
      "quote send lookup",
    ) as QuoteRow[];
    if (!row) return errorResponse(c, "not_found", "no such quote");
    /*
     * #106 — this puts a text on the carrier from the conversation's number,
     * so it needs the same 'text' level any other send does. payments.ts:363
     * has asked for it on the identical act since it shipped; entering one rung
     * lower at gateOutboundSend meant this path skipped it entirely, and a
     * note-only member — the preset documented as 'no outbound texts' — could
     * send from a line they hold no text right on.
     */
    await requireConversationAccess(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      conversationId: row.conversation_id,
      need: "text",
    });

    // The transition is ASKED, not assumed. Sending an accepted quote would
    // reopen a settled price; sending an expired one would offer a price the
    // business has already withdrawn. Checked against the EFFECTIVE status,
    // because nothing writes the expired one.
    const current = effectiveQuoteStatus(row, new Date());
    // #722: the shared machine says which states a quote may be sent from.
    if (!stateMachines.allowedActions(stateMachines.quoteMachine, current, c.get("role")).includes("send")) {
      return errorResponse(c, "conflict", `a quote that is ${current} cannot be sent`);
    }

    /*
     * The thread this is going into, and the number it goes out from. Read
     * BEFORE anything is minted: a quote that cannot be sent must not leave a
     * live accept link behind, and the cheapest refusals come first.
     */
    const { view, fromNumber } = await loadQuoteSendView(db, companyId, row.conversation_id);

    // The customer may have said yes to the earlier price while this one was being written.
    if (row.replaces_quote_id) {
      const [replaced] = unwrap<{ status: string }[]>(
        await db.from("quotes").select("status")
          .eq("company_id", companyId).eq("id", row.replaces_quote_id).limit(1),
        "replaced quote lookup",
      );
      if (replaced?.status === "accepted") return quoteAlreadyAccepted(c);
    }

    /*
     * EVERY OUTBOUND GATE, and this is the line that matters most in the whole
     * handler. `runPreSendGates` is where the opt-out check lives, and an
     * opt-out can only be lifted by the customer — a quote is a text to a
     * customer like any other, and a feature that sends around that rule is the
     * one that gets the number blocked.
     *
     * Before minting, for the reason the payment ask states: an opted-out
     * contact or a suspended workspace must never leave a live link behind.
     */
    const clearance = await runPreSendGates(env, companyId, view.contact_phone_e164);

    // #722: claim the draft with a lease, guarded in the WHERE clause rather
    // than trusting the read above: two people pressing send is two requests,
    // and only one may send. The quote stays a draft until the text has gone,
    // so a failed send has no status to undo.
    const now = new Date();
    if (Date.parse(row.expires_at) <= now.getTime()) {
      return errorResponse(c, "conflict", "Choose a future expiry for this quote.", {
        key: "apiRefusals.quoteExpiryFuture",
      });
    }
    const claimed = unwrap<{ id: string }[]>(
      await db
        .from("quotes")
        .update({ sending_at: now.toISOString() })
        .eq("company_id", companyId)
        .eq("id", id)
        .eq("status", "draft")
        .eq("updated_at", row.updated_at)
        .or(
          `sending_at.is.null,sending_at.lt.${new Date(now.getTime() - SEND_LEASE_MS).toISOString()}`,
        )
        .select("id"),
      "quote send claim",
    );
    if (claimed.length === 0) {
      return errorResponse(c, "conflict", "quote is no longer a draft");
    }

    const text = await mintQuoteText(
      db,
      { appOrigin: env.APP_ORIGIN, companyId, actorUserId: c.get("userId"), row, view },
      quoteSms,
    ).catch(async (error: unknown) => {
      await releaseSend(db, companyId, id);
      throw error;
    });

    /*
     * FROM HERE THE DRAFT IS CLAIMED, so every failure below releases it. The
     * claim comes FIRST on purpose: it is what makes two taps send one text,
     * and checking after the send would be a check-then-act with a carrier
     * call inside the race. An opted-out contact once left a quote claiming it
     * had been sent with no text anywhere; a quote now says `sent` only after
     * the text has gone.
     */
    let gated;
    try {
      gated = await gateOutboundSend(db, {
      env,
      companyId,
      conversationId: row.conversation_id,
      senderUserId: c.get("userId"),
      body: text,
      /*
       * THE QUOTE ID IS THE KEY, and it is exactly right rather than
       * convenient: one quote sends one text, ever. The `status = draft` guard
       * in the update above already refuses a second send, so a retry that
       * reaches here is the same intent — and a fresh key on a retry would text
       * the customer the same price twice.
       */
      idempotencyKey: id,
      // The same estimator every other send bills against — a URL makes this
      // reliably multi-segment and it is metered as what it is.
        segmentsEstimate: estimateSegments(text).segments,
      });
    } catch (error) {
      await releaseSend(db, companyId, id);
      throw error;
    }
    let { message } = gated;
    // The same quote after a text that failed: that text goes out again, rather than a second one.
    if (gated.existing && message.status === "failed") {
      message = await claimMessageRetry(db, {
        companyId,
        messageId: message.id,
        stuckAfterSeconds: STUCK_SEND_SECONDS,
      }).catch(async (error: unknown) => {
        await releaseSend(db, companyId, id);
        throw error;
      });
    }

    // The receipt: WHICH text carried this quote. #287 opens with "nobody can
    // answer what did we quote", and the answer is the message, not the row.
    await db
      .from("quotes")
      .update({ message_id: message.id, updated_at: new Date().toISOString() })
      .eq("company_id", companyId)
      .eq("id", id);

    try {
      const dispatched = await dispatchOutbound(env, db, message, {
        from: fromNumber,
        to: view.contact_phone_e164,
        text,
        mediaUrls: [],
        clearance,
      });
      if (!dispatched.telnyx_message_id) {
        await releaseSend(db, companyId, id);
        return errorResponse(c, "conflict", "The quote text failed. Retry it in the conversation.", {
          key: "apiRefusals.quoteTextRetry",
        });
      }
    } catch (error) {
      // The message row survives — the outbox owns retrying a carrier that was
      // briefly unreachable, and deleting it would lose the text. What must not
      // survive is a QUOTE that says it went out when the carrier refused it
      // outright.
      await releaseSend(db, companyId, id);
      throw error;
    }

    const sent = unwrap<QuoteRow[]>(
      await db
        .from("quotes")
        .update({ status: "sent", sent_at: new Date().toISOString(), sending_at: null })
        .eq("company_id", companyId)
        .eq("id", id)
        .eq("status", "draft")
        .select(QUOTE_COLUMNS),
      "quote send",
    );
    if (sent.length === 0) {
      return errorResponse(c, "conflict", "quote is no longer a draft");
    }

    await insertConversationEvents(db, [
      {
        company_id: companyId,
        conversation_id: row.conversation_id,
        actor_user_id: c.get("userId") ?? null,
        type: "quote_sent",
        payload: {
          quote_id: id,
          amount_cents: row.amount_cents,
          currency: row.currency,
          description: row.description,
          ...(row.options ? { highest_cents: highestQuotePrice(row.options) } : {}),
        },
      },
    ]).catch((error: unknown) => {
      void reportHandledFailure(env, "quote-sent-event", error, {
        ids: { quoteId: row.id },
      });
    });

    const nextReminderAt = await planQuoteReminders(db, companyId, id).catch((error: unknown) => {
      void reportHandledFailure(env, "quote-reminder-plan", error, { ids: { quoteId: id } });
      return null;
    });

    return c.json({
      ...withEffectiveStatus({ ...sent[0], next_reminder_at: nextReminderAt }, new Date(), c.get("role")),
      message_id: message.id,
    });
  },
);

/**
 * Text the customer again about a quote they have not answered (D223).
 *
 * `reminded_at` is claimed first, so two presses are one text, and put back
 * when nothing went out.
 */
quotesRoutes.post("/quotes/:id/remind", requireCapability("conversations.send"), async (c) => {
  const { db, companyId, id } = await requireQuoteTextAccess(c);
  const env = getEnv(c.env);
  const [row] = unwrap<unknown>(
    await db.from("quotes").select(QUOTE_COLUMNS).eq("company_id", companyId).eq("id", id).limit(1),
    "quote reminder lookup",
  ) as QuoteRow[];
  const now = new Date();
  const refuse = () =>
    errorResponse(c, "conflict", "The customer doesn't need a reminder about this quote right now.", {
      key: "apiRefusals.quoteReminderUnavailable",
    });
  if (!row || !canRemindAboutQuote(row, now)) return refuse();

  const { view, fromNumber } = await loadQuoteSendView(db, companyId, row.conversation_id);
  const claimed: QuoteRow[] = [];
  const claim = async () => {
    const mine = db.from("quotes").update({ reminded_at: now.toISOString() })
      .eq("company_id", companyId).eq("id", id).in("status", ["sent", "viewed"]);
    const rows = unwrap<QuoteRow[]>(
      await (row.reminded_at === null ? mine.is("reminded_at", null) : mine.eq("reminded_at", row.reminded_at))
        .select(QUOTE_COLUMNS),
      "quote reminder claim",
    );
    claimed.push(...rows);
    return rows.length > 0;
  };
  const release = async () => {
    if (claimed.length === 0) return;
    const { error } = await db.from("quotes").update({ reminded_at: row.reminded_at })
      .eq("company_id", companyId).eq("id", id).eq("reminded_at", now.toISOString());
    if (error) console.error(`quote reminder release failed: ${error.message}`);
  };
  let text: MessageRow;
  try {
    const sent = await textQuoteReminder(env, db, {
      companyId,
      row,
      view,
      fromNumber,
      senderUserId: c.get("userId"),
      idempotencyKey: crypto.randomUUID(),
      claim,
    });
    if (!sent.claimed) return refuse();
    if (!sent.gone) {
      await release();
      return errorResponse(c, "conflict", "The quote text failed. Retry it in the conversation.", {
        key: "apiRefusals.quoteTextRetry",
      });
    }
    text = sent.message;
  } catch (error) {
    await release();
    throw error;
  }
  const reminded = { reminder_message_id: text.id, reminder: text };
  return c.json(withEffectiveStatus({ ...claimed[0], ...reminded }, now, c.get("role")));
});

/** Whether reminders still to come go out by themselves (D290). */
quotesRoutes.post("/quotes/:id/reminders", requireCapability("conversations.send"), async (c) => {
  const { db, companyId, id } = await requireQuoteTextAccess(c);
  const { on } = await parseJsonBody(c, remindersSchema);
  const [saved] = unwrap<unknown>(
    // Stopped for this customer only: the next quote still starts the way this one did.
    await db.from("quotes").update({ next_reminder_at: null, ...(on ? { auto_remind: true } : {}) })
      .eq("company_id", companyId).eq("id", id).in("status", ["sent", "viewed"])
      .select(QUOTE_COLUMNS),
    "quote reminders",
  ) as QuoteRow[];
  if (!saved) {
    return errorResponse(c, "conflict", "The customer doesn't need a reminder about this quote right now.", {
      key: "apiRefusals.quoteReminderUnavailable",
    });
  }
  const now = new Date();
  const next = on ? await planQuoteReminders(db, companyId, id, now) : null;
  return c.json(withEffectiveStatus({ ...saved, next_reminder_at: next }, now, c.get("role")));
});

/** Nothing more to ask for: it was billed elsewhere, or let go (D338). `false` takes that back. */
quotesRoutes.post("/quotes/:id/settled", requireCapability("conversations.send"), async (c) => {
  const { db, companyId, id } = await requireQuoteTextAccess(c);
  const { settled } = await parseJsonBody(c, settledSchema);
  const now = new Date();
  const [saved] = unwrap<unknown>(
    await db.from("quotes").update({ settled_at: settled ? now.toISOString() : null, updated_at: now.toISOString() })
      .eq("company_id", companyId).eq("id", id).eq("status", "accepted")
      .select(QUOTE_COLUMNS),
    "quote settled",
  ) as QuoteRow[];
  if (!saved) throw new ApiError("not_found", "No such quote.", { key: "apiRefusals.quoteNotFound" });
  return c.json(withEffectiveStatus(saved, now, c.get("role")));
});
