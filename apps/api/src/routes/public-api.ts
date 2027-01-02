/**
 * #243 — the public REST surface.
 *
 *   GET  /public/v1/me         what this key is, and what it may do.
 *   GET  /public/v1/contacts   the customer list, newest first.
 *   POST /public/v1/contacts   { phone_e164, name?, email?, notes? }
 *   GET  /public/v1/conversations           the thread list, newest first.
 *   GET  /public/v1/conversations/:id/messages
 *   POST /public/v1/messages   { conversation_id, body } + Idempotency-Key.
 *   GET  /public/v1/tasks      the job list, newest first.
 *   POST /public/v1/tasks      { message_id?, title?, due_at?, description?,
 *                              assigned_user_id? | assignee_ids?, contact_id?,
 *                              conversation_id? }
 *                              (no message_id: a standalone task, title required)
 *
 * ---------------------------------------------------------------------------
 * WHY THIS IS NOT THE INTERNAL API WITH A DIFFERENT DOOR
 *
 * #243 asks for "the ten calls an integrator actually needs", not the whole
 * first-party surface. The distinction is a commitment: every route here is a
 * promise that cannot be withdrawn without breaking somebody's connector,
 * while `/v1` changes shape whenever the product does. Mounting the same
 * handlers on both would quietly turn every internal refactor into a breaking
 * change for people we have never met.
 *
 * So this file is thin and separate, and it will grow one deliberate route at a
 * time.
 *
 * ---------------------------------------------------------------------------
 * TWO GATES ON EVERY ROUTE
 *
 * `requireCapability` asks whether the person who made the key may do this at
 * all. `requireScope` asks whether they delegated it to THIS key. Both, always
 * — a route carrying only one is a route where either the creator's role or the
 * key's narrowing is doing no work.
 *
 * The capability gate is not decorative: a key made by a bookkeeper carries
 * their role, and a bookkeeper has no `conversations.note`, so the same key
 * with the same scopes reaches less than an owner's would. That is the
 * intended behaviour and it falls out of acting AS the creator.
 *
 * ---------------------------------------------------------------------------
 * A CONNECTED APP (D275)
 *
 * A workspace's bot is the second kind of caller. It acts as nobody: it has
 * the permissions and the phone numbers an owner gave it and no role. Only a
 * route gated by `requireKeyOrBot` answers one, and that route reads by
 * `numberReach`. Every other route refuses it in `requireScope`.
 *
 * What a bot adds or changes is recorded under the bot's own connection and
 * under no person (`actorOf`), and every ask to add or change is counted for
 * the day before anything is looked at (`botTakes`). Today that is a customer
 * (`botSavesContact`, D325).
 */
import {
  missingWebhookScopes,
  PUBLIC_API_BASE,
  WEBHOOK_ENDPOINT_CAP,
  WEBHOOK_EVENT_TYPES,
} from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { requireScope } from "../auth/api-key";
import { requireCapability } from "../auth/company";
import { notWhileStopped } from "../auth/not-me";
import {
  noSuchConversation,
  requireConversationAccess,
  resolveNumberAccess,
} from "../auth/number-access";
import {
  actorOf,
  botTakes,
  numberReach,
  publicApiAuth,
  reachesNoNumber,
  requireKeyOrBot,
} from "../connected-apps/public-api";
import type { NumberReach } from "../connected-apps/public-api";
import { appMayNot, appMetAChange, appSentWrong, notForApps } from "../connected-apps/request";
import type { AppEnv, MemberRole } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { errorResponse } from "../http/errors";
import { buildPage } from "../http/pagination";
import type { Cursor } from "../http/pagination";
import { sendTextToConversation } from "../messaging/send-text";
import { requestedAssignees } from "../tasks/assignees";
import { afterTaskCreated } from "../tasks/follow-ups";
import { prioritySchema, repeatSchema, withLabelsAndRepeat } from "../tasks/repeat";
import { webhookAddressRejection } from "../webhooks/address";
import { sealSigningSecret } from "../webhooks/signing-secret";
import { keysetFilter, optionalIdempotencyKey, parseCursor, parseJsonBody, pathUuid, unwrap } from "./core/http";
import { composeConversation } from "./compose";
import { normalizeNanpPhone } from "./core/phone";
import { contactNumberConflict, contactNumberOwner, contactNumberTaken, refuseContactInTrash } from "./core/contact-number";

/**
 * What a public read returns for a contact.
 *
 * A deliberate subset of the internal one. Custom fields, attribution and the
 * geocoding columns are omitted — not because they are secret, but because
 * every column published here becomes a shape somebody parses, and the honest
 * way to add one later is to add it, rather than to have leaked it early and
 * be unable to change it.
 */
const PUBLIC_CONTACT_COLUMNS =
  "id,phone_e164,name,email,business_name,address,notes,created_at,updated_at";

const PUBLIC_TASK_COLUMNS =
  "id,number,message_id,source_call_id,conversation_id,contact_id,title,description,due_at,due_on,due_time_set,assigned_user_id,created_at,priority,series_id";

type PublicListRow = { id: string; created_at: string } & Record<string, unknown>;
type PublicConversationRow = { id: string; last_message_at: string } & Record<string, unknown>;

/**
 * A public task keeps `message_id` (null for a task promoted from a call, D64,
 * or a standalone one) and gains `source`, which names which kind of thing the
 * task came from (null for a standalone task; `conversation_id` and
 * `contact_id` are then its optional links). The
 * old field is not repurposed: an integration that read it keeps working, it
 * just sees null where there is no message.
 */
function publicTask(row: Record<string, unknown>): Record<string, unknown> {
  const { source_call_id: callId, series_id: _series, ...rest } = row;
  const source =
    typeof rest.message_id === "string"
      ? { kind: "message", id: rest.message_id }
      : (typeof callId === "string"
        ? { kind: "call", id: callId }
        : null);
  // #689 C: `assigned_user_id` is the FIRST assignee, kept for v1 callers, and
  // `assignee_ids` is everyone. The display names stay internal.
  delete rest.assignees;
  delete rest.hidden_line;
  delete rest.own_line;
  return { ...rest, source };
}

/** Bounded, and the bound is published so a caller can page deliberately. */
const MAX_PAGE = 100;
const DEFAULT_PAGE = 25;

function pageSize(raw: string | undefined): number {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return DEFAULT_PAGE;
  return Math.min(parsed, MAX_PAGE);
}

/**
 * What a public read returns for a conversation. Reshaped rather than passed
 * through: the internal row carries embedded tags, unread state and a snippet
 * shaped for our own inbox; publishing it would make every one of those a
 * promise, and they change whenever the inbox does.
 */
const PUBLIC_CONVERSATION_COLUMNS = ["id", "contact_id", "status", "last_message_at", "assigned_user_id"] as const;

function publicConversation(row: PublicConversationRow): Record<string, unknown> {
  return Object.fromEntries(PUBLIC_CONVERSATION_COLUMNS.map((column) => [column, row[column]]));
}

const CONVERSATION_STATUSES: readonly string[] = ["new", "open", "waiting", "closed"];

/** What a bot is told when the customer it named changed between its look and its write. */
const CHANGED_MEANWHILE = "This contact changed a moment ago. Send it again.";

/** What a bot is told about a customer the crew deleted: in the Trash, being erased or erased. */
const DELETED_STAYS_DELETED = "This contact was deleted. A connected app cannot bring it back.";

/** What a bot's ask to add or change a record is counted against, for the app and for the workspace's apps together. */
const BOT_RECORD_LIMITS = Object.freeze(["app_record_changes", "company_record_changes"]);

/**
 * A bot adds a customer, or changes one that is there (D325).
 *
 * Its own path, apart from a key's. A key acts for the person who made it and
 * is answered as it always was. A bot is nobody: what it writes names its
 * connection, it never takes a customer out of the Trash, and it is answered
 * with no more than it may read.
 *
 * Every statement that writes carries what the look found in its own WHERE.
 * A customer that changed between the look and the write is left as it is,
 * and the bot is told to send again.
 */
async function botSavesContact(
  c: Context<AppEnv>,
  db: SupabaseClient,
  companyId: string,
  connectionId: string,
  phone: string,
  fields: Readonly<Record<string, string>>,
): Promise<Response> {
  // Every ask is counted for the day before anything is looked at, whatever
  // comes of it. Each answer tells a bot whether a number is a customer's,
  // so none of them is free.
  const over = await botTakes(c, db, BOT_RECORD_LIMITS);
  if (over) return over;

  // A bot that may add customers and not read them gets back what it sent.
  const mayRead = c.get("connectedApp")?.scopes.includes("contacts:read") === true;
  const shown = (row: Record<string, unknown>) =>
    mayRead
      ? row
      : Object.fromEntries(["id", "phone_e164", ...Object.keys(fields)].map((column) => [column, row[column]]));

  const owner = await contactNumberOwner(db, companyId, phone);
  if (owner && owner.phone_e164 !== phone) return contactNumberTaken(c, owner.id);

  if (!owner) {
    const write = await db
      .from("contacts")
      .upsert(
        {
          company_id: companyId,
          phone_e164: phone,
          created_by_app_connection_id: connectionId,
          creation_origin: "api",
          ...fields,
        },
        // Only an add. A row that appeared since the look is left alone.
        { onConflict: "company_id,phone_e164", ignoreDuplicates: true },
      )
      .select(PUBLIC_CONTACT_COLUMNS);
    const collision = contactNumberConflict(write.error);
    if (collision) return contactNumberTaken(c, collision);
    const [added] = unwrap<Record<string, unknown>[]>(write, "bot contact add");
    return added ? c.json(shown(added), 201) : appMetAChange(c, CHANGED_MEANWHILE);
  }

  if (owner.deleted_at !== null) {
    const [gone] = unwrap<{ purged_at: string | null; erasure_started_at: string | null }[]>(
      await db
        .from("contacts")
        .select("purged_at,erasure_started_at")
        .eq("company_id", companyId)
        .eq("id", owner.id)
        .not("deleted_at", "is", null)
        .limit(1),
      "bot contact deleted read",
    );
    if (!gone) return appMetAChange(c, CHANGED_MEANWHILE);
    // In the Trash, the crew may still restore them. Erased on request, or
    // being erased, they must not come back with a sync's next run.
    if (gone.purged_at === null || gone.erasure_started_at !== null) return appMayNot(c, DELETED_STAYS_DELETED);

    // Purged from the Trash: that customer is gone and the number is free.
    // The row that is left becomes the bot's, in a statement that holds only
    // for such a row and names the bot as the one who added and changed it.
    const [back] = unwrap<Record<string, unknown>[]>(
      await db
        .from("contacts")
        .update({
          ...fields,
          deleted_at: null,
          creation_origin: "api",
          created_by_app_connection_id: connectionId,
          updated_by_app_connection_id: connectionId,
        })
        .eq("company_id", companyId)
        .eq("id", owner.id)
        .not("purged_at", "is", null)
        .is("erasure_started_at", null)
        .is("merged_into", null)
        .select(PUBLIC_CONTACT_COLUMNS),
      "bot contact add again",
    );
    return back ? c.json(shown(back), 201) : appMetAChange(c, CHANGED_MEANWHILE);
  }

  const [row] = unwrap<Record<string, unknown>[]>(
    await db
      .from("contacts")
      .select(PUBLIC_CONTACT_COLUMNS)
      .eq("company_id", companyId)
      .eq("id", owner.id)
      .is("deleted_at", null)
      .is("merged_into", null)
      .limit(1),
    "bot contact read",
  );
  if (!row) return appMetAChange(c, CHANGED_MEANWHILE);
  // Nothing to change changes nothing: no write, and no word that the bot
  // changed a customer it only named or sent as they already are.
  if (Object.entries(fields).every(([column, value]) => row[column] === value)) return c.json(shown(row), 200);

  const [changed] = unwrap<Record<string, unknown>[]>(
    await db
      .from("contacts")
      .update({ ...fields, updated_by_app_connection_id: connectionId })
      .eq("company_id", companyId)
      .eq("id", owner.id)
      .is("deleted_at", null)
      .is("merged_into", null)
      .select(PUBLIC_CONTACT_COLUMNS),
    "bot contact change",
  );
  return changed ? c.json(shown(changed), 200) : appMetAChange(c, CHANGED_MEANWHILE);
}

/** The two kinds of message a bot is given. Named, so a kind added later is left out until someone adds it here. */
const BOT_MESSAGE_DIRECTIONS = ["inbound", "outbound"];

/**
 * The conversation list of a bot: the ones on its numbers, newest first.
 *
 * Not `api_list_conversations`, which reads as a person: whose unread marks,
 * whose snoozes, which numbers are hidden from them. A bot is nobody, and its
 * numbers are the ones it may see, so anything on another number is left out
 * here whether or not somebody hid it. Spam and the Trash are left out, as for
 * a key.
 */
async function botConversations(
  c: Context<AppEnv>,
  db: SupabaseClient,
  limit: number,
  cursor: Cursor | null,
): Promise<Response> {
  const status = c.req.query("status");
  if (status !== undefined && !CONVERSATION_STATUSES.includes(status)) {
    return appSentWrong(c, `status: use ${CONVERSATION_STATUSES.join(", ")}.`);
  }
  const reach = await numberReach(c, db);
  const { only } = reach;
  let rows: PublicConversationRow[] = [];
  // Held to numbers and none is left: nothing is asked of the database.
  if (!reachesNoNumber(reach)) {
    let query = db
      .from("conversations")
      .select(PUBLIC_CONVERSATION_COLUMNS.join(","))
      .eq("company_id", c.get("companyId"))
      .is("deleted_at", null)
      .eq("is_spam", false);
    if (only !== null) query = query.in("phone_number_id", only);
    if (status !== undefined) query = query.eq("status", status);
    if (cursor) query = query.or(keysetFilter("last_message_at", cursor));
    rows = unwrap<unknown>(
      await query
        .order("last_message_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit + 1),
      "public conversations list for a bot",
    ) as PublicConversationRow[];
  }
  const page = buildPage(rows, limit, "last_message_at");
  return c.json({ data: page.data.map(publicConversation), limit, next_cursor: page.next_cursor });
}

/**
 * A bot may read a conversation that is in its workspace, not in the Trash and
 * on one of its numbers. Any other is told what a missing one is told.
 */
async function requireBotConversation(c: Context<AppEnv>, db: SupabaseClient, conversationId: string): Promise<void> {
  const reach = await numberReach(c, db);
  const { only } = reach;
  if (reachesNoNumber(reach)) throw noSuchConversation();
  let query = db
    .from("conversations")
    .select("id")
    .eq("company_id", c.get("companyId"))
    .eq("id", conversationId)
    .is("deleted_at", null);
  if (only !== null) query = query.in("phone_number_id", only);
  const found = unwrap<{ id: string }[]>(await query.limit(1), "public conversation lookup for a bot");
  if (found.length !== 1 || found[0].id !== conversationId.toLowerCase()) throw noSuchConversation();
}

const createContactSchema = z.object({
  phone_e164: z.string().trim().min(8).max(20),
  name: z.string().trim().max(120).optional(),
  email: z.email().max(200).optional(),
  notes: z.string().trim().max(2000).optional(),
});

const sendMessageSchema = z.object({
  conversation_id: z.uuid().optional(),
  to: z.string().trim().min(1).max(32)
    .refine((value) => normalizeNanpPhone(value) !== null, "Use a valid US or Canadian phone number.")
    .optional(),
  phone_number_id: z.uuid().optional(),
  consent_attested: z.literal(true).optional(),
  quiet_hours_confirmed: z.boolean().optional(),
  body: z.string().trim().min(1).max(1600),
}).refine(
  (body) => (body.conversation_id === undefined) !== (body.to === undefined),
  { error: "Provide exactly one of conversation_id or to." },
).refine(
  (body) => !body.to || body.consent_attested === true,
  { error: "consent_attested must be true when sending to a phone number." },
);

const subscribeSchema = z.object({
  url: z.string().trim().min(1).max(2000),
  events: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1).transform((e) => [...new Set(e)]),
  description: z.string().trim().max(200).optional(),
});

const createTaskSchema = z
  .object({
    // Absent: a standalone task (D64 amended, #689), which needs a title.
    message_id: z.uuid().optional(),
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).optional(),
    due_at: z.iso.datetime({ offset: true }).optional(),
    due_on: z.iso.date().optional(),
    // One person, as before. `assignee_ids` (up to ten) wins when both are sent.
    assigned_user_id: z.uuid().nullable().optional(),
    assignee_ids: z.array(z.uuid()).max(10).optional(),
    contact_id: z.uuid().optional(),
    conversation_id: z.uuid().optional(),
    // #693: none, low, normal (default), high or urgent; workspace tag ids; and
    // a repeat ({kind, unit, every, ...}, see docs/PUBLIC-API.md).
    priority: prioritySchema.optional(),
    label_ids: z.array(z.uuid()).max(20).optional(),
    repeat: repeatSchema.optional(),
  })
  .refine((body) => body.message_id !== undefined || body.title !== undefined, {
    error: "title is required when the task has no message_id.",
    path: ["title"],
  })
  .refine(
    (body) =>
      body.message_id === undefined ||
      (body.contact_id === undefined && body.conversation_id === undefined),
    {
      error: "contact_id and conversation_id link a task that has no message_id.",
      path: ["contact_id"],
    },
  );

/**
 * The reads below are what the routes answer, apart from who asks and how
 * they ask. The address an AI app talks to (`/mcp`) answers a person's app
 * with the same ones, so a rule about who sees what exists once.
 */

/** Somebody who reads as themselves: the person who made a key, or the person behind an app. */
export interface PersonReading {
  readonly companyId: string;
  readonly userId: string;
  readonly role: MemberRole;
}

function personOf(c: Context<AppEnv>): PersonReading {
  return { companyId: c.get("companyId"), userId: c.get("userId"), role: c.get("role") };
}

/** One page of a public list. */
export interface PublicPage {
  readonly data: readonly Record<string, unknown>[];
  readonly limit: number;
  readonly next_cursor: string | null;
}

/** The customer list, newest first. `phone` is a whole number already, or left out. */
export async function readPublicContacts(
  db: SupabaseClient,
  companyId: string,
  asked: { limit: number; cursor: Cursor | null; phone: string | undefined },
): Promise<PublicPage> {
  const { limit, cursor, phone } = asked;
  let query = db
    .from("contacts")
    .select(`${PUBLIC_CONTACT_COLUMNS},contact_tags(tags(name))`)
    .eq("company_id", companyId)
    .is("deleted_at", null)
    .is("merged_into", null);
  if (phone !== undefined) {
    const owner = await contactNumberOwner(db, companyId, phone);
    query = owner && owner.phone_e164 !== phone
      ? query.eq("id", owner.id)
      : query.eq("phone_e164", phone);
  }
  if (cursor) query = query.or(keysetFilter("created_at", cursor));
  const rows = unwrap<PublicListRow[]>(
    await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1),
    "public contacts list",
  );
  const page = buildPage(rows, limit, "created_at");
  const data = page.data.map((row) => {
    const { contact_tags: links, ...rest } = row as {
      contact_tags?: { tags: { name: string } | null }[];
    } & Record<string, unknown>;
    const tags = (links ?? [])
      .map((link) => link.tags?.name)
      .filter((name): name is string => typeof name === "string")
      .toSorted((a, b) => a.localeCompare(b));
    return { ...rest, tags };
  });
  return { data, limit, next_cursor: page.next_cursor };
}

/**
 * The thread list as one person sees it, newest first.
 *
 * #106: the same deny list the first-party inbox resolves, from the same
 * function, against the person. A key must not be able to enumerate
 * conversations on a number its creator cannot see, which is the whole
 * reason the middleware resolves a real member rather than inventing a
 * service identity with no access rules attached to it.
 */
export async function readPublicConversations(
  db: SupabaseClient,
  person: PersonReading,
  asked: { limit: number; cursor: Cursor | null; status: string | null },
): Promise<PublicPage> {
  const { limit, cursor, status } = asked;
  const access = await resolveNumberAccess(db, person);

  const rows = unwrap<PublicConversationRow[]>(
    await db.rpc("api_list_conversations", {
      p_company_id: person.companyId,
      p_user_id: person.userId,
      p_limit: limit + 1,
      p_status: status,
      p_assigned_user_id: null,
      p_tag_id: null,
      p_is_spam: false,
      p_unread: false,
      p_q: null,
      p_cursor_ts: cursor?.ts ?? null,
      p_cursor_id: cursor?.id ?? null,
      p_pinned: null,
      p_hidden_number_ids: access.hiddenNumberIds,
      p_snoozed: "all",
      p_awaiting: null,
    }),
    "public conversations list",
  );

  const page = buildPage(rows, limit, "last_message_at");
  return { data: page.data.map(publicConversation), limit, next_cursor: page.next_cursor };
}

/**
 * #106 again, and this one 404s rather than 403s: a thread on a number the
 * person cannot see is indistinguishable from a thread that does not exist,
 * which is what stops a key being used to probe for them.
 */
export async function requirePersonConversation(
  db: SupabaseClient,
  person: PersonReading,
  conversationId: string,
): Promise<void> {
  await requireConversationAccess(db, { ...person, conversationId, need: "read" });
}

/**
 * For an app that acts for a person: the person may read the conversation,
 * and it is in the workspace and not in the Trash. Any other is told what a
 * missing one is told, so "not there" and "not yours to see" are one answer.
 */
export async function requirePersonConversationThere(
  db: SupabaseClient,
  person: PersonReading,
  conversationId: string,
): Promise<void> {
  await requirePersonConversation(db, person, conversationId);
  const found = unwrap<{ id: string }[]>(
    await db
      .from("conversations")
      .select("id")
      .eq("company_id", person.companyId)
      .eq("id", conversationId)
      .is("deleted_at", null)
      .limit(1),
    "public conversation lookup for a person's app",
  );
  if (found.length !== 1 || found[0].id !== conversationId.toLowerCase()) throw noSuchConversation();
}

/**
 * What was said in one conversation, newest first. Whoever calls this has
 * already been let into the conversation. `textsOnly` leaves out the crew's
 * notes to each other.
 */
export async function readPublicMessages(
  db: SupabaseClient,
  companyId: string,
  conversationId: string,
  asked: { limit: number; cursor: Cursor | null; textsOnly: boolean },
): Promise<PublicPage> {
  const { limit, cursor, textsOnly } = asked;
  let query = db
    .from("messages")
    .select("id,conversation_id,direction,body,status,created_at")
    .eq("company_id", companyId)
    .eq("conversation_id", conversationId)
    .is("deleted_at", null);
  if (textsOnly) query = query.in("direction", BOT_MESSAGE_DIRECTIONS);
  if (cursor) query = query.or(keysetFilter("created_at", cursor));
  const rows = unwrap<PublicListRow[]>(
    await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1),
    "public messages list",
  );
  return { ...buildPage(rows, limit, "created_at"), limit };
}

/** The task list within the numbers somebody reaches, newest first. */
export async function readPublicTasks(
  db: SupabaseClient,
  companyId: string,
  reach: NumberReach,
  asked: { limit: number; cursor: Cursor | null; contactId: string | undefined },
): Promise<PublicPage> {
  const { limit, cursor, contactId } = asked;
  const hiddenNumbers = reach.hidden;
  // Matches only a conversation on a number the key's maker cannot see, or
  // for a bot only one on a number it is held to.
  const ownLine = reach.only !== null && !reachesNoNumber(reach);
  const hiddenLine = reach.only === null && hiddenNumbers.length > 0;
  const lineAccess = ownLine
    ? ",own_line:conversations!conversation_id()"
    : (hiddenLine ? ",hidden_line:conversations!conversation_id()" : "");
  const taskColumns = contactId === undefined
    ? `${PUBLIC_TASK_COLUMNS}${lineAccess}`
    : `${PUBLIC_TASK_COLUMNS},conversations!conversation_id()${lineAccess}`;
  let query = db
    .from("tasks")
    .select(taskColumns)
    .eq("company_id", companyId)
    .is("deleted_at", null);
  if (reach.only !== null) {
    // A bot's task is one that belongs to no conversation, or to one on its
    // numbers. With no number left it is the first kind alone.
    query = reachesNoNumber(reach)
      ? query.is("conversation_id", null)
      : query
          .eq("own_line.company_id", companyId)
          .in("own_line.phone_number_id", reach.only)
          .or("conversation_id.is.null,own_line.not.is.null");
  } else if (hiddenLine) {
    query = query.in("hidden_line.phone_number_id", hiddenNumbers).is("hidden_line", null);
  }
  if (contactId !== undefined) {
    query = query
      .eq("conversations.company_id", companyId)
      .eq("conversations.contact_id", contactId)
      .is("conversations.deleted_at", null)
      .or(`contact_id.eq.${contactId},conversations.not.is.null`);
    if (hiddenNumbers.length > 0) {
      query = query.or(
        `phone_number_id.is.null,phone_number_id.not.in.(${hiddenNumbers.join(",")})`,
        { referencedTable: "conversations" },
      );
    }
  }
  if (cursor) query = query.or(keysetFilter("created_at", cursor));
  const rows = unwrap<unknown>(
    await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1),
    "public tasks list",
  ) as PublicListRow[];
  const page = buildPage(rows, limit, "created_at");
  const decorated = await withLabelsAndRepeat(db, companyId, page.data);
  return { data: decorated.map(publicTask), limit, next_cursor: page.next_cursor };
}

export const publicApiRoutes = new Hono<AppEnv>();

// Every route below this line is authenticated by an API key or a connected
// app's token, rate-limited, and answers with the version header.
publicApiRoutes.use(`${PUBLIC_API_BASE}/*`, publicApiAuth());

/**
 * The call every integrator makes first.
 *
 * Says which workspace the key reaches and exactly what it may do — so a
 * connector can fail at setup with "this key cannot send messages" rather than
 * at 3am with a 403 nobody is watching. It carries no scope requirement of its
 * own, because a key that cannot ask what it is would be undebuggable.
 */
publicApiRoutes.get(`${PUBLIC_API_BASE}/me`, (c) => {
  const app = c.get("connectedApp");
  if (app !== undefined) {
    // No route here answers an app that acts for a person, this one included.
    if (app.person !== null) return notForApps(c);
    // A bot is told the same two things, and which numbers it is held to:
    // `phone_number_ids` is null when it may use every number.
    return c.json({
      company_id: app.companyId,
      connection_id: app.connectionId,
      scopes: app.scopes,
      phone_number_ids: app.numbers === "all" ? null : app.numbers,
    });
  }
  return c.json({
    company_id: c.get("companyId"),
    key_id: c.get("apiKeyId"),
    scopes: c.get("apiKeyScopes") ?? [],
  });
});

publicApiRoutes.get(
  `${PUBLIC_API_BASE}/contacts`,
  // A bot held to some numbers still sees every customer: a customer belongs
  // to the workspace and to no number, as for a crew member with hidden ones.
  requireKeyOrBot("contacts:read", "conversations.read"),
  async (c) => {
    const db = getDb(getEnv(c.env));
    const limit = pageSize(c.req.query("limit"));
    const cursor = parseCursor(c);
    const rawPhone = c.req.query("phone");
    const phone = rawPhone === undefined ? undefined : normalizeNanpPhone(rawPhone);
    if (phone === null) {
      return errorResponse(c, "validation_failed", "phone: use a valid US or Canadian phone number.");
    }
    return c.json(await readPublicContacts(db, c.get("companyId"), { limit, cursor, phone }));
  },
);

publicApiRoutes.post(
  `${PUBLIC_API_BASE}/contacts`,
  requireKeyOrBot("contacts:write", "conversations.note"),
  async (c) => {
    const body = await parseJsonBody(c, createContactSchema);
    const phone = normalizeNanpPhone(body.phone_e164);
    if (!phone) {
      return errorResponse(c, "validation_failed", "phone_e164: use a valid US or Canadian phone number.");
    }
    const db = getDb(getEnv(c.env));
    const companyId = c.get("companyId");

    const fields = {
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.email === undefined ? {} : { email: body.email }),
      ...(body.notes === undefined ? {} : { notes: body.notes }),
    };

    // D325: a bot has its own path. What follows is a key's, as it always was.
    const actor = actorOf(c);
    if (actor.appConnectionId !== null) {
      return botSavesContact(c, db, companyId, actor.appConnectionId, phone, fields);
    }

    /*
     * #581 — re-sending an EXISTING contact is an update, not a create.
     *
     * This route reused the raw upsert shape without the branch its
     * first-party twin carries (routes/contacts.ts), and a bare upsert here
     * is `ON CONFLICT DO UPDATE` over every column in the payload — including
     * `created_by_user_id`. So a connector replaying its own queue, which is
     * the NORMAL case rather than the exception, silently rewrote "who first
     * added this customer" to the key's creator on every pass, and never
     * stamped `updated_by_user_id` at all.
     *
     * That is not cosmetic: contacts.ts projects `created_by_name` and
     * `updated_by_name` from those columns, so the screen a person reads to
     * answer "who brought this customer in" was being overwritten by a
     * machine — and the answer it then gave was wrong in the direction that
     * erases somebody's work.
     *
     * A soft-deleted or brand-new number still takes the upsert, with a fresh
     * `created_by`: resurrecting a deleted contact IS a new addition.
     */
    const existing = await contactNumberOwner(db, companyId, phone);
    if (existing && existing.phone_e164 !== phone) return contactNumberTaken(c, existing.id);
    const live = existing?.deleted_at === null ? existing : null;
    if (existing) await refuseContactInTrash(db, companyId, existing, c.get("role"));

    const write = live
      ? await db
          .from("contacts")
          .update({ ...fields, updated_by_user_id: c.get("userId") })
          .eq("id", live.id)
          .is("merged_into", null)
          .select(PUBLIC_CONTACT_COLUMNS)
      : await db
          .from("contacts")
          .upsert(
            {
              company_id: companyId,
              phone_e164: phone,
              deleted_at: null,
              created_by_user_id: c.get("userId"),
              creation_origin: "api",
              ...fields,
              // D329: somebody who was here before is changed by this, and the history says by whom.
              ...(existing ? { updated_by_user_id: c.get("userId") } : {}),
            },
            { onConflict: "company_id,phone_e164" },
          )
          .select(PUBLIC_CONTACT_COLUMNS);
    const collision = contactNumberConflict(write.error);
    if (collision) return contactNumberTaken(c, collision);
    const rows = unwrap<Record<string, unknown>[]>(write, live ? "public contact update" : "public contact upsert");
    if (live && rows.length === 0) {
      const owner = await contactNumberOwner(db, companyId, phone);
      return owner ? contactNumberTaken(c, owner.id) : errorResponse(c, "not_found", "No such contact.");
    }
    return c.json(rows[0], 201);
  },
);

publicApiRoutes.get(
  `${PUBLIC_API_BASE}/conversations`,
  requireKeyOrBot("conversations:read", "conversations.read"),
  async (c) => {
    const db = getDb(getEnv(c.env));
    const limit = pageSize(c.req.query("limit"));
    const cursor = parseCursor(c);

    if (c.get("connectedApp") !== undefined) return botConversations(c, db, limit, cursor);

    return c.json(
      await readPublicConversations(db, personOf(c), { limit, cursor, status: c.req.query("status") ?? null }),
    );
  },
);

publicApiRoutes.get(
  `${PUBLIC_API_BASE}/conversations/:id/messages`,
  requireKeyOrBot("messages:read", "conversations.read"),
  async (c) => {
    const conversationId = pathUuid(c, "id");
    const db = getDb(getEnv(c.env));
    const limit = pageSize(c.req.query("limit"));

    await (c.get("connectedApp") === undefined
      ? requirePersonConversation(db, personOf(c), conversationId)
      : requireBotConversation(c, db, conversationId));

    const cursor = parseCursor(c);
    // A bot reads what went between the business and its customer. The crew's
    // notes to each other are not texts, and no permission of a bot names them.
    const textsOnly = c.get("connectedApp") !== undefined;
    return c.json(await readPublicMessages(db, c.get("companyId"), conversationId, { limit, cursor, textsOnly }));
  },
);

publicApiRoutes.post(
  `${PUBLIC_API_BASE}/messages`,
  requireScope("messages:send"),
  requireCapability("conversations.send"),
  async (c) => {
    const body = await parseJsonBody(c, sendMessageSchema);
    const env = getEnv(c.env);

    // Required, not optional, and that is a decision about who is calling. An
    // integration retries — that is what makes it an integration — and a send
    // endpoint without an idempotency key turns every network blip into a
    // second text to a real customer. The first-party clients are held to the
    // same rule for the same reason.
    const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
    if (!idempotencyKey || idempotencyKey.length > 255) {
      return errorResponse(
        c,
        "validation_failed",
        "An `Idempotency-Key` header is required so a retry cannot send twice.",
      );
    }

    const db = getDb(env);
    const companyId = c.get("companyId");
    const result = body.to
      ? await composeConversation(c, {
        phone_e164: body.to,
        phone_number_id: body.phone_number_id,
        body: body.body,
        consent_attested: true,
        quiet_hours_confirmed: body.quiet_hours_confirmed,
      }, idempotencyKey, "api")
      : await sendTextToConversation(env, db, {
        companyId,
        conversationId: body.conversation_id!,
        userId: c.get("userId"),
        role: c.get("role"),
        body: body.body,
        idempotencyKey,
      });
    const { message, existing } = result;

    return c.json(
      {
        id: message.id,
        conversation_id: message.conversation_id,
        direction: message.direction,
        body: message.body,
        status: message.status,
        created_at: message.created_at,
      },
      // 200 on a replay, 201 on a new send — so a caller can tell whether its
      // retry actually did anything.
      existing ? 200 : 201,
    );
  },
);

publicApiRoutes.get(
  `${PUBLIC_API_BASE}/tasks`,
  requireKeyOrBot("tasks:read", "conversations.read"),
  async (c) => {
    const db = getDb(getEnv(c.env));
    const limit = pageSize(c.req.query("limit"));
    const cursor = parseCursor(c);
    const contactId = c.req.query("contact_id");
    if (contactId !== undefined && !z.uuid().safeParse(contactId).success) {
      return errorResponse(c, "validation_failed", "contact_id: not a valid id.");
    }
    const reach = await numberReach(c, db);
    return c.json(await readPublicTasks(db, c.get("companyId"), reach, { limit, cursor, contactId }));
  },
);

publicApiRoutes.post(
  `${PUBLIC_API_BASE}/tasks`,
  requireScope("tasks:write"),
  requireCapability("conversations.note"),
  async (c) => {
    const body = await parseJsonBody(c, createTaskSchema);
    if (body.due_on && body.due_at) {
      return errorResponse(c, "validation_failed", "Provide a time or a date for this task.", {
        key: "apiRefusals.bookingDuePrecision",
      });
    }
    const idempotencyKey = optionalIdempotencyKey(c);
    const db = getDb(getEnv(c.env));
    if (body.repeat?.kind === "schedule" && !body.due_at && !body.due_on) {
      return errorResponse(
        c,
        "validation_failed",
        "repeat: a schedule needs a due_at to start from.",
      );
    }

    /*
     * #106 — the same check routes/tasks.ts makes on the identical act, and
     * it was missing here.
     *
     * A task PROMOTES a message, so creating one on a message the key's
     * creator cannot see is two things at once: work appearing on a thread
     * they are denied, and — because the task title defaults to the message
     * body — a way to read that body straight back out of the task list.
     *
     * Owners, admins and workspaces with no rules short-circuit without
     * touching messages, exactly as the first-party route does. An unknown
     * message falls through to the RPC's own 422 rather than being reported
     * here, so a key cannot use this to probe which message ids exist.
     */
    const role = c.get("role");
    if (role !== "owner" && role !== "admin") {
      const access = await resolveNumberAccess(db, {
        companyId: c.get("companyId"),
        userId: c.get("userId"),
        role,
      });
      if (access.hiddenNumberIds !== null) {
        // A standalone task is gated by the conversation it links to, if any;
        // one with no conversation has no number to be denied by.
        const sourceRows =
          body.message_id === undefined
            ? (body.conversation_id === undefined
              ? []
              : [{ conversation_id: body.conversation_id }])
            : unwrap<{ conversation_id: string }[]>(
                await db
                  .from("messages")
                  .select("conversation_id")
                  .eq("company_id", c.get("companyId"))
                  .eq("id", body.message_id)
                  .limit(1),
                "public task source lookup",
              );
        if (sourceRows[0]) {
          await requireConversationAccess(db, {
            companyId: c.get("companyId"),
            userId: c.get("userId"),
            role,
            conversationId: sourceRows[0].conversation_id,
            need: "note",
          });
        }
      }
    }

    const { data, error } = await db.rpc("api_create_public_task", {
      p_company_id: c.get("companyId"),
      p_api_key_id: c.get("apiKeyId"),
      p_actor_user_id: c.get("userId"),
      p_task: body,
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw new Error(`api_create_public_task failed: ${error.message}`);

    const result = data as { outcome?: string; reason?: string; task?: Record<string, unknown> } | null;
    if (result?.outcome === "no_message") {
      return errorResponse(
        c,
        "validation_failed",
        "message_id: no such message in this workspace.",
      );
    }
    if (result?.outcome === "conflict") {
      return errorResponse(c, "conflict", "This message is already a task.");
    }
    if (result?.outcome === "key_conflict") {
      return errorResponse(c, "conflict", "Idempotency-Key was already used for a task.", {
        key: "apiRefusals.taskCreateKeyUsed",
      });
    }
    if (result?.outcome === "not_member") {
      return errorResponse(
        c,
        "validation_failed",
        "assigned_user_id / assignee_ids: not an active member of this workspace.",
      );
    }
    if (result?.outcome === "too_many") {
      return errorResponse(
        c,
        "validation_failed",
        "assignee_ids: a task holds at most 10 people.",
      );
    }
    if (result?.outcome === "no_conversation") {
      return errorResponse(
        c,
        "validation_failed",
        "conversation_id: no such conversation in this workspace.",
      );
    }
    if (result?.outcome === "no_contact") {
      return errorResponse(
        c,
        "validation_failed",
        "contact_id: no such contact in this workspace.",
      );
    }
    if (result?.outcome === "contact_mismatch") {
      return errorResponse(
        c,
        "validation_failed",
        "contact_id: not the contact of that conversation.",
      );
    }
    if (result?.outcome === "title_required") {
      return errorResponse(c, "validation_failed", "title: required without a message_id.");
    }
    if (result?.outcome === "tag_not_found") {
      return errorResponse(c, "validation_failed", "label: no such tag in this company.", {
        key: "apiRefusals.publicTaskUnknownTag",
      });
    }
    if (result?.outcome === "needs_due") {
      return errorResponse(c, "validation_failed", "repeat: a schedule needs a due date to start from.", {
        key: "apiRefusals.publicTaskRepeatNeedsDueDate",
      });
    }
    if (result?.outcome === "invalid") {
      const field = result.reason;
      return errorResponse(
        c,
        "validation_failed",
        `repeat: ${field ?? "not a valid rule"}.`,
        field
          ? { key: "apiRefusals.publicTaskInvalidRepeatField", vars: { field } }
          : { key: "apiRefusals.publicTaskInvalidRepeat" },
      );
    }
    if (!result?.task) throw new Error("api_create_public_task returned no row");
    const companyId = c.get("companyId");
    if (result.outcome === "created") {
      await afterTaskCreated(c, {
        companyId,
        userId: c.get("userId"),
        task: result.task,
        assigneeIds: requestedAssignees(body) ?? [],
      });
    }
    const [decorated] = await withLabelsAndRepeat(db, companyId, [result.task]);
    return c.json(publicTask(decorated), result.outcome === "replayed" ? 200 : 201);
  },
);

/**
 * #243 — REST hooks, which is how Zapier and Make actually work.
 *
 * A connector creates a subscription when somebody turns a Zap on, and removes
 * it when they turn it off, using the credential the customer pasted in.
 * Without these two routes every such integration either could not be built or
 * required handing over a login.
 *
 * Bounded twice, and both bounds matter:
 *
 * - The address goes through `webhookAddressRejection`, the same SSRF gate the
 *   settings screen uses. A connector is not more trusted than a person.
 * - The endpoint records WHICH KEY made it, and a key may only remove its own.
 *   Scoping to the key's creator instead would let a Zap tear down a webhook
 *   the same person set up by hand in Settings, or one belonging to a
 *   different Zap — invisible until the messages stop arriving.
 */
publicApiRoutes.post(
  `${PUBLIC_API_BASE}/webhooks`,
  requireScope("webhooks:manage"),
  requireCapability("settings.manage"),
  notWhileStopped,
  async (c) => {
    const body = await parseJsonBody(c, subscribeSchema);

    /*
     * #581 — the key must be able to READ what it is asking to be sent.
     *
     * `webhooks:manage` alone was a read-everything scope: refused by
     * GET /public/v1/messages, and then handed every message body, both
     * phone numbers and every voicemail transcript by subscribing to them
     * instead.
     *
     * The two gates above do not close this and cannot. `requireCapability`
     * asks about the ROLE OF THE PERSON WHO MINTED THE KEY, so a key
     * narrowed to nothing still passes it — which is the exact failure the
     * two-gate design exists to prevent, and it defeats the invariant this
     * feature's own migration is named for.
     *
     * The refusal NAMES the missing scope. "Forbidden" teaches a connector
     * author nothing, and the next thing they try is a broader key.
     */
    const missing = missingWebhookScopes(
      body.events,
      c.get("apiKeyScopes") ?? [],
    );
    if (missing.length > 0) {
      return errorResponse(
        c,
        "forbidden",
        `This API key cannot subscribe to those events without the ${ 
          missing.join(", ") 
          }${missing.length > 1 ? " scopes." : " scope."}`,
      );
    }

    const env = getEnv(c.env);
    const rejection = webhookAddressRejection(env, body.url);
    if (rejection) {
      // The catalogue key would be noise to a machine, so the public surface
      // says the rule in words. The clients get the key; a connector gets a
      // sentence its logs can carry.
      return errorResponse(
        c,
        "validation_failed",
        `That address cannot receive deliveries (${rejection}).`,
      );
    }

    const db = getDb(env);
    const companyId = c.get("companyId");
    const endpointId = crypto.randomUUID();
    const secret = `whsec_${[...crypto.getRandomValues(new Uint8Array(32))]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("")}`;

    const { data, error } = await db
      .from("webhook_endpoints")
      .insert({
        id: endpointId,
        company_id: companyId,
        url: body.url,
        description: body.description ?? null,
        events: body.events,
        ...(await sealSigningSecret(env, { companyId, endpointId }, secret)),
        created_by: c.get("userId"),
        created_by_api_key_id: c.get("apiKeyId") ?? null,
      })
      .select("id,url,events,active,created_at")
      .limit(1);

    if (error) {
      if (error.message.includes("webhook endpoint cap reached")) {
        return errorResponse(
          c,
          "conflict",
          `A workspace may have at most ${WEBHOOK_ENDPOINT_CAP} webhook endpoints.`,
          { key: "apiRefusals.webhookLimit", vars: { limit: String(WEBHOOK_ENDPOINT_CAP) } },
        );
      }
      throw new Error(`public webhook subscribe failed: ${error.message}`);
    }

    const [row] = (data as unknown as Record<string, unknown>[]);
    return c.json({ ...row, secret_once: secret }, 201);
  },
);

publicApiRoutes.delete(
  `${PUBLIC_API_BASE}/webhooks/:id`,
  requireScope("webhooks:manage"),
  requireCapability("settings.manage"),
  async (c) => {
    const id = pathUuid(c, "id");
    const db = getDb(getEnv(c.env));

    const removed = unwrap<{ id: string }[]>(
      await db
        .from("webhook_endpoints")
        .delete()
        .eq("company_id", c.get("companyId"))
        .eq("id", id)
        // The bound that makes this safe. An endpoint a person created in
        // Settings has a NULL here and can never match, so it is unreachable
        // from the public API by construction rather than by a check somebody
        // could forget.
        .eq("created_by_api_key_id", c.get("apiKeyId") ?? "")
        .select("id"),
      "public webhook unsubscribe",
    );

    if (!removed[0]) {
      return errorResponse(
        c,
        "not_found",
        "No such webhook, or it was not created by this key.",
      );
    }
    return c.body(null, 204);
  },
);
