package com.loonext.android.core.data

import com.loonext.android.core.dashboard.DashboardLayout
import com.loonext.android.core.dashboard.DashboardLayoutReply
import com.loonext.android.core.model.ReplySuggestions
import com.loonext.android.core.model.SatisfactionReport
import com.loonext.android.core.model.CompanyAiSettings
import com.loonext.android.core.model.LouAnswer
import com.loonext.android.core.model.LouExchange
import com.loonext.android.core.model.LouQuestion
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactFieldsResponse
import com.loonext.android.core.model.ConversationListItem
import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.JoiningNote
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberFirsts
import com.loonext.android.core.model.NotificationItem
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.LeadSourceReport
import com.loonext.android.core.model.PipelineReportResponse
import com.loonext.android.core.model.ReferralMoment
import com.loonext.android.core.model.ReferralsView
import com.loonext.android.core.model.ResponseTimeReport
import com.loonext.android.core.model.ScheduleDecisionRequest
import com.loonext.android.core.model.ScheduleDecisionResult
import com.loonext.android.core.model.ScheduleDecisionsResponse
import com.loonext.android.core.model.SearchResult
import com.loonext.android.core.model.SpamReviewPage
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TaskAddressInput
import com.loonext.android.core.model.TaskEnrichment
import com.loonext.android.core.model.UnreadCount
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.pathSegment
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Thin, typed /v1 readers. Feature modules own their mutation repositories;
 * these are the shared list/bootstrap reads the shell needs.
 */
class MeRepository(private val api: ApiClient) {
    /** Company-exempt without [companyId]; hydrated company view with it. */
    suspend fun me(companyId: String? = null): Me =
        api.get("/v1/me", companyId = companyId)

    suspend fun updateDisplayName(name: String): JsonObject =
        api.patch("/v1/me", mapOf("display_name" to name), companyId = null)

    /**
     * #228: the language THIS member reads the app in.
     *
     * A JsonObject rather than a map, because `null` is a real value here and
     * not an omission: it means "ask the device, then the workspace", which is
     * the only way back to following the phone once somebody has chosen. A
     * `Map<String, String>` cannot carry it, and an omitted key is what the
     * route reads as "leave it alone".
     */
    suspend fun updateLocale(locale: String?): JsonObject =
        api.patch(
            "/v1/me",
            buildJsonObject {
                put("locale", if (locale == null) JsonNull else JsonPrimitive(locale))
            },
            companyId = null,
        )

    /**
     * #476: what this member has done in this workspace. NOT company-exempt,
     * unlike [me] — the answer is scoped to the workspace they are in, so the
     * id is required rather than optional.
     */
    suspend fun firsts(companyId: String): MemberFirsts =
        api.get("/v1/me/firsts", companyId = companyId)

    /**
     * #521: why this member was added, in the words of whoever added them.
     *
     * Its own route beside [firsts] for the same reason that one has one, and
     * read on the same terms: company-scoped, and only ever asked by the one
     * screen that shows it. `{ note: null, from: null }` is the ordinary
     * answer, so a caller must treat "nothing to say" as success.
     */
    suspend fun joiningNote(companyId: String): JoiningNote =
        api.get("/v1/me/joining-note", companyId = companyId)

    /**
     * #286: finished, or skipped — the same call either way, because a skip
     * that comes back tomorrow is not a skip. Idempotent server-side, so a
     * retry after a dropped response is a 200 rather than an error.
     */
    suspend fun markOriented(companyId: String): Map<String, Boolean> =
        api.post("/v1/me/oriented", companyId = companyId)

    /**
     * #540: which dashboard panels this member has put away.
     *
     * PUT because the body IS the whole set. A member switching two panels off is
     * describing the screen they want, not applying a delta to a state they cannot
     * see — two devices toggling from stale state would otherwise merge into a
     * layout neither of them asked for.
     *
     * There is no matching read: the set arrives on [me], embedded in the
     * membership, so the landing screen knows the layout before it draws.
     */
    suspend fun setDashboardHidden(
        companyId: String,
        hidden: List<String>,
    ): Map<String, List<String>> =
        api.put("/v1/me/dashboard", mapOf("hidden" to hidden), companyId = companyId)

    /**
     * #736: this member's own For you layout, or null to put the default back.
     *
     * The body is built as a JSON object because the Worker's schema requires the
     * `layout` KEY and the client encoder omits null properties: a reset sent as a
     * data class would arrive as `{}` and be refused.
     */
    suspend fun setDashboardLayout(
        companyId: String,
        layout: DashboardLayout?,
    ): DashboardLayoutReply = api.put(
        "/v1/me/dashboard-layout",
        buildJsonObject {
            put(
                "layout",
                if (layout == null) {
                    JsonNull
                } else {
                    // Written out rather than encoded: an encoder drops a size
                    // equal to its default, and the Worker requires every one.
                    buildJsonObject {
                        put(
                            "panels",
                            kotlinx.serialization.json.JsonArray(
                                layout.panels.map { entry ->
                                    buildJsonObject {
                                        put("id", JsonPrimitive(entry.id))
                                        put("size", JsonPrimitive(entry.size))
                                    }
                                },
                            ),
                        )
                    }
                },
            )
        },
        companyId = companyId,
    )
}

class ForYouRepository(private val api: ApiClient) {
    suspend fun forYou(companyId: String, lineId: String? = null): ForYou =
        api.get("/v1/for-you", companyId = companyId, query = mapOf("phone_number_id" to lineId))

    suspend fun scheduleDecisions(companyId: String): ScheduleDecisionsResponse =
        api.get("/v1/calendar/attention", companyId = companyId)

    suspend fun resolveScheduleDecision(companyId: String, id: String, request: ScheduleDecisionRequest): ScheduleDecisionResult =
        api.post("/v1/calendar/attention/${pathSegment(id)}/resolve", request, companyId = companyId)

    /**
     * #239: the response-time report. Its own call rather than a section of
     * /v1/for-you — it answers a different question (how are we doing) from the
     * queue (what needs doing), and it is windowed, so folding it in would make
     * the queue refetch every time somebody switched 7/30/90 days.
     */
    suspend fun responseTime(companyId: String, days: Int): ResponseTimeReport =
        api.get("/v1/reports/response-time", mapOf("days" to "$days"), companyId)

    /**
     * #354: quoted, won, still out. Its own read for the same reason the
     * response time above is — it answers "how are we doing" rather than "what
     * needs doing", and folding it into the queue would refetch everything.
     */
    /**
     * #313: how customers rate the work. Windowed like its two neighbours and
     * read separately for the same reason.
     */
    suspend fun satisfaction(companyId: String, days: Int = 30): SatisfactionReport =
        api.get("/v1/reports/satisfaction", mapOf("days" to "$days"), companyId)

    suspend fun pipeline(companyId: String, days: Int = 30): PipelineReportResponse =
        api.get("/v1/reports/pipeline", mapOf("days" to "$days"), companyId)

    /**
     * #301: where these customers came from. Fixed at 30 days like the
     * pipeline beside it — "where did this month's work come from" is the
     * question, not a window somebody tunes.
     */
    suspend fun leadSources(companyId: String, days: Int = 30): LeadSourceReport =
        api.get("/v1/reports/lead-sources", mapOf("days" to "$days"), companyId)

    /**
     * #342: spam marks that do not look like spam. Its own call rather than a
     * section of /v1/for-you — it answers a different question and is empty on
     * nearly every day.
     */
    suspend fun spamReview(companyId: String): SpamReviewPage =
        api.get("/v1/spam-review", companyId = companyId)

    /**
     * #288: has this crew earned the referral ask?
     *
     * Its own read, and a cheap one — five facts and a decision the server has
     * already made. Behind `billing.manage` like the rest of the referrals
     * router, so the caller checks the capability before asking rather than
     * collecting a 403 on every trip through the home screen.
     */
    suspend fun referralMoment(companyId: String): ReferralMoment =
        api.get("/v1/referrals/moment", companyId = companyId)

    /**
     * #288: the link itself. Reading it mints a code the first time, so the home
     * screen reads it only for a crew it is about to ask.
     */
    suspend fun referrals(companyId: String): ReferralsView =
        api.get("/v1/referrals", companyId = companyId)

    /**
     * #288: "Not now." 204 and no body, so nothing is decoded — the card is
     * already gone by the time this lands, and making a refusal wait on a round
     * trip would make saying no feel slower than saying yes.
     */
    suspend fun dismissReferralAsk(companyId: String) {
        // raw, not post<T>: a 204 has no body, and decoding an empty string into
        // anything throws. The winback dismissal beside it does the same.
        api.raw("POST", "/v1/referrals/dismiss", body = "{}", companyId = companyId)
    }

    /**
     * #342: the two answers to the review prompt. Lifting the mark puts the
     * thread back in the inbox; confirming it says "yes, still spam" without
     * making the decision permanent again — new activity can raise it later.
     */
    suspend fun answerSpamReview(
        companyId: String,
        conversationId: String,
        notSpam: Boolean,
    ) {
        api.patch<JsonObject, JsonObject>(
            "/v1/conversations/${pathSegment(conversationId)}",
            if (notSpam) {
                buildJsonObject { put("is_spam", false) }
            } else {
                buildJsonObject { put("spam_reviewed", true) }
            },
            companyId = companyId,
        )
    }
}

class InboxRepository(private val api: ApiClient) {
    suspend fun conversations(
        companyId: String,
        status: String? = null,
        assignedUserId: String? = null,
        tagId: String? = null,
        spam: Boolean? = null,
        unread: Boolean? = null,
        pinned: String? = null,
        q: String? = null,
        cursor: String? = null,
        limit: Int = 25,
    ): Page<ConversationListItem> = api.get(
        "/v1/conversations",
        query = mapOf(
            "status" to status,
            "assigned_user_id" to assignedUserId,
            "tag_id" to tagId,
            "is_spam" to spam?.toString(),
            "unread" to unread?.toString(),
            "pinned" to pinned,
            "q" to q,
            "cursor" to cursor,
            "limit" to limit.toString(),
        ),
        companyId = companyId,
    )
}

class TasksRepository(private val api: ApiClient) {
    /**
     * NO params silently means status=open + assignee=me; ANY param disables
     * both defaults (mirror the web's status=open sentinel when filtering).
     */
    suspend fun tasks(
        companyId: String,
        status: String? = null,
        assignedUserId: String? = null,
        unassigned: Boolean? = null,
        q: String? = null,
        dueBefore: String? = null,
        dueAfter: String? = null,
        overdue: Boolean? = null,
        /** #520: the jobs on ONE thread, which is how a composer asks. */
        conversationId: String? = null,
        cursor: String? = null,
        limit: Int = 25,
    ): Page<Task> = api.get(
        "/v1/tasks",
        query = mapOf(
            "status" to status,
            "assigned_user_id" to assignedUserId,
            "unassigned" to unassigned?.toString(),
            "q" to q,
            "due_before" to dueBefore,
            "due_after" to dueAfter,
            "overdue" to overdue?.toString(),
            "conversation_id" to conversationId,
            "cursor" to cursor,
            "limit" to limit.toString(),
        ),
        companyId = companyId,
    )
}

class ContactsRepository(private val api: ApiClient) {
    suspend fun contacts(
        companyId: String,
        q: String? = null,
        cursor: String? = null,
        limit: Int = 25,
        /**
         * #459: read the digits in [q] as keypad letters too, so 2-6-2 finds
         * "Bob". Opt-in, because in a search box "416" means an area code and
         * quietly returning names as well would answer a question nobody asked.
         */
        t9: Boolean = false,
        /**
         * #291: narrow to ONE answer in one of the workspace's own fields.
         * Both halves or neither — the server refuses a field with no value,
         * because "has any answer" and "has none" are different questions and
         * guessing either would filter somebody's list by a rule they did not
         * choose.
         */
        field: String? = null,
        value: String? = null,
        /** #695: only contacts carrying this workspace tag. */
        tagId: String? = null,
        sort: String? = null,
    ): Page<Contact> = api.get(
        "/v1/contacts",
        query = mapOf(
            "q" to q,
            "cursor" to cursor,
            "limit" to limit.toString(),
            "t9" to if (t9 && !q.isNullOrEmpty()) "1" else null,
            "field" to field,
            // Sent even when empty: "" is a real answer on a custom field, and
            // dropping it would silently widen the list back to everybody.
            "value" to if (field != null) value.orEmpty() else null,
            "tag_id" to tagId,
            "sort" to sort,
        ),
        companyId = companyId,
    )

    /**
     * #291: the fields this workspace defined for its own trade.
     *
     * Here as well as on `ContactMutations`, because the two screens that need
     * them hold different objects: the contacts LIST builds its filter chips
     * from this repository, the contact DETAIL fills values in through the
     * mutations. One method on the wrong one compiles nowhere and is found by
     * whichever client is checked first.
     */
    suspend fun contactFields(companyId: String): ContactFieldsResponse =
        api.get("/v1/contact-fields", companyId = companyId)
}

class NotificationsRepository(private val api: ApiClient) {
    suspend fun feed(companyId: String, cursor: String? = null): Page<NotificationItem> =
        api.get(
            "/v1/notifications",
            query = mapOf("cursor" to cursor),
            companyId = companyId,
        )

    suspend fun unreadCount(companyId: String): UnreadCount =
        api.get("/v1/notifications/unread-count", companyId = companyId)

    suspend fun markAllRead(companyId: String) {
        api.post<kotlinx.serialization.json.JsonObject>(
            "/v1/notifications/mark-all-read",
            companyId = companyId,
        )
    }
}

class SearchRepository(private val api: ApiClient) {
    suspend fun search(companyId: String, q: String, cursor: String? = null): SearchResult =
        api.get(
            "/v1/search",
            query = mapOf("q" to q, "cursor" to cursor),
            companyId = companyId,
        )
}

/**
 * #214 — the task-enrichment call + the per-company AI opt-in. The enrichment
 * POST is session-cached per (company, message): reopening the make-task sheet
 * for the same message reuses the cached suggestion instead of spending another
 * AI call (mirror apps/web/src/lib/api/task-enrichment.ts). One instance lives
 * in the object graph so the cache is process-lifetime = app session, cleared
 * only on process restart. NEVER throws to the caller — any error resolves to
 * the empty enrichment so task creation is never blocked by the AI path.
 */
class AiRepository(private val api: ApiClient) {
    /** Session cache, keyed by "companyId:messageId". Thread-safe. */
    private val enrichmentCache = ConcurrentHashMap<String, TaskEnrichment>()

    /** GET /v1/company/ai-settings (member) — defaults to all-off when unset. */
    suspend fun getAiSettings(companyId: String): CompanyAiSettings =
        api.get("/v1/company/ai-settings", companyId = companyId)

    /** PATCH /v1/company/ai-settings (admin) — same body/shape. */
    suspend fun updateAiSettings(
        companyId: String,
        settings: CompanyAiSettings,
    ): CompanyAiSettings =
        api.patch("/v1/company/ai-settings", settings, companyId = companyId)

    /**
     * POST /v1/tasks/enrich — infer an address + due date/time from task text.
     * Session-cached per (company, message). Never rejects: any network/decode
     * error resolves to the empty enrichment. The cached value (including an
     * empty/disabled one) is reused so a second sheet-open never re-spends.
     */
    suspend fun enrichTask(
        companyId: String,
        text: String,
        messageId: String?,
        conversationId: String?,
    ): TaskEnrichment = enrichTask(companyId, messageId, buildJsonObject {
        put("text", text)
        if (messageId != null) put("message_id", messageId)
        if (conversationId != null) put("conversation_id", conversationId)
    })

    suspend fun enrichVoicemailTask(companyId: String, callId: String): TaskEnrichment =
        enrichTask(companyId, "call:$callId", buildJsonObject { put("source_call_id", callId) })

    private suspend fun enrichTask(
        companyId: String,
        sourceKey: String?,
        body: JsonObject,
    ): TaskEnrichment {
        val key = sourceKey?.let { "$companyId:$it" }
        if (key != null) enrichmentCache[key]?.let { return it }
        val result = try {
            api.post<TaskEnrichment, JsonObject>(
                "/v1/tasks/enrich",
                body,
                companyId = companyId,
            )
        } catch (e: CancellationException) {
            // The sheet was dismissed mid-enrich: never swallow cancellation and
            // never poison the cache with an empty result — leave the key unset
            // so reopening re-runs the (possibly already server-billed) call.
            throw e
        } catch (_: Exception) {
            TaskEnrichment()
        }
        if (key != null) enrichmentCache[key] = result
        return result
    }

    /**
     * POST /v1/conversations/:id/reply-suggestions — drafted replies for the
     * open thread. `draft` is whatever is already typed, so the server finishes
     * that sentence instead of talking past it.
     *
     * NOT cached: each call is a metered request the person asked for, and a
     * draft is only useful for the conversation as it stands right now. Never
     * rejects — any network/decode failure resolves to no suggestions, so the
     * composer degrades to exactly what it was before.
     */
    suspend fun suggestReplies(
        companyId: String,
        conversationId: String,
        draft: String,
    ): ReplySuggestions = try {
        api.post<ReplySuggestions, JsonObject>(
            "/v1/conversations/${pathSegment(conversationId)}/reply-suggestions",
            buildJsonObject {
                if (draft.isNotBlank()) put("draft", draft)
            },
            companyId = companyId,
        )
    } catch (e: CancellationException) {
        // The composer moved on mid-request: never swallow cancellation.
        throw e
    } catch (_: Exception) {
        ReplySuggestions(reason = "model_error")
    }

    /** POST /v1/lou/ask. Nothing asked or answered is stored on the server. */
    suspend fun askLou(companyId: String, question: String, earlier: List<LouExchange>): LouAnswer =
        api.post("/v1/lou/ask", LouQuestion(question, earlier), companyId = companyId)

    /**
     * #431 — record what a human did with one piece of AI output.
     *
     * We metered every AI unit we spent and recorded nothing about whether
     * anyone used it, so "is Lou worth what it costs?" was unanswerable rather
     * than merely unanswered. `feature` is a LEDGER key and `outcome` one of
     * three enum strings; no message content ever leaves the device for this.
     *
     * Silent on failure by design. Losing an outcome costs a data point;
     * surfacing an error here would cost the person sending a text their
     * attention at the worst possible moment.
     */
    suspend fun reportAiOutcome(companyId: String, feature: String, outcome: String) {
        try {
            api.post<JsonObject, JsonObject>(
                "/v1/ai/outcome",
                buildJsonObject {
                    put("feature", JsonPrimitive(feature))
                    put("outcome", JsonPrimitive(outcome))
                },
                companyId = companyId,
            )
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Intentionally silent. See above.
        }
    }
}

/**
 * #214 build the nested `address` object for a create/update body — explicit
 * nulls for absent fields (mirroring the web client), `provenance` always sent.
 * The server RPC forces provenance to null when every field is empty.
 */
fun taskAddressJson(address: TaskAddressInput): JsonObject = buildJsonObject {
    fun field(name: String, value: String?) =
        put(name, value?.let { JsonPrimitive(it) } ?: JsonNull)
    field("street", address.street)
    field("unit", address.unit)
    field("city", address.city)
    field("state", address.state)
    field("postal_code", address.postal_code)
    field("country", address.country)
    put("provenance", address.provenance)
}
