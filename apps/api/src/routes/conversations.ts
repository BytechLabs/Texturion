/**
 * Conversation routes (SPEC §6, §7) — all any-active-member per the §10
 * matrix. POST /v1/conversations (outbound-first compose) belongs to the
 * messaging track and is NOT defined here.
 *
 *   GET    /v1/conversations                 cursor list on
 *          (last_message_at, id) DESC, default 25; filters status,
 *          assigned_user_id, tag_id, is_spam, unread, q — served by the
 *          api_list_conversations SQL function (the per-user `unread`
 *          anti-join is inexpressible in PostgREST). Rows embed contact,
 *          tags, unread, and `last_message` ({ id, direction, body ≤160,
 *          created_at, has_attachments } | null) — the G4 snippet source.
 *   GET    /v1/conversations/:id             conversation + contact + tags +
 *          embedded first page of messages ({ data, next_cursor }, 50/page,
 *          attachments summarized per message).
 *   PATCH  /v1/conversations/:id             { status?, assigned_user_id?,
 *          is_spam? } — closed_at set/cleared with status; mark-as-spam
 *          forces closed (§6); one conversation_events row per changed field.
 *   POST   /v1/conversations/:id/notes       { body } → messages row with
 *          direction='note' (SPEC §6: notes ARE messages rows — they thread,
 *          search, paginate for free; status NULL per messages_note_status).
 *   POST   /v1/conversations/:id/read        upsert conversation_reads.
 *   DELETE /v1/conversations/:id/read        drop the caller's watermark row
 *          (mark unread — the conversation counts as unread again everywhere).
 *   POST   /v1/conversations/:id/snooze      { until, note? } — defer the
 *          thread out of THIS member's default list until `until` (#293). The
 *          list hides deferred threads unless asked (`?snoozed=only|all`),
 *          `?awaiting=only` narrows to threads nobody has replied to (#508), and
 *          an inbound message clears every member's deferral in the database.
 *   DELETE /v1/conversations/:id/snooze      bring it back now, idempotent.
 *   PUT    /v1/conversations/:id/mute        { until: ISO | null } or
 *          { duration: '1h'|'8h'|'1w'|'forever' }: silence push and email for
 *          THIS member on this thread (#694). A ring, an @mention and an
 *          assignment still get through. Returns the member's state.
 *   DELETE /v1/conversations/:id/mute        unmute, idempotent.
 *   PUT    /v1/conversations/:id/follow      hear about every message here
 *          even when it is assigned to someone else.
 *   DELETE /v1/conversations/:id/follow      stop following, idempotent.
 *   GET    /v1/conversations/:id/events      audit timeline, cursor list.
 *   POST   /v1/conversations/:id/tags        { tag_id } | { name }
 *          (create-on-attach).
 *   DELETE /v1/conversations/:id/tags/:tag_id detach.
 */
import type { BusinessHours, HoursException, VoicemailIntake } from "@loonext/shared";
import {
  companySettingDefault,
  hasBusinessHours,
  resolveLocale,
  roleHasCapability,
  shouldOfferThreadSummary,
  stateMachines,
  TAGS_PER_WORKSPACE,
  voicemailTaskDraft,
  WORK_PHASES,
} from "@loonext/shared";
import {
  CALL_WRAPUP_FEATURE_SPEC,
  CALL_WRAPUP_MAX_BYTES,
  sanitizeWrapUp,
  shouldTranscribeWrapUp,
} from "../ai/call-wrapup";
import { runAiFeature } from "../ai/run";
import {
  fallbackTranscriptInput,
  transcriptInput,
  transcriptText,
  VOICEMAIL_TRANSCRIPT_FALLBACK_MODEL,
  VOICEMAIL_TRANSCRIPT_MODEL,
} from "../calls/voicemail-transcript";
import { answerersByCall } from "../calls/answerers";
import { notifyAssigned } from "../notifications/assignment";
import { isMuted } from '../notifications/conversation-prefs';
import type { ConversationMemberPref } from '../notifications/conversation-prefs';
import { recordActivity } from "../activity/record";
import { notifyNoteMention } from "../notifications/mention";
import { mayHoldReference, syncReferences } from "../tasks/references";
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from "zod";

import {
  loadAiSettings,
} from "../ai/settings";
import {
  assertEgressWithinAllowance,
  assertMintRateWithinLimit,
  companyPlanRow,
} from "../attachments/egress";
import { requireCapability } from "../auth/company";
import { recordAuditFromRequest } from "../audit/log";
import { listConversationViewers } from "../auth/conversation-audience";
import { resolveDestinationClock } from "../messaging/destination-clock";
import {
  assertNumberLevel,
  requireConversationAccess,
  resolveNumberAccess,
} from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { ApiError, errorResponse, usedKeyResponse } from "../http/errors";
import { buildPage, encodeCursor } from '../http/pagination';
import type { Cursor } from '../http/pagination';
import { captureUnusableModelOutput, envelopeShape } from '../ai/output';
import { buildSuggestionMessages, parseSuggestionOutput, sanitizeWithReport, shouldSuggest, SUGGEST_REPLY_CONTEXT_MESSAGES, SUGGEST_REPLY_FEATURE_SPEC, SUGGEST_REPLY_MAX_DRAFT_CHARS, SUGGEST_REPLY_MAX_OUTPUT_TOKENS, SUGGEST_REPLY_MODEL, threadTextOf } from '../messaging/reply-suggestions';
import type { SuggestionMessage } from '../messaging/reply-suggestions';
import { buildSummaryMessages, parseSummaryOutput, sanitizeSummary, selectSummaryWindow, THREAD_SUMMARY_CACHE_VERSION, THREAD_SUMMARY_CONTEXT_MESSAGES, THREAD_SUMMARY_FEATURE_SPEC, THREAD_SUMMARY_MAX_OUTPUT_TOKENS, THREAD_SUMMARY_MODEL } from '../messaging/thread-summary';
import type { SummaryLine, SummaryMessage } from '../messaging/thread-summary';
import { reportHandledFailure } from "../observability/capture";
import {
  ATTACHMENT_SIGNED_URL_TTL_SECONDS,
  ATTACHMENTS_BUCKET,
} from "./core/attachments";
import { insertConversationEvents } from './core/events';
import type { ConversationEventRow } from './core/events';
import {
  assertBodyWithinLimit,
  escapeLike,
  executionCtxOf,
  expectOk,
  isUniqueViolation,
  keysetFilter,
  optionalIdempotencyKey,
  parseCursor,
  parseJsonBody,
  parseLimit,
  parseWith,
  pathUuid,
  unwrap,
  unwrapOptional,
} from "./core/http";
import { changeManualOptOut } from "./core/manual-opt-out";
import {
  assertConversationPatchAllowed,
  conversationAllowedActions,
} from "./conversation-actions";
import { signObjects } from "./attachments";
import { assertOwnLeadSource } from "./lead-sources";
import {
  loadMessageTaskFlags,
  loadNoteTaskLinks,
} from "./core/message-tasks";
import { loadNoteFiles } from "./core/note-files";

const MMS_BUCKET = "mms-media";
const MMS_SIGNED_URL_TTL_SECONDS = 3600;

const CONVERSATION_COLUMNS =
  "id,company_id,contact_id,contact_phone_e164,phone_number_id,status,is_spam,assigned_user_id," +
  "pinned_at,pinned_by_user_id,last_message_at,closed_at,created_at,updated_at," +
  // #250: the classifier's suspicion and its reasons. A badge that cannot
  // say WHY is one people learn to ignore, so the signals travel with it.
  "spam_suspected_at,spam_signals," +
  // #414 ask 2 — "visibly flagged in the inbox". Set when a customer replies
  // URGENT; the clients badge the row while the thread is open, and closing
  // the thread is the crew saying it was handled.
  "emergency_at," +
  // #396 — a plain-English opt-out is legally binding, and only the keyword was
  // ever detected. Set when an inbound message READS as one. A warning to
  // whoever replies next, never an opt-out: only the contact can opt out, and
  // only they can lift it, so the product cannot afford to guess on their
  // behalf.
  "opt_out_hint_at,last_outbound_failed_at," +
  // #301 — where this customer came from, and how we came to believe it.
  //
  // The ORIGIN travels with the id and is not optional. A source shown without
  // it is exactly the "inferred source presented as a fact" the issue forbids:
  // "the truck rang" and "a tech says a neighbour sent them" are different
  // kinds of claim, and the picker has to be able to say which this is.
  "lead_source_id,lead_source_origin";

const MESSAGE_COLUMNS =
  "id,conversation_id,direction,body,status,segments,encoding," +
  "sent_by_user_id,error_code,error_reason,error_detail,telnyx_message_id," +
  "done_at,done_by_user_id,pinned_at,pinned_by_user_id,task_id,created_at,edited_at," +
  "automated,automation," +
  "message_attachments(id,content_type,size_bytes)";

const listQuerySchema = z.object({
  status: z.enum(["new", "open", "waiting", "closed"]).optional(),
  assigned_user_id: z.uuid().optional(),
  unassigned: z.enum(["true", "false"]).optional(),
  phone_number_id: z.uuid().toLowerCase().optional(),
  tag_id: z.uuid().optional(),
  is_spam: z.enum(["true", "false"]).optional(),
  unread: z.enum(["true", "false"]).optional(),
  q: z.string().trim().min(1).max(200).optional(),
  // #13 pinned-first: 'only' fetches just pinned threads (pinned_at desc, no
  // cursor); 'exclude' is the main keyset list minus pins; absent = all.
  pinned: z.enum(["only", "exclude"]).optional(),
  // #293 deferral. Absent means 'exclude' — the ordinary inbox does not show
  // what the caller deferred. That default is the whole point of the feature,
  // so it lives in the RPC rather than here; this parameter only exists so a
  // client can ASK for the snoozed view ('only') or opt out entirely ('all').
  snoozed: z.enum(["only", "exclude", "all"]).optional(),
  /**
   * #508: threads still waiting on a first reply — the #388 lead clock, not
   * `status`. The response-time card counts unanswered LEADS, and this is the
   * live set behind that number; `?status=new` was a housekeeping state a
   * reply does not change, so a crew that answers everything and never touches
   * the status dropdown saw every thread under it.
   */
  awaiting: z.enum(["only", "exclude"]).optional(),
});

/**
 * The filter parameters this endpoint accepts, derived from the schema above.
 *
 * Exported for `saved-view-filter-mirror.test.ts`, which checks that a saved
 * view can hold every filter the inbox can be arranged by. `saved-views.ts`
 * claimed that mirror was tested and it was not — and the cost is silent:
 * `sanitizeFilters` DROPS an unknown key, so a filter this endpoint gains and
 * the saved-view table does not is discarded on save, and the view reopens
 * without it. That happened once already, to `awaiting` (#508).
 *
 * Derived rather than listed, because a hand-copied list is the thing that
 * rotted in the first place. `cursor` and `limit` are not here for the same
 * reason they are not in the schema: they are read by `parseCursor` and
 * `parseLimit`, and neither is a filter.
 */
export function conversationListFilterKeys(): string[] {
  return Object.keys(listQuerySchema.shape);
}

const patchSchema = z
  .object({
    status: z.enum(["new", "open", "waiting", "closed"]).optional(),
    assigned_user_id: z.uuid().nullable().optional(),
    is_spam: z.boolean().optional(),
    // #3: pin/unpin a whole conversation to the top of the inbox.
    pinned: z.boolean().optional(),
    // #342: "yes, this is still spam". Answers the review prompt without
    // making the decision permanent again — only literal true has meaning.
    spam_reviewed: z.literal(true).optional(),
    // #250: "this is not spam" against the CLASSIFIER, which is a
    // different sentence from is_spam:false against a person's own mark.
    // Only literal false has meaning — nothing may set a suspicion from
    // outside, because then it would no longer be the machine's opinion.
    spam_suspected: z.literal(false).optional(),
    /**
     * #301: where this customer came from, as a person answered it.
     *
     * Null CLEARS it back to unknown rather than falling back to the line's
     * source — a tech who realises they picked the wrong one needs to be able
     * to say "actually I don't know", and re-deriving from the number would
     * dress that up as a fact again.
     *
     * Setting it is `conversations.note` like everything else on this route,
     * while CREATING a source is owner/admin. A tech who cannot categorise a
     * thread leaves it uncategorised, which is honest; a tech who invents a
     * fifth spelling of "Facebook" makes the report wrong in a way nobody
     * notices (#298's argument about tags, applied to the report's axis).
     */
    lead_source_id: z.uuid().nullable().optional(),
  })
  .refine(
    (body) =>
      body.status !== undefined ||
      "assigned_user_id" in body ||
      body.is_spam !== undefined ||
      body.pinned !== undefined ||
      body.spam_reviewed === true ||
      body.spam_suspected === false ||
      "lead_source_id" in body,
    { error: "Provide at least one field to update." },
  );

// An attachment-only note is valid: its files upload separately (POST
// /v1/attachments) against the returned note id, so the body may be empty at
// create time. The client enforces "text OR at least one staged file"; the
// server has no attachment context here, so there is no body-required refine.
const noteSchema = z.object({
  body: z.string().max(4096),
  // TASKS-V2 (D17 D-D): an optional link to a task in THIS conversation. A
  // note composed from the task drawer sets this so the note appears both
  // interwoven in the thread AND collected in the task's activity timeline.
  // Validated below to belong to the same conversation + company (422 else).
  task_id: z.uuid().optional(),
  // Teammates named in the body. Capped so one note cannot fan out past the
  // delivery ceiling and silently drop recipients; a crew note that needs more
  // than ten named people wanted the whole team, which assignment already does.
  mention_user_ids: z.array(z.uuid()).max(10).optional(),
  // #294: whether the photos on this note show how the job looked on arrival or
  // how it was left. On the NOTE rather than on each file, because D28 keeps a
  // task's attachments a derived view and a per-file label would be the third
  // upload path it removed. Absent is the common case and means neither.
  work_phase: z.enum(WORK_PHASES).optional(),
});

// The composer's in-progress text, so the drafts can FINISH what the person
// started rather than talk past it. Optional: an empty composer asks for a
// reply from scratch. Generous ceiling; truncated to the model input cap.
const replySuggestionSchema = z
  .object({
    draft: z.string().max(4096).optional(),
  })
  .strict();

const attachTagSchema = z
  .object({
    tag_id: z.uuid().optional(),
    name: z.string().trim().min(1).max(80).optional(),
  })
  .refine((body) => (body.tag_id === undefined) !== (body.name === undefined), {
    error: "Provide exactly one of tag_id or name.",
  });

type Db = ReturnType<typeof getDb>;

/** Company-scoped conversation fetch — the tenant-isolation gate (§10). */
async function findConversation(
  db: Db,
  companyId: string,
  id: string,
): Promise<Record<string, unknown> | null> {
  const rows = unwrap<unknown>(
    await db
      .from("conversations")
      .select(CONVERSATION_COLUMNS)
      .eq("company_id", companyId)
      .eq("id", id)
      // #691: a conversation in the Trash is gone to every route that finds one.
      .is("deleted_at", null)
      .limit(1),
    "conversation lookup",
  ) as Record<string, unknown>[];
  return rows[0] ?? null;
}

export const conversationsRoutes = new Hono<AppEnv>();

conversationsRoutes.get("/conversations", requireCapability("conversations.read"), async (c) => {
  const textableOnly = c.req.query("textable") === "true";
  if (textableOnly && !roleHasCapability(c.get("role"), "conversations.send")) {
    return c.json({ data: [], next_cursor: null });
  }
  const query = parseWith(listQuerySchema, {
    status: c.req.query("status"),
    assigned_user_id: c.req.query("assigned_user_id"),
    unassigned: c.req.query("unassigned"),
    phone_number_id: c.req.query("phone_number_id"),
    tag_id: c.req.query("tag_id"),
    is_spam: c.req.query("is_spam"),
    unread: c.req.query("unread"),
    q: c.req.query("q"),
    pinned: c.req.query("pinned"),
    snoozed: c.req.query("snoozed"),
    awaiting: c.req.query("awaiting"),
  });
  const unassigned = query.unassigned === "true";
  if (unassigned && query.assigned_user_id !== undefined) {
    throw new ApiError("validation_failed", "Choose an assignee or Unassigned.");
  }
  const limit = parseLimit(c, 25, 100);
  const cursor = parseCursor(c);

  const db = getDb(getEnv(c.env));
  const companyId = c.get("companyId");
  // #106: a restricted member's inbox only lists conversations on numbers they
  // can see (null = unrestricted, the common owner/admin/no-rules path).
  const access = await resolveNumberAccess(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
  });
  const lineId = query.phone_number_id;
  if (lineId !== undefined) {
    const level = access.levelFor(lineId);
    const line = level === "none" || (textableOnly && level !== "text")
      ? null
      : unwrapOptional<{ id: string }>(
          await db.from("phone_numbers")
            .select("id")
            .eq("company_id", companyId)
            .eq("id", lineId)
            .maybeSingle(),
          "conversations line",
        );
    if (line === null) {
      throw new ApiError("validation_failed", "Choose a line you can access.");
    }
  }
  const rows = unwrap<Record<string, unknown>[]>(
    await db.rpc("api_list_conversations", {
      p_company_id: companyId,
      p_user_id: c.get("userId"),
      p_limit: limit + 1,
      p_status: query.status ?? null,
      p_assigned_user_id: query.assigned_user_id ?? null,
      p_unassigned: unassigned,
      p_phone_number_id: lineId ?? null,
      p_tag_id: query.tag_id ?? null,
      p_is_spam: query.is_spam === "true",
      p_unread: query.unread === "true",
      p_q: query.q === undefined ? null : escapeLike(query.q),
      p_cursor_ts: cursor?.ts ?? null,
      p_cursor_id: cursor?.id ?? null,
      p_pinned: query.pinned ?? null,
      p_hidden_number_ids: textableOnly ? access.nonTextNumberIds : access.hiddenNumberIds,
      p_snoozed: query.snoozed ?? "exclude",
      // Unset means no filter, unlike `snoozed`: the ordinary inbox shows
      // answered and unanswered alike, and only a caller who came from the
      // response-time card is asking the narrower question.
      p_awaiting: query.awaiting ?? null,
    }),
    "conversations list",
  );
  // #694: a light flag on each row so the list can show the muted icon. One
  // read for the page, scoped to the caller; the RPC is left alone.
  const flagged = await withMemberFlags(
    db,
    c.get("companyId"),
    c.get("userId"),
    rows as { id: string; last_message_at: string }[],
  );
  // #722: what this member may do to each row, from the row already in hand.
  const role = c.get("role");
  const withActions = flagged.map((row) => ({
    ...row,
    allowed_actions: conversationAllowedActions(
      row as unknown as { status: string; is_spam: boolean },
      role,
    ),
  }));
  return c.json(buildPage(withActions, limit, "last_message_at"));
});

/**
 * POST /v1/conversations/bulk (#275) — one action, every conversation matching
 * either a list of ids or the CURRENT FILTER.
 *
 * The filter mode is the one that matters. "Select all 340
 * archived-and-untagged" is what a person coming back from a week off actually
 * wants; selecting only the loaded page while implying more is the trap #275
 * names. So the client sends the FILTER, not 340 ids, and the server resolves it
 * — which also means it resolves under the #106 deny list rather than trusting a
 * list the client assembled.
 *
 * Everything else lives in `api_bulk_conversations`, deliberately: the access
 * filter, the cap, the per-row results and the prior values for undo all have to
 * be identical across six actions, and a route that reimplemented any of them per
 * action is how the seventh action gets one wrong. The route's whole job is to
 * validate shape and hand over.
 *
 * THERE IS NO BULK SEND, and the zod enum below is the second of two gates (the
 * SQL enum is the first). Multi-select plus a compose box is a mass-texting tool,
 * and that is a product this company has deliberately not built: it is the
 * fastest route to carrier filtering, CASL exposure, and destroying the number
 * reputation the business depends on.
 *
 * Member-level (not admin): closing and reading your own inbox in bulk is
 * ordinary daily work. The per-number deny list is what limits reach, not a role.
 */
/**
 * #275: what `api_bulk_conversations` returns. `previous` is opaque here on
 * purpose — the RPC decides which field an action needs to record, and the client
 * hands the same object straight back to build the undo, so the Worker has no
 * business narrowing it.
 */
interface BulkResult {
  action?: string;
  matched?: number;
  applied?: { id: string; previous: Record<string, unknown> }[];
  failed?: { id: string; reason: string }[];
  capped?: boolean;
  error?: string;
}

const bulkSchema = z
  .object({
    action: z.enum([
      "mark_read",
      "set_status",
      "assign",
      "set_spam",
      "add_tag",
      "remove_tag",
    ]),
    /** Explicit selection. Omit to act on everything matching `filter`. */
    ids: z.array(z.uuid()).min(1).max(1000).optional(),
    /** Select-all-matching. Same field names as GET /v1/conversations. */
    filter: z
      .object({
        status: z.enum(["new", "open", "waiting", "closed"]).optional(),
        assigned_user_id: z.uuid().optional(),
        unassigned: z.boolean().optional(),
        phone_number_id: z.uuid().optional(),
        tag_id: z.uuid().optional(),
        is_spam: z.boolean().optional(),
        unread: z.boolean().optional(),
        snoozed: z.enum(["only", "exclude", "all"]).optional(),
        awaiting: z.enum(["only", "exclude"]).optional(),
        q: z.string().trim().min(1).max(200).optional(),
      })
      .optional(),
    target_user_id: z.uuid().nullable().optional(),
    target_tag_id: z.uuid().optional(),
    target_status: z.enum(["new", "open", "waiting", "closed"]).optional(),
    target_spam: z.boolean().optional(),
  })
  .refine((body) => body.ids !== undefined || body.filter !== undefined, {
    // Neither means "every conversation in the company", which no UI should be
    // able to ask for by omitting a field.
    error: "Provide ids or filter.",
  });

conversationsRoutes.post(
  "/conversations/bulk",
  requireCapability("conversations.note"),
  async (c) => {
    const body = parseWith(bulkSchema, await c.req.json().catch(() => ({})));
    const db = getDb(getEnv(c.env));
    const access = await resolveNumberAccess(db, {
      companyId: c.get("companyId"),
      userId: c.get("userId"),
      role: c.get("role"),
    });

    const result = unwrap<BulkResult>(
      await db.rpc("api_bulk_conversations", {
        p_company_id: c.get("companyId"),
        p_user_id: c.get("userId"),
        p_action: body.action,
        p_ids: body.ids ?? null,
        p_status: body.filter?.status ?? null,
        p_assigned_user_id: body.filter?.assigned_user_id ?? null,
        p_tag_id: body.filter?.tag_id ?? null,
        p_is_spam: body.filter?.is_spam ?? false,
        p_unread: body.filter?.unread ?? false,
        p_q: body.filter?.q === undefined ? null : escapeLike(body.filter.q),
        p_target_user_id: body.target_user_id ?? null,
        p_target_tag_id: body.target_tag_id ?? null,
        p_target_status: body.target_status ?? null,
        p_target_spam: body.target_spam ?? null,
        p_hidden_number_ids: access.hiddenNumberIds,
        p_snoozed: body.filter?.snoozed ?? "exclude",
        p_awaiting: body.filter?.awaiting ?? null,
        p_unassigned: body.filter?.unassigned ?? false,
        p_phone_number_id: body.filter?.phone_number_id ?? null,
      }),
      "bulk conversations",
    );

    // The RPC validates argument coherence too (an assign with no target across a
    // whole filter, a set_status with no status) and says so the same way every
    // other gate does.
    if (result && "error" in result && result.error === "validation_failed") {
      throw new ApiError(
        "validation_failed",
        "That bulk action is missing something it needs.",
      );
    }

    // #572: the RPC now also refuses a target that belongs to another workspace —
    // a tag from somewhere else (which lands above as validation_failed) or an
    // assignee who is not an active member. Mapped with the same words the
    // single-row and bulk-task paths use, because it is the same refusal.
    //
    // Without this arm the RPC's answer fell through and the route returned 200
    // with an `error` key in the body, then read `applied` off it as if the call
    // had worked.
    if (result && "error" in result && result.error === "not_member") {
      throw new ApiError(
        "validation_failed",
        "target_user_id: not an active member of this company.",
      );
    }

    // #515: one alert for the whole selection, sized by what actually applied
    // rather than by what was requested — a filter arm can match rows the RPC
    // then refuses, and telling somebody they were given 40 threads when they
    // were given 6 is worse than saying nothing.
    if (body.action === "assign" && body.target_user_id) {
      const applied = result?.applied?.length ?? 0;
      const env = getEnv(c.env);
      const notify = notifyAssigned(env, {
        kind: "conversation_bulk",
        companyId: c.get("companyId"),
        count: applied,
        actorUserId: c.get("userId"),
        assigneeUserId: body.target_user_id,
      }).catch((error: unknown) => reportHandledFailure(env, "bulk-assignment-alert", error));
      const ctx = executionCtxOf(c);
      if (ctx) ctx.waitUntil(notify);
      else await notify;
    }

    await recordBulkConversationActivity(
      db,
      c.get("companyId"),
      c.get("userId"),
      body,
      result,
    );

    return c.json(result);
  },
);

/**
 * #714: the bulk RPC changes conversations without writing conversation events,
 * so each row it actually changed is recorded here, on its own number.
 */
async function recordBulkConversationActivity(
  db: ReturnType<typeof getDb>,
  companyId: string,
  userId: string,
  body: z.infer<typeof bulkSchema>,
  result: BulkResult | null,
): Promise<void> {
  const applied = result?.applied ?? [];
  if (applied.length === 0) return;
  if (
    !["assign", "set_status", "set_spam", "add_tag", "remove_tag"].includes(body.action)
  ) {
    return;
  }
  const rows = unwrap<{ id: string; phone_number_id: string | null }[]>(
    await db
      .from("conversations")
      .select("id,phone_number_id")
      .eq("company_id", companyId)
      .in(
        "id",
        applied.map((row) => row.id),
      ),
    "bulk activity numbers",
  );
  const numberOf = new Map(rows.map((row) => [row.id, row.phone_number_id]));
  let tagName: string | null = null;
  if (body.target_tag_id) {
    const tag = unwrap<{ name: string }[]>(
      await db
        .from("tags")
        .select("name")
        .eq("company_id", companyId)
        .eq("id", body.target_tag_id)
        .limit(1),
      "bulk tag name",
    );
    tagName = tag[0]?.name ?? null;
  }
  for (const row of applied) {
    const {previous} = row;
    let kind: "assigned" | "unassigned" | "edited" | "tagged" | "untagged" | null;
    let payload: Record<string, unknown>;
    if (body.action === "assign") {
      if ((previous.assigned_user_id ?? null) === (body.target_user_id ?? null)) continue;
      kind = body.target_user_id ? "assigned" : "unassigned";
      payload = {
        from_user_id: previous.assigned_user_id ?? null,
        to_user_id: body.target_user_id ?? null,
      };
    } else if (body.action === "set_status") {
      if (previous.status === body.target_status) continue;
      kind = "edited";
      payload = { field: "status", from: previous.status, to: body.target_status };
    } else if (body.action === "set_spam") {
      if (Boolean(previous.is_spam) === Boolean(body.target_spam)) continue;
      kind = "edited";
      payload = { field: "spam", to: Boolean(body.target_spam) };
    } else if (body.action === "add_tag") {
      if (previous.had_tag === true) continue;
      kind = "tagged";
      payload = { tag_id: body.target_tag_id, name: tagName };
    } else {
      if (previous.had_tag !== true) continue;
      kind = "untagged";
      payload = { tag_id: body.target_tag_id, name: tagName };
    }
    await recordActivity(db, {
      companyId,
      recordType: "conversation",
      recordId: row.id,
      kind,
      actorUserId: userId,
      payload,
      conversationId: row.id,
      phoneNumberId: numberOf.get(row.id) ?? null,
    });
  }
}

/**
 * GET /v1/conversations/:id/pinned (#13 part 2) — the conversation's COMPLETE
 * set of pinned messages (pinned_at desc), independent of which thread pages
 * are loaded, so the in-thread "Pinned" banner shows every pin. Company-scoped
 * (§10): a conversation outside the caller's company simply reads as empty.
 */
conversationsRoutes.get(
  "/conversations/:id/pinned",
  requireCapability("conversations.read"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));
    await requireConversationAccess(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      conversationId: id,
      need: "read",
    });

    // Same projection + serialization as the thread list (attachments embedded
    // via PostgREST). `select("*")` here previously dragged the body_tsv
    // tsvector over the wire AND — because messageJson spreads the whole row —
    // leaked the internal columns the thread list deliberately omits
    // (provider_cost COGS, company_id, idempotency_key). Naming the columns
    // fixes both and makes the pinned message shape identical to the thread's.
    const rows = unwrap<unknown>(
      await db
        .from("messages")
        .select(MESSAGE_COLUMNS)
        .eq("company_id", companyId)
        .eq("conversation_id", id)
        .is("deleted_at", null)
        .not("pinned_at", "is", null)
        .order("pinned_at", { ascending: false }),
      "pinned messages",
    ) as (Record<string, unknown> & { id: string; message_attachments: unknown[] })[];
    const noteFiles = await loadNoteFiles(db, companyId, rows);
    return c.json({
      data: rows.map(({ message_attachments, ...message }) => ({
        ...message,
        attachments: noteFiles.get(message.id) ?? message_attachments,
      })),
    });
  },
);

conversationsRoutes.get(
  "/conversations/:id/messages/search",
  requireCapability("conversations.read"),
  async (c) => {
    const conversationId = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const query = c.req.query("q")?.trim() ?? "";
    if (query.length === 0 || query.length > 200) {
      throw new ApiError("validation_failed", "Enter 1 to 200 characters to search this conversation.");
    }
    const db = getDb(getEnv(c.env));
    await requireConversationAccess(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      conversationId,
      need: "read",
    });
    const rows = unwrap<{ id: string; created_at: string }[]>(
      await db.rpc("api_find_thread_messages", { p_company: companyId, p_thread: conversationId, p_query: query }),
      "find messages in conversation",
    );
    return c.json({ data: rows.slice(0, 50), truncated: rows.length > 50 });
  },
);

conversationsRoutes.get(
  "/conversations/:id",
  requireCapability("conversations.read"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const userId = c.get("userId");
    const db = getDb(getEnv(c.env));

    interface ConversationDetailRow {
      [key: string]: unknown;
      contacts: Record<string, unknown> | null;
      conversation_tags: { tags: Record<string, unknown> | null }[];
      companies?: { timezone?: string | null } | null;
    }
    const messageLimit = 50;
    interface MessageRow {
      id: string;
      created_at: string;
      [key: string]: unknown;
      message_attachments: unknown[];
    }

    // Every read here needs only the conversation id, so they leave together.
    // Nothing they return is used until the #106 check below has passed.
    const [
      conversationRows,
      messageRows,
      snoozeRows,
      memberPrefRows,
      alertRows,
      access,
    ] = await Promise.all([
      db
        .from("conversations")
        .select(
          `${CONVERSATION_COLUMNS},` +
            // #225: `timezone` rides along so the clock below resolves without
            // a second query — the contact override is the top rung of the
            // D49 ladder and we are already reading this row.
            //
            // #228: and `locale` for the same reason. The on-my-way text is
            // composed by the CLIENT and sent as an ordinary message, so the
            // client is what has to know which language the customer reads —
            // every other automated body is picked server-side. Same row, no
            // second query.
            "contacts(id,name,phone_e164,address,notes,consent_source,consent_at,deleted_at,timezone,locale)," +
            "conversation_tags(tags(id,name,color))," +
            // The ladder's bottom rung, so the clock never reads companies itself.
            "companies(timezone)",
        )
        .eq("company_id", companyId)
        .eq("id", id)
        .is("deleted_at", null)
        .limit(1),
      db
        .from("messages")
        .select(MESSAGE_COLUMNS)
        .eq("company_id", companyId)
        .eq("conversation_id", id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(messageLimit + 1),
      // #293: whether THIS member has deferred it, so the header can offer
      // "bring it back" rather than the thread quietly re-hiding itself the next
      // time the list loads. Reading it here rather than from the list row means
      // a thread opened from search or a deep link knows too.
      db
        .from("conversation_snoozes")
        .select("until,note,kind")
        .eq("company_id", companyId)
        .eq("conversation_id", id)
        .eq("user_id", userId)
        .gt("until", new Date().toISOString())
        .limit(1),
      db
        .from("conversation_member_prefs")
        .select("user_id,muted,muted_until,followed")
        .eq("company_id", companyId)
        .eq("conversation_id", id)
        .eq("user_id", userId)
        .limit(1),
      // #244: an after-hours page on this thread that nobody has claimed.
      //
      // Read HERE rather than from a separate endpoint, because the banner is
      // part of the thread's state: a client that had to ask a second time would
      // render the thread first and the "somebody needs to call these people
      // back" strip a moment later, which is the wrong order for the one message
      // on the screen that is time-critical.
      //
      // Only the newest, and only while it is unacknowledged. An acknowledged
      // alert is history: the crew can see who took it in the timeline, and a
      // banner that lingers after somebody claimed it trains people to ignore
      // banners.
      db
        .from("alert_escalations")
        .select("id,kind,on_call_user_id,created_at")
        .eq("company_id", companyId)
        .eq("conversation_id", id)
        .is("acknowledged_at", null)
        .order("created_at", { ascending: false })
        .limit(1),
      resolveNumberAccess(db, { companyId, userId, role: c.get("role") }),
    ]);
    const [row] = unwrap<unknown>(
      conversationRows,
      "conversation lookup",
    ) as ConversationDetailRow[];
    if (!row) {
      return errorResponse(c, "not_found", "No such conversation.");
    }

    // #106: hidden numbers 404; the level rides the payload as `viewer_level`
    // so the composer can gate its SMS mode ('note' = notes-only member).
    const viewerLevel = access.levelFor(row.phone_number_id as string | null);
    if (viewerLevel === "none") {
      throw new ApiError("not_found", "No such conversation.");
    }

    const messagesPage = buildPage(
      unwrap<unknown>(messageRows, "messages page") as MessageRow[],
      messageLimit,
      "created_at",
    );
    const [memberPref] = unwrap<ConversationMemberPref[]>(
      memberPrefRows,
      "conversation member prefs lookup",
    );
    const [snooze] = unwrap<
      { until: string; note: string | null; kind: string }[]
    >(snoozeRows, "conversation snooze lookup");
    const openAlerts = unwrap<
      { id: string; kind: string; on_call_user_id: string | null; created_at: string }[]
    >(alertRows, "open alert lookup");

    const { contacts, conversation_tags, companies, ...conversation } = row;
    const contact = contacts as
      | { phone_e164?: string; timezone?: string | null }
      | null;
    const pagedUserId = openAlerts[0]?.on_call_user_id;

    const threadPhone = typeof conversation.contact_phone_e164 === "string"
      ? conversation.contact_phone_e164
      : null;
    const destination = threadPhone ?? contact?.phone_e164;
    const [promoted, taskLinks, noteFiles, clock, pagedProfiles, optOutState] = await Promise.all([
      // D17/T5.1: which messages have a live task over them (the stone task
      // indicator). TASKS-V2 D-D: the linked task { id, title } for task-linked
      // notes (the "on: <title>" chip).
      loadMessageTaskFlags(
        db,
        companyId,
        messagesPage.data.map((message) => message.id),
      ),
      loadNoteTaskLinks(
        db,
        companyId,
        messagesPage.data
          .map((message) => message.task_id)
          .filter((v): v is string => typeof v === "string"),
      ),
      loadNoteFiles(db, companyId, messagesPage.data),
      // #225 / D49: what time it is where they are, resolved by the SAME module
      // the send gate uses. The composer saying "9:42pm their time" and the gate
      // deciding whether a send needs confirming must not be able to disagree:
      // a hint that says one thing while the gate does another is worse than no
      // hint, because the person stops believing the next one.
      destination
        ? resolveDestinationClock(db, {
            companyId,
            phoneE164: destination,
            contactTimezone: contact?.timezone ?? null,
            companyTimezone: companies?.timezone ?? undefined,
          })
        : null,
      // The paged member's NAME, resolved here (#482). "Dana was told first" is
      // what makes the banner worth reading; a bare uuid is not, and having three
      // clients each fetch the roster to answer it would be three requests for
      // one word on a strip that is absent from almost every thread.
      //
      // Only when there IS an alert, so the common path skips it.
      pagedUserId
        ? db
            .from("profiles")
            .select("display_name")
            .eq("user_id", pagedUserId)
            .limit(1)
        : null,
      threadPhone ? readPhoneOptOutState(db, companyId, threadPhone) : null,
    ]);
    const onCallName = pagedProfiles
      ? unwrap<{ display_name: string }[]>(
          pagedProfiles,
          "alert paged-member name",
        )[0]?.display_name || null
      : null;

    return c.json({
      ...conversation,
      ...(optOutState?.ok
        ? { opted_out: optOutState.optOut !== null, opt_out_source: optOutState.optOut?.source ?? null }
        : {}),
      viewer_level: viewerLevel,
      // #722: the status moves and the spam/trash actions this member may
      // make now, from the shared machines.
      allowed_actions: conversationAllowedActions(
        conversation as { status: string; is_spam: boolean },
        c.get("role"),
      ),
      // Null is the answer on nearly every thread, which is why it is a small
      // object rather than a nested list.
      open_alert: openAlerts[0]
        ? { ...openAlerts[0], on_call_name: onCallName }
        : null,
      // #293: the caller's own deferral, same field names the list rows carry,
      // plus the kind — the list cannot tell "back Thursday" from "chase them
      // Thursday", and in the thread that is the difference between a reminder
      // and a nap.
      snoozed_until: snooze?.until ?? null,
      snooze_note: snooze?.note ?? null,
      snooze_kind: snooze?.kind ?? null,
      // #694: the caller's own mute and follow. `muted` is false once the
      // deadline has passed, so a client never shows a mute that has ended.
      ...memberState(memberPref),
      contact: contacts,
      // Null only for a conversation with no contact row, which the schema
      // does not allow — but a thread that fails to open because the clock
      // could not be resolved would be a poor trade for a hint.
      destination_clock: clock
        ? {
            timezone: clock.timezone,
            source: clock.source,
            local_hour: clock.localHour,
            quiet: clock.quiet,
          }
        : null,
      tags: conversation_tags
        .map((entry) => entry.tags)
        .filter((tag) => tag !== null),
      messages: {
        data: messagesPage.data.map(
          ({ message_attachments, ...message }) => ({
            ...message,
            attachments: noteFiles.get(message.id) ?? message_attachments,
            // #722: a note has no status and so no actions.
            allowed_actions:
              message.status === null
                ? []
                : stateMachines.allowedActions(
                    stateMachines.messageMachine,
                    message.status as stateMachines.MessageState,
                    c.get("role"),
                  ),
            has_task: promoted.has(message.id),
            promoted_task: promoted.get(message.id)?.[0] ?? null,
            promoted_tasks: promoted.get(message.id) ?? [],
            task:
              typeof message.task_id === "string"
                ? taskLinks.get(message.task_id) ?? null
                : null,
          }),
        ),
        next_cursor: messagesPage.next_cursor,
      },
    });
  },
);

conversationsRoutes.patch(
  "/conversations/:id",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const body = await parseJsonBody(c, patchSchema);
    const companyId = c.get("companyId");
    const userId = c.get("userId");
    const db = getDb(getEnv(c.env));

    const current = await findConversation(db, companyId, id);
    if (!current) {
      return errorResponse(c, "not_found", "No such conversation.");
    }

    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: current.phone_number_id as string | null,
      need: "note",
    });

    // #722: a status move or spam flip must be one the shared machines offer
    // this member for the conversation as it stands.
    assertConversationPatchAllowed(
      current as { status: string; is_spam: boolean },
      c.get("role"),
      body,
    );

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = {};

    // #301: a person's answer about where this customer came from.
    //
    // The origin moves with it, and that is the honest half: 'manual' says a
    // human told us, which is what lets the report separate "attributed" from
    // "we guessed". Clearing sets both back to null together — the column's
    // CHECK requires it, and so does the meaning: a source with no story about
    // where it came from is exactly the inferred-source-as-fact #301 forbids.
    if ("lead_source_id" in body) {
      const sourceId = body.lead_source_id ?? null;
      if (sourceId !== null) await assertOwnLeadSource(c, sourceId);
      patch.lead_source_id = sourceId;
      patch.lead_source_origin = sourceId === null ? null : "manual";
      patch.lead_source_set_by = sourceId === null ? null : userId;
    }
    /** #515: who this thread was just handed to, if anybody. */
    let handedTo: string | null = null;
    const events: ConversationEventRow[] = [];
    const event = (
      type: ConversationEventRow["type"],
      payload: Record<string, unknown>,
    ) =>
      events.push({
        company_id: companyId,
        conversation_id: id,
        actor_user_id: userId,
        type,
        payload,
      });

    if (body.status !== undefined && body.status !== current.status) {
      patch.status = body.status;
      patch.closed_at = body.status === "closed" ? now : null;
      event("status_changed", { from: current.status, to: body.status });
    }

    if (body.is_spam !== undefined && body.is_spam !== current.is_spam) {
      patch.is_spam = body.is_spam;
      if (body.is_spam) {
        // "Mark as spam" sets is_spam AND closes the thread (SPEC §6); the
        // forced close overrides any status in the same request. Un-spam only
        // clears the flag — the conversation stays closed.
        patch.status = "closed";
        patch.closed_at = (current.closed_at) ?? now;
        event("spam_marked", { forced_status: "closed" });
      } else {
        // #342: un-marking clears the review watermark too. The next mark
        // starts a fresh count rather than inheriting a confirmation that was
        // about different messages.
        patch.spam_reviewed_at = null;
        event("spam_unmarked", {});
      }
    }

    // #342: confirming a mark. Deliberately AFTER the is_spam branch, so a
    // request that does both ends with the confirmation — and deliberately
    // not an event: it is a "no change" answer, and a timeline row per
    // dismissal would be the noise this feature exists to avoid.
    if (body.spam_reviewed === true && current.is_spam) {
      patch.spam_reviewed_at = now;
    }

    // #250: the crew looked and it is a real customer. Clearing both the
    // stamp and the reasons is what makes the badge disappear, and it must
    // survive the next inbound from the same sender — which it does,
    // because by then the thread has our outbound on it and the classifier
    // treats a relationship as outranking every content signal.
    if (body.spam_suspected === false && current.spam_suspected_at) {
      patch.spam_suspected_at = null;
      patch.spam_signals = null;
    }

    if (
      "assigned_user_id" in body &&
      body.assigned_user_id !== current.assigned_user_id
    ) {
      if (body.assigned_user_id !== null) {
        const members = unwrap<{ id: string }[]>(
          await db
            .from("company_members")
            .select("id")
            .eq("company_id", companyId)
            .eq("user_id", body.assigned_user_id!)
            .is("deactivated_at", null)
            .limit(1),
          "assignee lookup",
        );
        if (members.length === 0) {
          throw new ApiError(
            "validation_failed",
            "assigned_user_id: not an active member of this company.",
          );
        }
      }
      patch.assigned_user_id = body.assigned_user_id ?? null;
      // #515: and remember it, so the new owner can be told once the write has
      // actually landed. Unassigning notifies nobody — there is no new owner.
      handedTo = (body.assigned_user_id as string | null) ?? null;
      event("assigned", {
        from: current.assigned_user_id,
        to: body.assigned_user_id ?? null,
      });
    }

    // #3: pin/unpin — a direct pinned_at/pinned_by update, NO audit event (a pin
    // is organizational, not an audited transition like status/spam/assign).
    // It writes to `patch` but not `events`, so the no-op guard below keys off
    // `patch` (which every real change touches), not `events`.
    if (body.pinned !== undefined && body.pinned !== (current.pinned_at !== null)) {
      patch.pinned_at = body.pinned ? now : null;
      patch.pinned_by_user_id = body.pinned ? userId : null;
    }

    if (Object.keys(patch).length === 0) {
      // Nothing actually changed — idempotent no-op, no timeline noise.
      return c.json(current);
    }

    const updatedRows = unwrap<Record<string, unknown>[]>(
      await db
        .from("conversations")
        .update(patch)
        .eq("company_id", companyId)
        .eq("id", id)
        .select(CONVERSATION_COLUMNS),
      "conversation update",
    );
    const [updated] = updatedRows;
    if (!updated) {
      return errorResponse(c, "not_found", "No such conversation.");
    }

    await insertConversationEvents(db, events);

    // #515: tell the new owner. AFTER the update, so nobody is woken for a
    // hand-off that did not land — and best-effort, because a dead push
    // subscription is not a reason to tell the assigner their change failed.
    if (handedTo !== null) {
      const env = getEnv(c.env);
      const notify = notifyAssigned(env, {
        kind: "conversation",
        companyId,
        conversationId: id,
        actorUserId: userId,
        assigneeUserId: handedTo,
      }).catch((error: unknown) => reportHandledFailure(env, "conversation-assignment-alert", error));
      const ctx = executionCtxOf(c);
      if (ctx) ctx.waitUntil(notify);
      else await notify;
    }

    return c.json(updated);
  },
);

/**
 * Who this member may name on a note here.
 *
 * A separate route rather than filtering GET /v1/members in the client: the
 * client cannot see `number_access`, so a client-side filter would offer
 * teammates the server is going to reject, and the picker would quietly become
 * a way to find out who has access to which number.
 */
conversationsRoutes.get(
  "/conversations/:id/mentionable-members",
  requireCapability("conversations.read"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }
    // A number the CALLER cannot see is a 404, never a 403: a 403 would confirm
    // the conversation exists.
    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "note",
    });

    // The caller is not offered: naming yourself sends no alert (the notifier
    // drops self-mentions), so listing yourself would be an option that
    // silently does nothing.
    const viewers = (
      await listConversationViewers(db, {
        companyId,
        phoneNumberId: conversation.phone_number_id as string | null,
      })
    ).filter((viewer) => viewer.user_id !== c.get("userId"));

    const displayNames = new Map<string, string>();
    if (viewers.length > 0) {
      const profiles = unwrap<{ user_id: string; display_name: string }[]>(
        await db
          .from("profiles")
          .select("user_id,display_name")
          .in(
            "user_id",
            viewers.map((v) => v.user_id),
          ),
        "profiles lookup",
      );
      for (const profile of profiles) {
        displayNames.set(profile.user_id, profile.display_name);
      }
    }

    return c.json({
      data: viewers.map((viewer) => ({
        user_id: viewer.user_id,
        role: viewer.role,
        display_name: displayNames.get(viewer.user_id) ?? "",
      })),
      next_cursor: null,
    });
  },
);

type NoteRow = Record<string, unknown> & { id: string; created_at: string };

const NOTE_COLUMNS =
  "id,conversation_id,direction,body,status,segments,encoding,sent_by_user_id,error_code,error_reason,error_detail,telnyx_message_id,done_at,done_by_user_id,pinned_at,pinned_by_user_id,task_id,work_phase,created_at,edited_at";

/** The note this person already saved here under this key, if there is one. */
async function savedNote(
  db: ReturnType<typeof getDb>,
  companyId: string,
  conversationId: string,
  userId: string,
  idempotencyKey: string,
): Promise<NoteRow | undefined> {
  const rows = unwrap<unknown>(
    await db
      .from("messages")
      .select(NOTE_COLUMNS)
      .eq("company_id", companyId)
      .eq("idempotency_key", idempotencyKey)
      .eq("conversation_id", conversationId)
      .eq("direction", "note")
      .eq("sent_by_user_id", userId)
      .limit(1),
    "saved note lookup",
  ) as NoteRow[];
  return rows[0];
}

conversationsRoutes.post(
  "/conversations/:id/notes",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const body = await parseJsonBody(c, noteSchema);
    const idempotencyKey = optionalIdempotencyKey(c);
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }

    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "note",
    });

    // TASKS-V2 (D17 D-D): a task-linked note must point at a LIVE task in the
    // SAME conversation + company. Anything else (a task in another thread,
    // another company, or a soft-deleted/absent task) is 422 validation_failed
    // — the note-as-discussion invariant, enforced before the insert.
    let taskLink: { id: string; title: string } | null = null;
    if (body.task_id !== undefined) {
      const tasks = unwrap<{ id: string; title: string }[]>(
        await db
          .from("tasks")
          .select("id,title")
          .eq("company_id", companyId)
          .eq("id", body.task_id)
          .eq("conversation_id", id)
          .is("deleted_at", null)
          .limit(1),
        "note task link lookup",
      );
      if (tasks.length === 0) {
        throw new ApiError(
          "validation_failed",
          "task_id: no such live task in this conversation.",
        );
      }
      taskLink = { id: tasks[0].id, title: tasks[0].title };
    }

    // A mention notifies one named person, so the id must belong to a teammate
    // who can already open this thread. Checked BEFORE the insert, because a
    // note body quotes the customer and the alert carries a snippet of it.
    // ONE message for every rejection: a caller must not be able to tell "not
    // in this workspace" from "cannot see this number", which would turn the
    // endpoint into a probe for who has access to what.
    const mentionIds = [...new Set(body.mention_user_ids)];
    if (mentionIds.length > 0) {
      const viewers = await listConversationViewers(db, {
        companyId,
        phoneNumberId: conversation.phone_number_id as string | null,
      });
      const canSee = new Set(viewers.map((row) => row.user_id));
      if (mentionIds.some((userId) => !canSee.has(userId))) {
        throw new ApiError(
          "validation_failed",
          "mention_user_ids: not a teammate with access to this conversation.",
        );
      }
    }

    // SPEC §6/§7: a note IS a messages row — direction 'note', status NULL
    // (messages_note_status), authored by the caller. It threads, searches,
    // and paginates with the rest of the conversation for free, and the
    // messages broadcast trigger pushes it live (§8). A task_id (validated
    // above) links it to a task for the drawer's activity timeline (D-D).
    const { data: inserted, error: insertError } = await db
      .from("messages")
      .insert({
        company_id: companyId,
        conversation_id: id,
        direction: "note",
        body: body.body,
        status: null,
        sent_by_user_id: c.get("userId"),
        task_id: body.task_id ?? null,
        work_phase: body.work_phase ?? null,
        idempotency_key: idempotencyKey,
      })
      .select(NOTE_COLUMNS);
    // D224: a phone that lost our answer sends the note again. The first one stands.
    if (idempotencyKey !== null && isUniqueViolation(insertError)) {
      const saved = await savedNote(db, companyId, id, c.get("userId"), idempotencyKey);
      if (!saved) {
        return usedKeyResponse(c);
      }
      return c.json({ ...saved, attachments: [], task: taskLink }, 200);
    }
    if (insertError) throw new Error(`note insert failed: ${insertError.message}`);
    const [note] = inserted as unknown as NoteRow[];
    if (!note) throw new Error("note insert returned no row");

    // Mentions are a child table of the note, written after it because the
    // foreign key needs the message to exist. The route's tail is already
    // non-atomic (the activity bump below can fail with the note saved), and
    // this inherits that rather than adding a new failure mode: the worst case
    // is a saved note whose mentions did not land, never an alert for a note
    // that does not exist.
    if (mentionIds.length > 0) {
      expectOk(
        await db.from("message_mentions").insert(
          mentionIds.map((userId) => ({
            message_id: note.id,
            user_id: userId,
            company_id: companyId,
            conversation_id: id,
          })),
        ),
        "note mentions insert",
      );
      // #714: naming a teammate is on the thread and on the customer.
      for (const mentioned of mentionIds) {
        for (const target of [
          { recordType: "conversation" as const, recordId: id },
          {
            recordType: "contact" as const,
            recordId: (conversation.contact_id as string | null) ?? null,
          },
        ]) {
          await recordActivity(db, {
            companyId,
            ...target,
            kind: "mentioned",
            actorUserId: c.get("userId"),
            payload: { user_id: mentioned },
            sourceType: "message",
            sourceId: note.id,
            conversationId: id,
            phoneNumberId: (conversation.phone_number_id as string | null) ?? null,
          });
        }
      }
    }

    // #690: a `#T-142` in the note is a reference, parsed from the saved text.
    if (mayHoldReference(body.body)) {
      await syncReferences(c, db, {
        sourceKind: "note",
        sourceId: note.id,
        text: body.body,
      });
    }

    // Notes are messages, so thread activity moves forward — but never
    // backwards (mirrors the greatest() bump in the §6 SQL functions).
    expectOk(
      await db
        .from("conversations")
        .update({ last_message_at: note.created_at })
        .eq("company_id", companyId)
        .eq("id", id)
        .lt("last_message_at", note.created_at),
      "conversation activity bump",
    );

    // Alerting the named teammates is best-effort and must never turn a saved
    // note into an error for its author: a dead push subscription is not the
    // author's problem.
    if (mentionIds.length > 0) {
      const env = getEnv(c.env);
      const notify = notifyNoteMention(env, {
        companyId,
        conversationId: id,
        messageId: note.id,
        authorUserId: c.get("userId"),
        mentionedUserIds: mentionIds,
        body: body.body,
      }).catch((error: unknown) => reportHandledFailure(env, "note-mention-alert", error));
      const ctx = executionCtxOf(c);
      if (ctx) ctx.waitUntil(notify);
      else await notify;
    }

    // Files are uploaded to a note after it exists, so it has none yet.
    // A task-linked note carries its `task` { id, title } so the thread renders
    // the "on: <task title>" chip immediately, without a refetch (D-D).
    //
    // The 201 is UNCHANGED by mentions: the note body still carries the literal
    // "@Name" text, so every client renders it exactly as before.
    return c.json({ ...note, attachments: [], task: taskLink }, 201);
  },
);

// --------------------------------------------------------------------------
/**
 * POST /v1/ai/outcome (#431) — what a human did with one piece of AI output.
 *
 * We metered every AI unit we spent and recorded nothing about whether anyone used
 * it. For the one feature whose output is explicitly OPTIONAL — a drafted reply a
 * person accepts or discards — that was the single missing number, and it made the
 * question "is Lou worth what it costs?" unanswerable rather than merely unanswered.
 *
 * THROUGH THE AUTHED API, NOT CLIENT ANALYTICS. #431 suggests the enum-only
 * PostHog contract, which genuinely fits the shape. But client telemetry is
 * unreliable in this product — ad blockers eat it, and the tunnel that would have
 * fixed the same problem for error reports was declined, so the rate would be silently
 * biased by WHICH customers block trackers. A keep-or-kill decision cannot rest on
 * that.
 *
 * NO MESSAGE CONTENT. The body is one enum. The server never learns what the draft
 * said, what the human typed instead, or how much they changed — only which of the
 * three things happened, which is the entire measurement.
 *
 * Fire-and-forget by design: a failure here must never surface to the person
 * sending a text. Losing an outcome costs a data point; failing a send costs a job.
 */
const aiOutcomeSchema = z.object({
  // The LEDGER keys, not prettier names: the outcome lands on the same row the
  // spend does, so a mismatch here would open a second row and separate cost
  // from value permanently. A test asserts this list is exactly
  // AI_USAGE_FEATURES, so adding a cost centre cannot leave it behind.
  feature: z.enum([
    "suggest_reply",
    "enrich",
    "voicemail_transcript",
    "voicemail_intake",
    "call_wrapup",
    "thread_summary",
  ]),
  // Three outcomes, never a rate. #431's own devil's advocate is right that
  // acceptance is noisy: a discard can mean "the draft was wrong" or "I wanted to
  // say something more personal", and an edit can mean 80% right or 20% right.
  // Collapsing them here would destroy the distinction before anybody could read it.
  outcome: z.enum(["used", "edited", "discarded"]),
});

conversationsRoutes.post("/ai/outcome", requireCapability("conversations.note"), async (c) => {
  const body = await parseJsonBody(c, aiOutcomeSchema);
  const db = getDb(getEnv(c.env));
  const result = unwrap<{ recorded?: string; error?: string }>(
    await db.rpc("ai_outcome_record", {
      p_company_id: c.get("companyId"),
      p_feature: body.feature,
      p_outcome: body.outcome,
    }),
    "ai outcome",
  );
  if (result && "error" in result && result.error) {
    throw new ApiError("validation_failed", "Unknown AI outcome.");
  }
  return c.json(result);
});

// POST /v1/conversations/:id/reply-suggestions — AI-drafted replies.
//
// A pure SUGGESTION endpoint, exactly like POST /v1/tasks/enrich: it writes no
// message, queues nothing, and never touches the customer. It hands back up to
// three short drafts for the composer, where a person reads, edits, and sends.
// Everything degrades to an empty list — toggle off, no AI binding, nothing to
// reply to, rate-limited, over the monthly cap, model timeout, or output that
// fails validation. See src/messaging/reply-suggestions.ts for the safety rules
// applied to each draft.
//
// Sending requires the 'text' level on the number (#106): a notes-only member
// cannot text this customer, so drafting them a reply would be a dead end.
// --------------------------------------------------------------------------
conversationsRoutes.post(
  "/conversations/:id/reply-suggestions",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const body = await parseJsonBody(c, replySuggestionSchema);
    const draft = body.draft?.slice(0, SUGGEST_REPLY_MAX_DRAFT_CHARS) ?? null;
    const companyId = c.get("companyId");
    const env = getEnv(c.env);
    const db = getDb(env);

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }
    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "text",
    });

    // #250: a thread somebody marked as spam never spends AI budget. Drafting
    // a warm reply to a robotext is a model call the customer did not want and
    // is paying for either way.
    //
    // Gated on the HUMAN's `is_spam`, deliberately, and not on the classifier's
    // `spam_suspected_at`. A suspicion is a guess that only silences a
    // notification; refusing to draft on a guess would take a tool away from
    // somebody who can see the thread and has decided it is real.
    if (conversation.is_spam) {
      return c.json({
        suggestions: [],
        suggestions_disabled: true,
        reason: "spam" as const,
      });
    }

    const settings = await loadAiSettings(db, companyId);
    if (!settings.suggest_replies) {
      return c.json({
        suggestions: [],
        suggestions_disabled: true,
        reason: "disabled" as const,
      });
    }

    const history = unwrap<
      { direction: "inbound" | "outbound"; body: string | null; created_at: string; source: "voicemail" | null }[]
    >(
      await db.rpc("api_reply_suggestion_window", {
        p_company_id: companyId,
        p_conversation_id: id,
        p_limit: SUGGEST_REPLY_CONTEXT_MESSAGES,
      }),
      "reply suggestion history",
    );
    const messages: SuggestionMessage[] = history
      .toReversed()
      .map((row) => ({
        direction: row.direction,
        body: row.body ?? "",
        created_at: row.created_at,
        ...(row.source === "voicemail" ? { source: row.source } : {}),
      }));

    // "Only when needed" (cost): with nothing typed and nothing unanswered,
    // there is nothing to draft. No model call, no unit spent.
    if (!shouldSuggest(messages, draft)) {
      return c.json({ suggestions: [], reason: "nothing_to_reply" as const });
    }
    // No binding (local dev/tests): offer nothing rather than pretend.
    if (!env.AI) return c.json({ suggestions: [], reason: "unavailable" as const });

    // Per-company burst limiter (absent in dev/tests → skipped).
    if (env.AI_REPLY_RATE_LIMITER) {
      const { success } = await env.AI_REPLY_RATE_LIMITER.limit({
        key: companyId,
      });
      if (!success) {
        return c.json({ suggestions: [], reason: "rate_limited" as const });
      }
    }
    // And per MEMBER. The monthly cap is a company ceiling, so without this one
    // member could spend the whole crew's month on their own: a runaway client,
    // a stuck retry, or a stolen token exhausts everyone else's drafts and the
    // cap notice is the first anyone hears of it.
    if (env.AI_MEMBER_RATE_LIMITER) {
      const { success } = await env.AI_MEMBER_RATE_LIMITER.limit({
        key: `${companyId}:${c.get("userId")}`,
      });
      if (!success) {
        return c.json({ suggestions: [], reason: "rate_limited" as const });
      }
    }

    // Both reads are best effort — a draft is worth offering with less
    // context — but NOT silent. A discarded error here degrades every draft
    // quietly, with nothing anywhere to say why.
    const firstRowOrNull = <T>(label: string) =>
      function readFirstRow(r: { data: unknown[] | null; error: { message: string } | null }): T | null {
        if (r.error) {
          console.error(`reply-suggestions ${label} lookup failed:`, r.error.message);
          return null;
        }
        return ((r.data?.[0] as T | undefined) ?? null);
      };

    const [company, contact] = await Promise.all([
      db
        .from("companies")
        .select("name,locale,timezone,business_hours,business_hours_exceptions")
        .eq("id", companyId)
        .limit(1)
        .then(
          firstRowOrNull<{
            name: string | null;
            locale: string | null;
            timezone: string | null;
            business_hours: BusinessHours | null;
            business_hours_exceptions: HoursException[] | null;
          }>("company"),
        ),
      db
        // `name`, singular. The contacts table has one name column;
        // first_name / last_name exist only as merge-field TOKENS in the
        // composer. Greeting the customer by name is the strongest signal a
        // draft has, so getting this column wrong costs every draft.
        .from("contacts")
        .select("name,locale")
        .eq("company_id", companyId)
        .eq("id", conversation.contact_id as string)
        .limit(1)
        .then(firstRowOrNull<{ name: string | null; locale: string | null }>("contact")),
    ]);
    const contactName = contact?.name?.trim() || null;

    const prompt = buildSuggestionMessages({
      companyName: company?.name ?? "",
      contactName,
      customerLocale: resolveLocale(contact?.locale, company?.locale),
      messages,
      timezone: company?.timezone ?? companySettingDefault("timezone"),
      now: new Date(),
      // Only a company that has actually set hours gets them in the prompt; the
      // default is an empty jsonb map, which reads as unset.
      businessHours: company?.business_hours ?? null,
      // #402: without these a draft written on Christmas morning promises
      // same-day attention on a day nobody is working.
      hoursExceptions: company?.business_hours_exceptions ?? null,
      businessDescription: settings.business_description,
      draft,
    });

    // One door onto the model (ai/run.ts): it owns the opt-in, the monthly cap
    // and the timeout.
    const run = await runAiFeature(env, db, {
      companyId,
      spec: SUGGEST_REPLY_FEATURE_SPEC,
      model: SUGGEST_REPLY_MODEL,
      input: { messages: prompt, max_tokens: SUGGEST_REPLY_MAX_OUTPUT_TOKENS },
      settings,
    });
    if (!run.ok) {
      // A model that is unreachable, renamed, or slow looks exactly like "no
      // ideas" to the person waiting, which is the least useful thing we could
      // tell them. The gate's reason maps straight onto what the composer says.
      return c.json({ suggestions: [], reason: run.reason });
    }

    // Drafting without a description is drafting blind: the prompt forbids
    // saying anything about the trade, so a workspace that never filled it in
    // gets thinner drafts forever with nothing anywhere to say why. Reported
    // alongside the drafts so it can be offered where it is felt.
    const businessUnknown = !settings.business_description?.trim();
    const parsed = parseSuggestionOutput(run.raw);
    const report = sanitizeWithReport(parsed, {
      threadText: threadTextOf(messages),
      draft,
      // Only a company that really set hours may have them stated back.
      hoursKnown: hasBusinessHours(company?.business_hours ?? null),
      descriptionKnown: !businessUnknown,
    });
    const suggestions = report.kept;
    if (suggestions.length === 0) {
      // The model answered but nothing survived parsing or the safety rules
      // (every draft carried an invented link, price, or phone number). Worth
      // distinguishing: it means the model IS reachable and the prompt or the
      // filters are what need work.
      console.error(
        `reply suggestions unusable: ${parsed.length} candidate(s), 0 passed ` +
          `(${JSON.stringify(report.dropped)})`,
      );
      const diagnostics = captureUnusableModelOutput(env, companyId, SUGGEST_REPLY_FEATURE_SPEC.key, run.raw, {
        candidates: parsed.length,
        ...report.dropped,
      });
      executionCtxOf(c)?.waitUntil(diagnostics);
      // The counts ride along so a workspace hitting this can say WHICH rule
      // fired. They carry no message text — only how many drafts each rule
      // removed — and they are what turns "nothing to suggest" from a shrug
      // into something anyone can act on.
      return c.json({
        suggestions: [],
        reason: "unusable_output" as const,
        dropped: { candidates: parsed.length, ...report.dropped },
        // The envelope's KEY NAMES only (never its contents). Zero candidates
        // with nothing dropped means we did not recognise the shape at all,
        // and this is what names it.
        envelope: envelopeShape(run.raw),
      });
    }
    // The tally rides along whenever anything was discarded, not only when
    // everything was: a set that came back thinner than it should have is the
    // same question ("which rule fired?") asked more quietly.
    const discarded = Object.values(report.dropped).reduce((a, b) => a + b, 0);
    return discarded > 0
      ? c.json({
          suggestions,
          business_unknown: businessUnknown,
          dropped: { candidates: parsed.length, ...report.dropped },
        })
      : c.json({ suggestions, business_unknown: businessUnknown });
  },
);

// --------------------------------------------------------------------------
/**
 * POST /v1/conversations/:id/summary (#247) — the catch-up.
 *
 * A tech comes off a roof at 4pm to a thread nobody has read since Tuesday.
 * This returns three short sections — what they asked, what we said, what is
 * still open — each line carrying the id of the message it came from.
 *
 * WHAT THIS IS NOT, and the order matters:
 *
 *   It is NOT a record. The thread is the record. Every line taps through to
 *   one real message, which is what makes the attribution line true rather
 *   than a disclaimer.
 *
 *   It is NOT a decision. Nothing here reorders an inbox, badges a row, or
 *   hides anything. #247 is right that urgency triage which hides a thread is a
 *   product that loses somebody a job — and the ranking half of that ask is
 *   already built deterministically (api_for_you's 0-3 urgency ladder, the
 *   awaiting-reply clock, EMERGENCY_KEYWORDS). A model-scored second ranking
 *   beside a working deterministic one would be two systems disagreeing about
 *   what matters, which is worse than either alone.
 *
 *   It NEVER outranks carrier truth. The opt-out state is read from `opt_outs`
 *   and `conversations.opt_out_hint_at` — facts, deterministically — and rides
 *   back in its own fields on EVERY response shape, including the refusals and
 *   the cache hits. If that read fails we refuse the summary entirely rather
 *   than return a tidy paragraph that might be the only thing somebody reads
 *   before texting a person who said STOP.
 *
 * Everything degrades to `lines: []` with a reason: toggle off, spam, too short
 * to bother, no binding, rate-limited, over the monthly cap, model timeout, or
 * output that failed the citation rules. A busy inbox gets silence, never an
 * error box.
 *
 * TWO DIFFERENT GATES, asking two different questions.
 *
 * The CAPABILITY is `conversations.note`, matching every other AI feature. It
 * is tempting to ask only for `conversations.read`, since a catch-up is a
 * reading aid and changes nothing a customer can see — and that is wrong, for a
 * reason the #315 gate lint is right to insist on: this spends from a monthly
 * budget the WHOLE WORKSPACE shares, 500 catch-ups between all of them. A
 * read-only observer is an accountant or a consultant; letting one burn the
 * crew's month is not a self-scoped write, and the thread they wanted to
 * understand is right there to read.
 *
 * The NUMBER LEVEL (#106) is 'read', not 'text'. The capability says you are
 * crew; this says whether you may see THIS thread at all. Reply drafting needs
 * 'text' because a draft you cannot send is a dead end — a catch-up on a thread
 * you can only read is still the whole point.
 */
// --------------------------------------------------------------------------
conversationsRoutes.post(
  "/conversations/:id/summary",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const env = getEnv(c.env);
    const db = getDb(env);

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }
    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "read",
    });

    // Carrier truth, established BEFORE anything else can succeed. A summary
    // that reached somebody without it is a tidy paragraph standing where a
    // legally binding STOP should be, and the summary is the thing a hurried
    // person reads instead of the thread.
    const optOut = await readOptOutState(db, companyId, conversation);
    if (!optOut.ok) {
      // Deliberately a refusal and not a degraded success. Everything else here
      // fails open onto "no catch-up, the thread is still there"; this one
      // fails closed onto the same place, for a different reason.
      return c.json({
        lines: [],
        reason: "unavailable" as const,
        opt_out: null,
        opt_out_hint_at: null,
      });
    }
    const carrier = {
      opt_out: optOut.optOut,
      opt_out_hint_at: (conversation.opt_out_hint_at as string | null) ?? null,
    };

    // #250: a thread somebody marked spam never spends AI budget, on the
    // HUMAN's flag rather than the classifier's suspicion — the same line
    // reply drafting draws, and for the same reason.
    if (conversation.is_spam) {
      return c.json({ lines: [], reason: "spam" as const, ...carrier });
    }

    const settings = await loadAiSettings(db, companyId);
    if (!settings.summarize_threads) {
      return c.json({ lines: [], reason: "disabled" as const, ...carrier });
    }

    // Customer-visible history only, newest-first, hard-capped at the window.
    // INTERNAL NOTES ARE EXCLUDED BY THIS FILTER and it is load-bearing twice
    // over: a note is where a crew writes "this guy never pays", and a summary
    // is a paragraph that could carry it anywhere.
    const history = unwrap<
      { id: string; direction: string; body: string | null; created_at: string }[]
    >(
      await db
        .from("messages")
        .select("id,direction,body,created_at")
        .eq("company_id", companyId)
        .eq("conversation_id", id)
        .is("deleted_at", null)
        .in("direction", ["inbound", "outbound"])
        .order("created_at", { ascending: false })
        .limit(THREAD_SUMMARY_CONTEXT_MESSAGES),
      "thread summary history",
    );
    const window: SummaryMessage[] = selectSummaryWindow(
      history
        .slice()
        .toReversed()
        // Filtered, NOT coerced. The obvious mapping is
        // `row.direction === "inbound" ? "inbound" : "outbound"`, and it turns
        // any direction we did not expect — a note, or whatever the next
        // migration adds — into a message from the business. The PostgREST
        // filter above is what keeps notes out today; this is what keeps them
        // out if that filter is ever loosened, and a note reaching a model in
        // the shape of something the crew said to the customer is the worst
        // version of this whole feature going wrong.
        .filter(
          (row): row is typeof row & { direction: "inbound" | "outbound" } =>
            row.direction === "inbound" || row.direction === "outbound",
        )
        .map((row) => ({
          id: row.id,
          direction: row.direction,
          body: row.body ?? "",
          created_at: row.created_at,
        })),
    );
    const newest = window[window.length - 1];

    // The free pre-filter, before anything is reserved or spent. The identical
    // rule lives in shared and the clients apply it to decide whether the
    // control is even on screen, so this refusal is a backstop rather than a
    // surprise. A summary of a four-message thread is slower to read than the
    // thread.
    if (
      !newest ||
      !shouldOfferThreadSummary({
        messageCount: window.length,
        idleMs: Math.max(0, Date.now() - Date.parse(newest.created_at)),
      })
    ) {
      return c.json({ lines: [], reason: "too_short" as const, ...carrier });
    }

    // THE CACHE. Re-opening an unchanged thread costs nothing — which is a cost
    // requirement before it is a latency one, this being the largest input the
    // product sends.
    const cached = await readCachedSummary(db, companyId, id);
    if (cached && cached.last_message_id === newest.id) {
      if (cached.lines.length === 0) {
        return c.json({
          lines: [],
          reason: cached.emptyReason,
          cached: true,
          ...carrier,
        });
      }
      // Cited lines are re-checked against the window we JUST read, so a
      // message purged since the summary was written cannot leave a line
      // tapping through to nothing. Cheap, because the window is already here.
      const live = new Set(window.map((message) => message.id));
      const lines = cached.lines.filter((line) => live.has(line.message_id));
      if (lines.length > 0) {
        return c.json({ lines, cached: true, truncated: cached.truncated, ...carrier });
      }
    }

    // No binding (local dev/tests): say nothing rather than pretend.
    if (!env.AI) {
      return c.json({ lines: [], reason: "unavailable" as const, ...carrier });
    }
    // The same two limiters reply drafting uses, and the member one matters
    // more here: the monthly cap is a COMPANY ceiling a third the size, so one
    // runaway client would eat the whole crew's month faster.
    if (env.AI_REPLY_RATE_LIMITER) {
      const { success } = await env.AI_REPLY_RATE_LIMITER.limit({ key: companyId });
      if (!success) {
        return c.json({ lines: [], reason: "rate_limited" as const, ...carrier });
      }
    }
    if (env.AI_MEMBER_RATE_LIMITER) {
      const { success } = await env.AI_MEMBER_RATE_LIMITER.limit({
        key: `${companyId}:${c.get("userId")}`,
      });
      if (!success) {
        return c.json({ lines: [], reason: "rate_limited" as const, ...carrier });
      }
    }

    // Best effort, but NOT silent: a catch-up is worth having with a generic
    // "the business", and a discarded error here degrades every summary quietly
    // with nothing anywhere to say why.
    const [company, contact] = await Promise.all([
      db
        .from("companies")
        .select("name,timezone")
        .eq("id", companyId)
        .limit(1)
        .then((r) => {
          if (r.error) console.error("thread summary company lookup:", r.error.message);
          return (r.data?.[0]) ?? null;
        }),
      db
        .from("contacts")
        .select("name")
        .eq("company_id", companyId)
        .eq("id", conversation.contact_id as string)
        .limit(1)
        .then((r) => {
          if (r.error) console.error("thread summary contact lookup:", r.error.message);
          return (r.data?.[0]) ?? null;
        }),
    ]);

    const prompt = buildSummaryMessages({
      companyName: company?.name ?? "",
      contactName: contact?.name?.trim() || null,
      messages: window,
      timezone: company?.timezone ?? companySettingDefault("timezone"),
      now: new Date(),
    });

    // One door onto the model (ai/run.ts): it owns the opt-in, the monthly cap
    // and the timeout.
    const run = await runAiFeature(env, db, {
      companyId,
      spec: THREAD_SUMMARY_FEATURE_SPEC,
      model: THREAD_SUMMARY_MODEL,
      input: { messages: prompt, max_tokens: THREAD_SUMMARY_MAX_OUTPUT_TOKENS },
      settings,
    });
    if (!run.ok) {
      return c.json({ lines: [], reason: run.reason, ...carrier });
    }

    const selection = parseSummaryOutput(run.raw);
    const report = sanitizeSummary(selection.lines, window);
    // The thread is longer than the window, so the card must not read as
    // covering the whole history. Computed from the raw row count, before
    // `selectSummaryWindow` trimmed it.
    const truncated = history.length >= THREAD_SUMMARY_CONTEXT_MESSAGES;
    if (report.kept.length === 0) {
      const reason = selection.nothingToShow ? "nothing_to_show" : "unusable_output";
      await writeCachedSummary(db, companyId, id, newest.id, [], truncated, reason);
      if (reason === "nothing_to_show") return c.json({ lines: [], reason, ...carrier });

      const dropped = { candidates: selection.lines.length, ...report.dropped };
      const diagnostics = captureUnusableModelOutput(env, companyId, THREAD_SUMMARY_FEATURE_SPEC.key, run.raw, dropped);
      executionCtxOf(c)?.waitUntil(diagnostics);
      return c.json({
        lines: [],
        reason,
        dropped,
        envelope: envelopeShape(run.raw),
        ...carrier,
      });
    }

    await writeCachedSummary(db, companyId, id, newest.id, report.kept, truncated);

    const discarded = Object.values(report.dropped).reduce((a, b) => a + b, 0);
    return c.json({
      lines: report.kept,
      truncated,
      ...carrier,
      // The tally rides along whenever anything was discarded, not only when
      // everything was: a card that came back thinner than it should have is
      // the same question ("which rule fired?") asked more quietly.
      ...(discarded > 0
        ? { dropped: { candidates: selection.lines.length, ...report.dropped } }
        : {}),
    });
  },
);

type OptOutStanding =
  | { ok: true; optOut: { source: string; at: string } | null }
  | { ok: false };

/**
 * The opt-out standing for this thread's contact, as a FACT.
 *
 * Never inferred, never model output, and never best-effort: `ok: false` means
 * we could not establish it, and the caller refuses the summary rather than
 * shipping a paragraph that might be the only thing somebody reads before
 * texting a person who said STOP. Carrier truth outranks a tidy card.
 */
async function readOptOutState(
  db: Db,
  companyId: string,
  conversation: Record<string, unknown>,
): Promise<OptOutStanding> {
  if (typeof conversation.contact_phone_e164 === "string") {
    return readPhoneOptOutState(db, companyId, conversation.contact_phone_e164);
  }
  const contact = await db
    .from("contacts")
    .select("phone_e164")
    .eq("company_id", companyId)
    .eq("id", conversation.contact_id)
    .limit(1);
  if (contact.error) {
    console.error("thread summary opt-out contact lookup:", contact.error.message);
    return { ok: false };
  }
  const phone = (contact.data?.[0] as { phone_e164?: string } | undefined)?.phone_e164;
  // No phone on the contact is not an unknown standing, it is a thread that
  // cannot have one. Nothing to warn about, so the summary proceeds.
  if (!phone) return { ok: true, optOut: null };
  return readPhoneOptOutState(db, companyId, phone);
}

async function readPhoneOptOutState(
  db: Db,
  companyId: string,
  phone: string,
): Promise<OptOutStanding> {
  const rows = await db
    .from("opt_outs")
    .select("source,created_at")
    .eq("company_id", companyId)
    .eq("phone_e164", phone)
    .is("revoked_at", null)
    .limit(1);
  if (rows.error) {
    console.error("thread opt-out lookup:", rows.error.message);
    return { ok: false };
  }
  const row = rows.data?.[0] as { source: string; created_at: string } | undefined;
  return {
    ok: true,
    optOut: row ? { source: row.source, at: row.created_at } : null,
  };
}

type EmptySummaryReason = "nothing_to_show" | "unusable_output";

async function writeCachedSummary(
  db: Db,
  companyId: string,
  conversationId: string,
  lastMessageId: string,
  lines: SummaryLine[],
  truncated: boolean,
  emptyReason?: EmptySummaryReason,
): Promise<void> {
  const stored = await db.from("conversation_summaries").upsert(
    {
      conversation_id: conversationId,
      company_id: companyId,
      last_message_id: lastMessageId,
      lines: { version: THREAD_SUMMARY_CACHE_VERSION, lines, truncated, emptyReason },
      model: THREAD_SUMMARY_MODEL,
      created_at: new Date().toISOString(),
    },
    { onConflict: "conversation_id" },
  );
  if (stored.error) {
    console.error("thread summary cache write failed:", stored.error.message);
  }
}

/** The stored catch-up for one thread, or null when there is none to reuse. */
async function readCachedSummary(
  db: Db,
  companyId: string,
  conversationId: string,
): Promise<
  | { last_message_id: string; lines: SummaryLine[]; truncated: boolean; emptyReason?: EmptySummaryReason }
  | null
> {
  const rows = await db
    .from("conversation_summaries")
    .select("last_message_id,lines,model")
    .eq("company_id", companyId)
    .eq("conversation_id", conversationId)
    .limit(1);
  if (rows.error) {
    // A cache that cannot be read costs a model call, never the feature.
    console.error("thread summary cache read failed:", rows.error.message);
    return null;
  }
  const row = rows.data?.[0] as
    | { last_message_id: string; lines: unknown; model: string }
    | undefined;
  if (!row) return null;
  // A summary written by a model we no longer call is not something to serve
  // silently. Ignoring it re-summarises once and then the row is current again.
  if (row.model !== THREAD_SUMMARY_MODEL) return null;
  const payload = row.lines as { version?: unknown; lines?: unknown; truncated?: unknown; emptyReason?: unknown } | null;
  if (payload?.version !== THREAD_SUMMARY_CACHE_VERSION || !Array.isArray(payload.lines)) return null;
  const { emptyReason } = payload;
  if (payload.lines.length === 0 && emptyReason !== "nothing_to_show" && emptyReason !== "unusable_output") return null;
  return {
    last_message_id: row.last_message_id,
    lines: payload.lines as SummaryLine[],
    truncated: payload.truncated === true,
    emptyReason: emptyReason === "nothing_to_show" || emptyReason === "unusable_output" ? emptyReason : undefined,
  };
}

// --------------------------------------------------------------------------
// POST /conversations/:id/wrap-up-transcript  (#507 Phase 1)
//
// The crew member has just hung up. They hold a button, say "quoted him $2,400
// for the tank, parts Thursday, he's confirming with his wife", and get those
// words back as text to check and post as a note.
//
// WHY THIS RETURNS TEXT INSTEAD OF WRITING THE NOTE ITSELF. Two reasons, and
// both are the product's existing posture rather than a preference. Every AI
// output here is a suggestion a member reads before it becomes anything
// (DEFAULT_AI_SETTINGS' comment says exactly that), and a note written straight
// to a thread is not reviewable. And the note route already exists with its
// mentions, its permissions, its search and its push — a second write path for
// the same row would be a second place for those to drift.
//
// WHOSE VOICE. The member's own, about a call that has ended. Never the call,
// never the customer — D117 is why that line matters, and #509 is the version
// that crosses it and needs a consent architecture this does not.
//
// THE AUDIO IS NEVER STORED. It is read off the request, handed to the model,
// and dropped when the handler returns. It never reaches R2 and no id exists
// that could fetch it back. A test asserts this rather than trusting the
// comment.
//
// EVERYTHING DEGRADES to `{ text: null, reason }` and leaves the member in the
// note composer with a keyboard: too long, the feature switched off, over the
// monthly cap, an unreachable model, output with no words in it, and since #581
// `rate_limited` (the burst gates below) and `subscription_inactive` (billing,
// owned by the shared gate).
//
// Requires the 'note' level on the number (#106), matching where the text is
// going: this produces something for the crew, not for the customer.
// --------------------------------------------------------------------------
conversationsRoutes.post(
  "/conversations/:id/wrap-up-transcript",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const env = getEnv(c.env);
    const db = getDb(env);

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }
    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "note",
    });

    // Declared-size gate BEFORE formData() buffers the whole body, same as the
    // attachment upload — a runaway must be refused while it is still a header.
    assertBodyWithinLimit(c, CALL_WRAPUP_MAX_BYTES);

    let form: FormData;
    try {
      form = await c.req.raw.formData();
    } catch {
      throw new ApiError(
        "validation_failed",
        "Request must be multipart/form-data with audio and seconds.",
      );
    }

    const uploaded = form.get("audio");
    if (uploaded === null || typeof uploaded === "string") {
      throw new ApiError("validation_failed", "audio: missing audio field.");
    }
    const blob = uploaded as File;
    const seconds = Number(form.get("seconds"));
    if (!Number.isFinite(seconds)) {
      throw new ApiError("validation_failed", "seconds: a number is required.");
    }

    const audio = await blob.arrayBuffer();
    // Both gates are free, so they run before anything is reserved or spent: a
    // recording of nothing, or one from a phone left in a pocket, must not buy
    // audio minutes. `seconds` is the client's CLAIM and `byteLength` is a
    // fact, which is why both are checked.
    if (!shouldTranscribeWrapUp({ seconds, bytes: audio.byteLength })) {
      return c.json({ text: null, reason: "too_long" as const });
    }

    // The same two limiters reply drafting and thread catch-up use, and this
    // route had NEITHER — the only member-triggered AI path in the product
    // without a burst gate, so one member holding a button in a loop (or a
    // stuck client, or a stolen token) could spend the crew's whole month of
    // wrap-ups in minutes and the cap notice was the first anyone heard of it.
    //
    // SHARED buckets rather than a namespace of this route's own, deliberately.
    // AI_REPLY_RATE_LIMITER carries drafting's name and thread catch-up already
    // shares it, because what it really counts is a workspace's AI request rate;
    // the member one counts a person's. Private buckets would let one member run
    // every feature's burst allowance at once, which is the thing the member
    // bucket exists to stop. AI_TRANSCRIBE_RATE_LIMITER was the other candidate,
    // this being audio — declined because it is voicemail's own soft degrade
    // ("the recording still plays, only the transcript waits"), and a second
    // feature draining it would silence transcripts nobody asked it about.
    //
    // Ahead of the settings read and the ledger reservation, because a burst
    // must not buy the work behind them either.
    if (env.AI_REPLY_RATE_LIMITER) {
      const { success } = await env.AI_REPLY_RATE_LIMITER.limit({ key: companyId });
      if (!success) {
        return c.json({ text: null, reason: "rate_limited" as const });
      }
    }
    if (env.AI_MEMBER_RATE_LIMITER) {
      const { success } = await env.AI_MEMBER_RATE_LIMITER.limit({
        key: `${companyId}:${c.get("userId")}`,
      });
      if (!success) {
        return c.json({ text: null, reason: "rate_limited" as const });
      }
    }

    const settings = await loadAiSettings(db, companyId);
    // One door onto the model (ai/run.ts): it owns the opt-in, the billing
    // standing, the monthly cap and the timeout.
    const run = await runAiFeature(env, db, {
      companyId,
      spec: CALL_WRAPUP_FEATURE_SPEC,
      model: VOICEMAIL_TRANSCRIPT_MODEL,
      // BOTH inputs are thunks, and that is a cost fix rather than a style
      // choice. This is the most expensive input the product builds — a base64
      // copy of up to 8 MB, and a fallback shape that spreads the same bytes
      // into an array of eight million numbers — and building them here meant
      // every refusal the gate makes (feature off, subscription dead, over the
      // monthly cap) was paid for in CPU and memory before it was refused.
      // Deferred, the fallback's copy is also only made if the first shape
      // really failed, which is the common case never paying for the rare one.
      input: () => transcriptInput(Buffer.from(audio).toString("base64")),
      settings,
      // The binding cannot be exercised outside a deployed Worker, so one
      // model's input contract being wrong must not mean no words at all.
      fallback: {
        model: VOICEMAIL_TRANSCRIPT_FALLBACK_MODEL,
        input: () => fallbackTranscriptInput(audio),
      },
      accept: (raw) => sanitizeWrapUp(transcriptText(raw)) !== null,
    });
    if (!run.ok) {
      // Every one of these leaves the member exactly where they were: the note
      // composer, with a keyboard. The reason is what lets the client say which
      // of those it was instead of "something went wrong".
      return c.json({ text: null, reason: run.reason });
    }

    const text = sanitizeWrapUp(transcriptText(run.raw));
    return text === null
      ? c.json({ text: null, reason: "unusable_output" as const })
      : c.json({ text });
  },
);

conversationsRoutes.post(
  "/conversations/:id/read",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }

    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "read",
    });

    const read = {
      conversation_id: id,
      user_id: c.get("userId"),
      last_read_at: new Date().toISOString(),
    };
    expectOk(
      await db
        .from("conversation_reads")
        .upsert(read, { onConflict: "conversation_id,user_id" }),
      "conversation_reads upsert",
    );
    return c.json(read);
  },
);

conversationsRoutes.delete(
  "/conversations/:id/read",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }

    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "read",
    });

    // Unread is derived: no watermark row means the last message is newer
    // than anything the caller has read. Deleting is idempotent by nature.
    expectOk(
      await db
        .from("conversation_reads")
        .delete()
        .eq("conversation_id", id)
        .eq("user_id", c.get("userId")),
      "conversation_reads delete",
    );
    return c.body(null, 204);
  },
);

/**
 * #293 — deferral. "Needs attention, but on Thursday."
 *
 * `until` arrives as an absolute instant, not a preset name, and that is
 * deliberate: #292 says "tomorrow morning" means the USER'S morning, and the
 * device already knows what that is. Resolving presets on the client (from the
 * shared table every client compiles) and sending the instant means the server
 * never has to guess a timezone it was not told — and a crew member travelling
 * gets the morning they are actually in.
 *
 * No conversation_event is written. The events timeline is the crew's shared
 * audit of what happened TO the thread; a deferral is one member's decision
 * about their own queue, and the thread is unchanged for everyone else. Writing
 * it there would both contradict "the deferral is mine" and fill a shared
 * timeline with somebody else's calendar.
 */
const SNOOZE_MAX_DAYS = 365;

const snoozeSchema = z.object({
  until: z.iso.datetime({ offset: true }),
  /** Why it was deferred, for the list that shows what you deferred. */
  note: z.string().trim().min(1).max(120).optional(),
  /**
   * #293: how it comes back. 'snooze' returns the thread quietly; 'follow_up'
   * returns it AND raises it in the focus queue as something to chase. Both
   * hide the thread while pending, and a customer reply kills either — which
   * is what makes "remind me if they haven't replied" need no extra machinery.
   */
  kind: z.enum(["snooze", "follow_up"]).default("snooze"),
});

conversationsRoutes.post(
  "/conversations/:id/snooze",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const body = await parseJsonBody(c, snoozeSchema);

    const until = new Date(body.until);
    const now = Date.now();
    if (until.getTime() <= now) {
      // A snooze into the past is invisible for zero seconds and then simply
      // gone — silently accepting it would look exactly like a broken feature.
      throw new ApiError(
        "validation_failed",
        "Pick a time in the future to bring this back.",
      );
    }
    if (until.getTime() - now > SNOOZE_MAX_DAYS * 86_400_000) {
      // Not a safety rail so much as an honesty one: a thread deferred past a
      // year is one nobody is coming back to, and saying so beats pretending.
      throw new ApiError(
        "validation_failed",
        `Snoozing is limited to ${SNOOZE_MAX_DAYS} days out.`,
      );
    }

    const db = getDb(getEnv(c.env));
    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }
    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "read",
    });

    const row = {
      company_id: companyId,
      conversation_id: id,
      user_id: c.get("userId"),
      until: until.toISOString(),
      note: body.note ?? null,
      kind: body.kind,
    };
    // Upsert, because "actually, make it Friday" is the same act as snoozing —
    // a second POST re-times the deferral rather than failing on the key.
    expectOk(
      await db
        .from("conversation_snoozes")
        .upsert(row, { onConflict: "conversation_id,user_id" }),
      "conversation snooze upsert",
    );
    return c.json(row);
  },
);

conversationsRoutes.delete(
  "/conversations/:id/snooze",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }
    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "read",
    });

    // Idempotent: un-snoozing something already back is a no-op, which is what
    // "one tap to bring it back" needs from a client that may have stale state.
    expectOk(
      await db
        .from("conversation_snoozes")
        .delete()
        .eq("company_id", companyId)
        .eq("conversation_id", id)
        .eq("user_id", c.get("userId")),
      "conversation snooze delete",
    );
    return c.body(null, 204);
  },
);

/**
 * #694: mute and follow. Both are rows of the caller; nothing here is visible
 * to, or changes anything for, any other member.
 */
const MUTE_DURATION_MS = {
  "1h": 3_600_000,
  "8h": 8 * 3_600_000,
  "1w": 7 * 86_400_000,
} as const;
const MUTE_MAX_DAYS = 365;

const muteSchema = z.union([
  z.object({ until: z.iso.datetime({ offset: true }).nullable() }),
  z.object({ duration: z.enum(["1h", "8h", "1w", "forever"]) }),
]);

interface MemberPrefScope {
  db: ReturnType<typeof getDb>;
  companyId: string;
  userId: string;
}

/** The caller's mute and follow as the clients read them. */
function memberState(pref: ConversationMemberPref | undefined) {
  const muted = isMuted(pref);
  return {
    muted,
    muted_until: muted ? (pref?.muted_until ?? null) : null,
    followed: pref?.followed ?? false,
  };
}

async function withMemberFlags<T extends { id: string }>(
  db: ReturnType<typeof getDb>,
  companyId: string,
  userId: string,
  rows: T[],
): Promise<(T & { muted: boolean; followed: boolean })[]> {
  if (rows.length === 0) return [];
  const prefs = unwrap<ConversationMemberPref[] & { conversation_id: string }[]>(
    await db
      .from("conversation_member_prefs")
      .select("conversation_id,user_id,muted,muted_until,followed")
      .eq("company_id", companyId)
      .eq("user_id", userId)
      .in(
        "conversation_id",
        rows.map((row) => row.id),
      ),
    "conversation member prefs lookup",
  );
  const byConversation = new Map(
    (prefs as unknown as (ConversationMemberPref & { conversation_id: string })[]).map(
      (pref) => [pref.conversation_id, pref],
    ),
  );
  return rows.map((row) => {
    const state = memberState(byConversation.get(row.id));
    return { ...row, muted: state.muted, followed: state.followed };
  });
}

async function loadOwnConversation(
  c: Context<AppEnv>,
  id: string,
): Promise<MemberPrefScope | Response> {
  const companyId = c.get("companyId");
  const db = getDb(getEnv(c.env));
  const conversation = await findConversation(db, companyId, id);
  if (!conversation) {
    return errorResponse(c, "not_found", "No such conversation.");
  }
  await assertNumberLevel(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
    phoneNumberId: conversation.phone_number_id as string | null,
    need: "read",
  });
  return { db, companyId, userId: c.get("userId") };
}

async function writeMemberPref(
  scope: MemberPrefScope,
  conversationId: string,
  change: Partial<Pick<ConversationMemberPref, "muted" | "muted_until" | "followed">>,
) {
  const { db, companyId, userId } = scope;
  // Upsert on the key with only the changed columns, so muting leaves follow
  // alone and the reverse.
  expectOk(
    await db.from("conversation_member_prefs").upsert(
      {
        company_id: companyId,
        conversation_id: conversationId,
        user_id: userId,
        updated_at: new Date().toISOString(),
        ...change,
      },
      { onConflict: "conversation_id,user_id" },
    ),
    "conversation member prefs upsert",
  );
  // A row that says nothing is deleted rather than kept.
  expectOk(
    await db
      .from("conversation_member_prefs")
      .delete()
      .eq("company_id", companyId)
      .eq("conversation_id", conversationId)
      .eq("user_id", userId)
      .eq("muted", false)
      .eq("followed", false),
    "conversation member prefs tidy",
  );
  const rows = unwrap<ConversationMemberPref[]>(
    await db
      .from("conversation_member_prefs")
      .select("user_id,muted,muted_until,followed")
      .eq("company_id", companyId)
      .eq("conversation_id", conversationId)
      .eq("user_id", userId)
      .limit(1),
    "conversation member prefs lookup",
  );
  return memberState(rows[0]);
}

conversationsRoutes.put(
  "/conversations/:id/mute",
  requireCapability("conversations.read"),
  async (c) => {
    const id = pathUuid(c, "id");
    const body = await parseJsonBody(c, muteSchema);

    let until: string | null;
    if ("duration" in body) {
      until =
        body.duration === "forever"
          ? null
          : new Date(Date.now() + MUTE_DURATION_MS[body.duration]).toISOString();
    } else if (body.until === null) {
      until = null;
    } else {
      const at = Date.parse(body.until);
      if (at <= Date.now()) {
        throw new ApiError("validation_failed", "Pick a time in the future to mute until.");
      }
      if (at - Date.now() > MUTE_MAX_DAYS * 86_400_000) {
        throw new ApiError(
          "validation_failed",
          `Muting is limited to ${MUTE_MAX_DAYS} days out. Choose until I unmute instead.`,
        );
      }
      until = new Date(at).toISOString();
    }

    const scope = await loadOwnConversation(c, id);
    if (scope instanceof Response) return scope;
    return c.json(
      await writeMemberPref(scope, id, { muted: true, muted_until: until }),
    );
  },
);

conversationsRoutes.delete(
  "/conversations/:id/mute",
  requireCapability("conversations.read"),
  async (c) => {
    const id = pathUuid(c, "id");
    const scope = await loadOwnConversation(c, id);
    if (scope instanceof Response) return scope;
    return c.json(
      await writeMemberPref(scope, id, { muted: false, muted_until: null }),
    );
  },
);

conversationsRoutes.put(
  "/conversations/:id/follow",
  requireCapability("conversations.read"),
  async (c) => {
    const id = pathUuid(c, "id");
    const scope = await loadOwnConversation(c, id);
    if (scope instanceof Response) return scope;
    return c.json(await writeMemberPref(scope, id, { followed: true }));
  },
);

conversationsRoutes.delete(
  "/conversations/:id/follow",
  requireCapability("conversations.read"),
  async (c) => {
    const id = pathUuid(c, "id");
    const scope = await loadOwnConversation(c, id);
    if (scope instanceof Response) return scope;
    return c.json(await writeMemberPref(scope, id, { followed: false }));
  },
);

conversationsRoutes.get(
  "/conversations/:id/events",
  requireCapability("conversations.read"),
  async (c) => {
    const id = pathUuid(c, "id");
    const limit = parseLimit(c, 50, 100);
    const cursor = parseCursor(c);
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }

    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "read",
    });

    let query = db
      .from("conversation_events")
      .select("id,conversation_id,actor_user_id,type,payload,created_at")
      .eq("company_id", companyId)
      .eq("conversation_id", id);
    if (cursor) {
      query = query.or(keysetFilter("created_at", cursor));
    }
    const rows = unwrap<{ id: string; created_at: string }[]>(
      await query
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit + 1),
      "conversation events page",
    );
    return c.json(
      buildPage(
        await withAnswerers(
          db,
          companyId,
          await withLiveCallEvents(db, companyId, id, rows),
        ),
        limit,
        "created_at",
      ),
    );
  },
);

/**
 * #691 — a call or voicemail in the Trash leaves the thread's timeline.
 *
 * The line is a copy of the call (and, for a voicemail, of its transcript), so it
 * has to follow the call row rather than outlive it. Resolved at read time for
 * the same reason `withAnswerers` is: restoring the call brings the line back
 * with nothing to rebuild. One query per page, and only when the page has a call.
 */
async function withLiveCallEvents<T extends { id: string; created_at: string }>(
  db: ReturnType<typeof getDb>,
  companyId: string,
  conversationId: string,
  rows: T[],
): Promise<T[]> {
  type EventRow = {
    type?: string;
    payload?: Record<string, unknown> | null;
  } & { id: string; created_at: string };
  const events = rows as unknown as EventRow[];
  const sessionIds = events
    .filter((row) => row.type === "call_completed")
    .map((row) => row.payload?.call_session_id)
    .filter((value): value is string => typeof value === "string");
  if (sessionIds.length === 0) return rows;

  const calls = unwrap<
    {
      id: string;
      call_session_id: string;
      deleted_at: string | null;
      voicemail_deleted_at: string | null;
      purged_at: string | null;
      voicemail_path: string | null;
      voicemail_transcript: string | null;
      voicemail_intake: VoicemailIntake | null;
      outcome: string | null;
    }[]
  >(
    await db
      .from("calls")
      .select("id,call_session_id,deleted_at,voicemail_deleted_at,purged_at,voicemail_path,voicemail_transcript,voicemail_intake,outcome")
      .eq("company_id", companyId)
      .eq("conversation_id", conversationId)
      .in("call_session_id", sessionIds),
    "call sources on a timeline",
  );
  if (calls.length === 0) return rows;
  const bySession = new Map(calls.map((row) => [row.call_session_id, row]));

  return events.flatMap((row) => {
    if (row.type !== "call_completed") return [row];
    const sessionId = row.payload?.call_session_id;
    const call = typeof sessionId === "string" ? bySession.get(sessionId) : undefined;
    if (!call) return [row];
    if (call.deleted_at != null || call.purged_at != null) return [];
    if (row.payload?.kind !== "voicemail") return [row];
    if (call.voicemail_deleted_at != null) return [];
    if (!call.voicemail_path || call.outcome !== "voicemail") return [row];
    return [{
      ...row,
      voicemail_intake: call.voicemail_intake,
      voicemail_task: voicemailTaskDraft(call.id, call.voicemail_intake, call.voicemail_transcript),
    }];
  }) as unknown as T[];
}

/**
 * #517 — stamp WHO answered onto each call line in the page.
 *
 * The reasoning for resolving this at read time rather than at insert lives on
 * `answerersByCall`. One extra query per page, and only when the page contains
 * call lines: a thread of pure texts pays nothing.
 */
async function withAnswerers(
  db: ReturnType<typeof getDb>,
  companyId: string,
  rows: { id: string; created_at: string }[],
): Promise<{ id: string; created_at: string }[]> {
  type EventRow = {
    type?: string;
    payload?: Record<string, unknown> | null;
  } & { id: string; created_at: string };
  const events = rows as EventRow[];
  const sessionIdOf = (row: EventRow): string | null =>
    row.type === "call_completed" && typeof row.payload?.call_session_id === "string"
      ? row.payload.call_session_id
      : null;

  const sessionIds = events
    .map(sessionIdOf)
    .filter((value): value is string => value !== null);
  if (sessionIds.length === 0) return rows;

  const answerers = await answerersByCall(
    db,
    companyId,
    "call_session_id",
    sessionIds,
  );
  if (answerers.size === 0) return rows;

  return events.map((row) => {
    const sessionId = sessionIdOf(row);
    const answeredBy = sessionId === null ? undefined : answerers.get(sessionId);
    // Absent rather than null when unknown, matching how the voicemail line
    // omits its transcript: an older call and an unanswered one then look
    // identical to every client, so none of them needs a third branch.
    return answeredBy
      ? { ...row, payload: { ...row.payload, answered_by_user_id: answeredBy } }
      : row;
  });
}

async function changeConversationOptOut(c: Context<AppEnv>) {
  const conversationId = pathUuid(c, "id");
  const db = getDb(getEnv(c.env));
  await requireConversationAccess(db, {
    companyId: c.get("companyId"),
    userId: c.get("userId"),
    role: c.get("role"),
    conversationId,
    need: "note",
  });
  return changeManualOptOut(
    c, db, { type: "conversation", id: conversationId }, c.req.method === "POST",
  );
}

conversationsRoutes.post(
  "/conversations/:id/opt-out",
  requireCapability("conversations.note"),
  (c) => changeConversationOptOut(c),
);

conversationsRoutes.delete(
  "/conversations/:id/opt-out",
  requireCapability("conversations.note"),
  (c) => changeConversationOptOut(c),
);

conversationsRoutes.post(
  "/conversations/:id/opt-out-hint",
  requireCapability("conversations.note"),
  async (c) => {
    const conversationId = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const userId = c.get("userId");
    const db = getDb(getEnv(c.env));
    const input = await parseJsonBody(c, z.object({
      hint_at: z.iso.datetime({ offset: true }),
      verdict: z.enum(["opted_out", "not_an_opt_out"]),
    }));
    await requireConversationAccess(db, {
      companyId, userId, role: c.get("role"), conversationId, need: "note",
    });
    const outcome = unwrap<string>(await db.rpc("api_resolve_opt_out_hint", {
      p_company_id: companyId,
      p_conversation_id: conversationId,
      p_user_id: userId,
      p_hint_at: input.hint_at,
      p_verdict: input.verdict,
    }), "resolve opt-out hint");
    if (outcome === "not_found") throw new ApiError("not_found", "No such conversation.");
    if (outcome !== "resolved") {
      throw new ApiError("conflict", "The opt-out request changed. Review the latest message.");
    }
    await recordAuditFromRequest(db, c, {
      companyId,
      action: input.verdict === "opted_out" ? "opt_out.recorded" : "opt_out.hint_dismissed",
      targetType: "conversation",
      targetId: conversationId,
      after: input.verdict === "opted_out" ? { source: "manual" } : undefined,
    });
    return c.json({ ok: true });
  },
);

conversationsRoutes.post(
  "/conversations/:id/tags",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const body = await parseJsonBody(c, attachTagSchema);
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }

    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "note",
    });

    interface TagRow {
      id: string;
      name: string;
      color: string | null;
    }
    let tagRows: TagRow[];

    if (body.tag_id === undefined) {
      // Create-on-attach (SPEC §7): reuse the company's tag with this name
      // (case-insensitive — tags_name_uq is on lower(name)), else create it, in
      // ONE atomic RPC. The old ilike-by-name lookup used escapeLike, which
      // STRIPS '*' (PostgREST maps '*'->'%' unescapably), so a name with a '*'
      // matched the wrong tag or 500'd on the second attach — and it raced the
      // concurrent create/select. The RPC keys on (company_id, lower(name)).
      const name = body.name!;

      // #298: the optional tag lock, enforced INSIDE the RPC.
      //
      // The Worker decides WHO (this capability); the RPC decides WHETHER,
      // because it already holds the lock and the existence check in one
      // statement. Doing it here instead would put a companies read on the hot
      // attach path of every workspace for a setting almost none of them
      // enable, and would leave a window where a lock switched on between the
      // check and the create did nothing.
      const mayCreate = roleHasCapability(c.get("role"), "settings.manage");
      const rows = unwrap<(TagRow & { refused: boolean; reason: string | null })[]>(
        await db.rpc("api_find_or_create_tag", {
          p_company_id: companyId,
          p_name: name,
          p_may_create: mayCreate,
        }),
        "tag find-or-create",
      );
      if (rows[0]?.refused) {
        // Two refusals, two sentences. A refusal with no reason forces the
        // person to invent one, and these need different next steps: one is
        // "ask an admin", the other is "something is creating these
        // automatically and you should go and look at it".
        if (rows[0].reason === "at_ceiling") {
          return errorResponse(
            c,
            "conflict",
            `This workspace has hit its ${TAGS_PER_WORKSPACE}-tag limit. That is ` +
              "far more than any crew files by hand, so something is probably " +
              "creating them automatically. Merge the duplicates in Settings, " +
              "under Templates & tags.",
          );
        }
        return errorResponse(
          c,
          "forbidden",
          "Your workspace keeps a set list of tags. Pick an existing one, or " +
            "ask an owner or admin to add this.",
        );
      }
      if (!rows[0]) {
        throw new Error("tag find-or-create: no row returned");
      }
      tagRows = rows;
    } else {
      tagRows = unwrap<TagRow[]>(
        await db
          .from("tags")
          .select("id,name,color")
          .eq("company_id", companyId)
          .eq("id", body.tag_id)
          .limit(1),
        "tag lookup",
      );
      if (!tagRows[0]) {
        return errorResponse(c, "not_found", "No such tag.");
      }
    }
    const [tag] = tagRows;

    // ignoreDuplicates: attaching an already-attached tag is a no-op (200,
    // no duplicate timeline event); a fresh attach returns the inserted row.
    const attached = unwrap<unknown[]>(
      await db
        .from("conversation_tags")
        .upsert(
          { conversation_id: id, tag_id: tag.id },
          { onConflict: "conversation_id,tag_id", ignoreDuplicates: true },
        )
        .select("conversation_id,tag_id"),
      "tag attach",
    );

    if (attached.length > 0) {
      await insertConversationEvents(db, [
        {
          company_id: companyId,
          conversation_id: id,
          actor_user_id: c.get("userId"),
          type: "tag_added",
          payload: { tag_id: tag.id, name: tag.name },
        },
      ]);
      return c.json(tag, 201);
    }
    return c.json(tag);
  },
);

conversationsRoutes.delete(
  "/conversations/:id/tags/:tag_id",
  requireCapability("conversations.note"),
  async (c) => {
    const id = pathUuid(c, "id");
    const tagId = pathUuid(c, "tag_id");
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }

    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "note",
    });

    const deleted = unwrap<unknown[]>(
      await db
        .from("conversation_tags")
        .delete()
        .eq("conversation_id", id)
        .eq("tag_id", tagId)
        .select("tag_id"),
      "tag detach",
    );
    if (deleted.length === 0) {
      return errorResponse(c, "not_found", "Tag is not attached.");
    }

    await insertConversationEvents(db, [
      {
        company_id: companyId,
        conversation_id: id,
        actor_user_id: c.get("userId"),
        type: "tag_removed",
        payload: { tag_id: tagId },
      },
    ]);
    return c.body(null, 204);
  },
);

// ---------------------------------------------------------------------------
// Attachments gallery (D21 / APP-FEATURES-V2 §4.2 / TASKS.md T7.2)
// ---------------------------------------------------------------------------

/** Canonical gallery source enum (T7.3). */
type GallerySource = "mms" | "note" | "task";

/** One merged gallery item, pre-signing. */
interface GalleryRow {
  id: string;
  source: GallerySource;
  file_name: string | null;
  content_type: string | null;
  size_bytes: number | null;
  created_at: string;
  /** Storage bucket + object key so the API mints the signed URL (never leaked). */
  bucket: string;
  objectPath: string;
  /**
   * #240: the object this grid actually renders, and its size.
   *
   * A gallery is a wall of thumbnails; fetching a 25 MB original for each one
   * was the single worst egress shape in the product. `objectPath` stays the
   * ORIGINAL — it is what `size_bytes` describes and what a download wants —
   * and these two carry what gets signed.
   */
  renderPath: string;
  renderBytes: number | null;
}

/** `kind` drives the Images | Files client-side tabs (T7.3). */
function attachmentKind(contentType: string | null): "image" | "file" {
  return contentType?.toLowerCase().startsWith("image/") ? "image" : "file";
}

/**
 * Descending `(created_at, id)` comparison — the gallery's merge/sort order
 * (APP-FEATURES-V2 §4.2: "merges/sorts (created_at, id) DESC in the API layer").
 */
function galleryDesc(a: GalleryRow, b: GalleryRow): number {
  if (a.created_at !== b.created_at) {
    return a.created_at < b.created_at ? 1 : -1;
  }
  return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
}

/** Keyset predicate for one arm: rows strictly before the cursor `(ts, id)`. */
function beforeCursor(row: { created_at: string; id: string }, cursor: Cursor): boolean {
  if (row.created_at !== cursor.ts) return row.created_at < cursor.ts;
  return row.id < cursor.id;
}

/**
 * GET /v1/conversations/:id/attachments — the two-arm union gallery (D21).
 * Arm 1 (MMS): message_attachments JOINed through messages for the
 * conversation scope (message_attachments has no conversation_id column).
 * Arm 2 (generic): the D19 attachments table, which denormalizes
 * conversation_id (so note AND task attachments arrive with no join). The two
 * arms have DIFFERENT join shapes, so they are fetched separately, tagged with
 * a `source`, merged, and sorted (created_at, id) DESC in the API layer — never
 * a single SQL view. Cursor-paginated; each returned item carries a
 * freshly-minted short-lived signed URL (the endpoint is the single authorize +
 * sign point — the browser never holds a Storage grant).
 */
conversationsRoutes.get(
  "/conversations/:id/attachments",
  requireCapability("conversations.read"),
  async (c) => {
    const id = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const limit = parseLimit(c, 25, 100);
    const cursor = parseCursor(c);
    const env = getEnv(c.env);
    const db = getDb(env);

    // #261: bound the mint RATE before doing any work for it. This route signs
    // up to 100 objects per call, so it is the cheaper of the two side doors.
    await assertMintRateWithinLimit(env, companyId, c.get("userId"));

    const conversation = await findConversation(db, companyId, id);
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }

    await assertNumberLevel(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: conversation.phone_number_id as string | null,
      need: "read",
    });

    // Over-fetch limit+1 per arm so the merged, sliced result is correct
    // regardless of how the page boundary falls across the two arms.
    const fetchCount = limit + 1;

    // Arm 1 — MMS: message_attachments JOINed through messages (SPEC §6: the
    // conversation scope lives on messages, not message_attachments). The
    // embedded `messages!inner(...)` filters to this conversation + company.
    interface MmsArmRow {
      id: string;
      storage_path: string;
      content_type: string | null;
      size_bytes: number | null;
      created_at: string;
    }
    let mmsQuery = db
      .from("message_attachments")
      .select(
        "id,storage_path,content_type,size_bytes,created_at," +
          "messages!inner(conversation_id,company_id)",
      )
      .eq("company_id", companyId)
      .eq("messages.conversation_id", id)
      // #317: a reported file leaves the gallery for the whole workspace. This
      // route mints its own signed URLs, so without the filter it would be a
      // side door around the quarantine the /url route honours.
      .is("quarantined_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(fetchCount);
    if (cursor) mmsQuery = mmsQuery.or(keysetFilter("created_at", cursor));

    // Arm 2 — generic: the D19 table denormalizes conversation_id (no join).
    // Supplies both note and task attachments (task attachments for free, T7.2).
    interface GenericArmRow {
      id: string;
      owner_type: "note" | "task";
      storage_path: string;
      preview_path: string | null;
      preview_bytes: number | null;
      file_name: string | null;
      content_type: string | null;
      size_bytes: number | null;
      created_at: string;
    }
    let genericQuery = db
      .from("attachments")
      .select(
        "id,owner_type,storage_path,preview_path,preview_bytes,file_name,content_type,size_bytes,created_at",
      )
      .eq("company_id", companyId)
      .eq("conversation_id", id)
      // #689 E: a file on a task comment belongs to the task's activity.
      .in("owner_type", ["note", "task"])
      .is("deleted_at", null)
      .is("quarantined_at", null) // #317, same reason as the MMS arm above
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(fetchCount);
    if (cursor) genericQuery = genericQuery.or(keysetFilter("created_at", cursor));

    // The period anchor rides along so the egress claim below is one RPC.
    const [mmsResult, genericResult, { currentPeriodStart }] = await Promise.all([
      mmsQuery,
      genericQuery,
      companyPlanRow(db, companyId),
    ]);
    const mmsRows = unwrap<unknown>(mmsResult, "gallery mms arm") as MmsArmRow[];
    const genericRows = unwrap<GenericArmRow[]>(
      genericResult,
      "gallery generic arm",
    );

    // Tag + normalize each arm into the merged shape. MMS storage_path may
    // carry the legacy `mms-media/` bucket prefix (SPEC §6) — strip for signing.
    const merged: GalleryRow[] = [
      ...mmsRows.map((row) => ({
        id: row.id,
        source: "mms" as const,
        file_name: null,
        content_type: row.content_type,
        size_bytes: row.size_bytes,
        created_at: row.created_at,
        bucket: MMS_BUCKET,
        objectPath: row.storage_path.replace(/^mms-media\//, ""),
        // #240: MMS media has no derivative and does not need one — every
        // inbound item is ≤1 MB by carrier limit (D28). The original IS the
        // bounded preview here.
        renderPath: row.storage_path.replace(/^mms-media\//, ""),
        renderBytes: row.size_bytes,
      })),
      ...genericRows.map((row) => ({
        id: row.id,
        source: row.owner_type,
        file_name: row.file_name,
        content_type: row.content_type,
        size_bytes: row.size_bytes,
        created_at: row.created_at,
        bucket: ATTACHMENTS_BUCKET,
        objectPath: row.storage_path,
        // #240: the preview when there is one; the original otherwise, which
        // is what every row did before this shipped.
        renderPath: row.preview_path ?? row.storage_path,
        renderBytes: row.preview_path ? row.preview_bytes : row.size_bytes,
      })),
    ];

    // Defensive: if a cursor round-trip ever admits a boundary row, drop any
    // item not strictly before the cursor before sorting.
    const scoped = cursor
      ? merged.filter((row) => beforeCursor(row, cursor))
      : merged;
    scoped.sort(galleryDesc);

    const hasMore = scoped.length > limit;
    const pageRows = hasMore ? scoped.slice(0, limit) : scoped;
    const nextCursor =
      hasMore && pageRows.length > 0
        ? encodeCursor({
            ts: pageRows[pageRows.length - 1].created_at,
            id: pageRows[pageRows.length - 1].id,
          })
        : null;

    // #16: claim the page's egress (per-bucket subtotals, one shared pool)
    // BEFORE any signing — over the allowance the page 402s usage_cap_reached
    // and nothing is signed; a claim error signs nothing (fail closed). NULL
    // sizes claim 0, matching the /v1/attachments/:id/url route's posture.
    await assertEgressWithinAllowance(
      db,
      companyId,
      // #240: claim what is actually SERVED. Charging the original's size for
      // a 200 KB preview would spend a workspace's allowance on bytes that
      // never left — the opposite of what serving derivatives is for.
      pageRows.map((row) => ({
        bucket: row.bucket,
        path: row.renderPath,
        sizeBytes: row.renderBytes,
      })),
      MMS_SIGNED_URL_TTL_SECONDS,
      currentPeriodStart,
    );

    // Sign the page (short-lived), the single authorize+sign point.
    // #317: the disposition follows the type. This is the gallery for a
    // thread, so most rows ARE inline images and stay that way, but a PDF
    // a customer texted in reaches this list too, and it gets a download
    // like it does on the single-attachment route.
    const ttlOf = (row: GalleryRow) =>
      row.bucket === MMS_BUCKET
        ? MMS_SIGNED_URL_TTL_SECONDS
        : ATTACHMENT_SIGNED_URL_TTL_SECONDS;
    const signed = await signObjects(
      db,
      pageRows.map((row) => ({
        bucket: row.bucket,
        path: row.renderPath,
        ttlSeconds: ttlOf(row),
        contentType: row.content_type,
      })),
    );
    const data = pageRows.map((row, index) => {
      const result = signed[index];
      if ("error" in result) {
        throw new Error(
          `gallery signed URL failed (${row.bucket}/${row.renderPath}): ${result.error}`,
        );
      }
      return {
        id: row.id,
        source: row.source,
        kind: attachmentKind(row.content_type),
        file_name: row.file_name,
        content_type: row.content_type,
        size_bytes: row.size_bytes,
        created_at: row.created_at,
        url: result.url,
        expires_at: result.expiresAt,
        ttl_seconds: ttlOf(row),
        // #240: which object this URL points at. `size_bytes` stays the
        // ORIGINAL's (it is what a "12.4 MB" label means and what a download
        // will cost), so a client opening a lightbox needs this to know the
        // grid's URL is not the full-size bytes.
        variant: row.renderPath === row.objectPath ? "original" : "preview",
      };
    });

    return c.json({ data, next_cursor: nextCursor });
  },
);
