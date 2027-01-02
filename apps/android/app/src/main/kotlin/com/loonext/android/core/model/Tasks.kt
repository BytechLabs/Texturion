package com.loonext.android.core.model

import com.loonext.android.features.payments.PaymentRequest
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.jobs.JobPhotoLike

/**
 * A task is metadata over a real message; `done`/`status` are DERIVED from the
 * source message's done_at. Toggling done is PATCH /v1/messages/{message_id}.
 * D64: a task promoted from an answered call has no message (`message_id` null)
 * and owns its done state: PATCH /v1/tasks/{id}. [source] says which.
 */
@Serializable
data class Task(
    val id: String,
    val company_id: String,
    val message_id: String? = null,
    /** D64: which kind of thing the task promotes. Null on an older server. */
    val source: TaskSource? = null,
    /** D64: the promoted call (list and checklist rows); null for a message task. */
    val call: TaskSourceCall? = null,
    /** #689: null for a standalone task that was not linked to a conversation. */
    val conversation_id: String? = null,
    /** #689: the contact a standalone task was linked to. */
    val contact_id: String? = null,
    val title: String,
    val description: String = "",
    /** D236: what there is to do on it, in order. */
    val checklist: List<ChecklistLine> = emptyList(),
    val assigned_user_id: String? = null,
    val due_at: String? = null,
    val due_on: String? = null,
    val due_time_set: Boolean? = null,
    /** The next visit. On one person's list it is their own, when they go to one. */
    val scheduled_at: String? = null,
    /** On one person's list: who goes at [scheduled_at] instead of them. */
    val teammate_visit: TeammateVisit? = null,
    val published_work: List<PublishedWork> = emptyList(),
    /** Only in the answer to a change: the texts it would send. */
    val offers: List<TextOffer> = emptyList(),
    val calendar_hold: Boolean = false,
    val created_by_user_id: String,
    val created_at: String,
    val updated_at: String,
    /**
     * DERIVED fields: done-ness lives on the source message server-side, so
     * list/detail responses include these but MUTATION responses (POST/PATCH
     * /v1/tasks*) return the raw row WITHOUT them. Defaults keep a 2xx
     * mutation response decodable — requiring them made every successful
     * task mutation throw and surface a false "something went wrong". When
     * replacing UI state from a mutation response, preserve the previous
     * done/status rather than trusting these defaults.
     */
    val done: Boolean = false,
    /** When it was finished, and by whom. */
    val done_at: String? = null,
    val done_by_user_id: String? = null,
    val status: String = "open",
    /**
     * #237: whether this job texts its customer before it happens, and whether
     * they said they would be there.
     *
     * `confirmed_by` matters as much as `confirmed_at`: 'crew' is a note to
     * ourselves and 'customer' is a promise, and a screen showing them the same
     * way would let a dispatcher trust the weaker of the two. Defaulted, like
     * the derived fields above, so a mutation response without them decodes.
     */
    val reminders_off: Boolean = false,
    val confirmed_at: String? = null,
    val confirmed_by: String? = null,
    val contact: TaskContact? = null,
    /** Present on checklist rows (GET /v1/conversations/:id/tasks). */
    val attachment_count: Int? = null,
    /** On checklist rows: the open task this one waits for, by its title. */
    val blocked_by: String? = null,
    /**
     * #214 structured job address + provenance. All null for a task without an
     * address (and every pre-#214 row); `addr_provenance` is one of
     * message/contact/company/manual, or null. Returned by every task read
     * (TASK_COLUMNS) and echoed on create/update mutation rows.
     */
    val addr_street: String? = null,
    val addr_unit: String? = null,
    val addr_city: String? = null,
    val addr_state: String? = null,
    val addr_postal_code: String? = null,
    val addr_country: String? = null,
    val addr_provenance: String? = null,
    /**
     * #693: how much it matters ("none" | "low" | "normal" | "high" | "urgent"),
     * the workspace tags on it, and the repeating job it belongs to. All
     * defaulted so a payload from an older server still decodes.
     */
    val priority: String = "normal",
    val labels: List<TaskLabel> = emptyList(),
    val series_id: String? = null,
    val occurrence_no: Int? = null,
    val repeat: TaskRepeat? = null,
    /**
     * #689 C: everyone on the job, first assignee first, and their names.
     * [assigned_user_id] stays and equals the first. Defaulted LAST so an older
     * server's payload still decodes; read through [taskAssigneeIds], which
     * falls back to the single id for a payload that lacks the field.
     */
    val assignee_ids: List<String> = emptyList(),
    val assignees: List<TaskProfile> = emptyList(),
    /** #690: the workspace-wide task number, shown as "T-142". Null on an older server. */
    val number: Int? = null,
    /** #722: what this member may do to the task now (complete, reopen, trash); null from an older API. */
    val allowed_actions: List<String>? = null,
)

/** One line of a task's checklist. The id is made on the phone, so sending a line twice adds it once. */
@Serializable
data class ChecklistLine(val id: String, val text: String, val done: Boolean = false)

/**
 * One change to a checklist: lines added, one reworded or ticked, or one removed.
 * [at] puts a line back where it was. Making the same change twice is the same as once.
 */
@Serializable
data class ChecklistChange(
    val add: List<ChecklistLine>? = null,
    val at: Int? = null,
    val id: String? = null,
    val text: String? = null,
    val done: Boolean? = null,
    val remove: String? = null,
) {
    fun applyTo(lines: List<ChecklistLine>): List<ChecklistLine> {
        if (remove != null) return lines.filterNot { it.id == remove }
        if (add != null) {
            val new = add.filter { line -> lines.none { it.id == line.id } }
            val place = (at ?: lines.size).coerceAtMost(lines.size)
            return lines.take(place) + new + lines.drop(place)
        }
        return lines.map { if (it.id == id) it.copy(text = text ?: it.text, done = done ?: it.done) else it }
    }
}

@Serializable
data class PublishedWork(val id: String, val starts_at: String, val ends_at: String, val assignee_id: String, val visit: Boolean)

/** A text that would tell a customer about a change. It goes once somebody presses Send (D317). */
@Serializable
data class TextOffer(
    val id: String,
    val task_id: String? = null,
    val conversation_id: String = "",
    val body: String,
    /** Their name, or null when nobody typed one. */
    val recipient: String? = null,
    val phone_e164: String? = null,
    /** When it would go. Null means at once; it never goes at night, where they are. */
    val sends_at: String? = null,
    /** The time it says. Null when it is about something else. */
    val visit: OfferedVisit? = null,
    /** They replied STOP, so Loonext can neither text nor call them about it. */
    val opted_out: Boolean = false,
)

/** On the clock the text says it in. With neither, the visit is off. */
@Serializable
data class OfferedVisit(val at: String? = null, val on: String? = null, val timezone: String? = null)

/** POST /v1/tasks/:id/late-text answer: the text somebody may send now. */
@Serializable
data class LateText(val offers: List<TextOffer> = emptyList())

/** POST /v1/scheduled-messages/send answer: the texts that go. */
@Serializable
data class SentOffers(val sent: List<SentOffer> = emptyList())

@Serializable
data class SentOffer(val id: String)

/** #693: a workspace tag as it appears on a task. */
@Serializable
data class TaskLabel(
    val id: String,
    val name: String,
    val color: String? = null,
)

/** #693: when a repeat stops. `on` is a date (YYYY-MM-DD), `after` a count. */
@Serializable
data class TaskRepeatEnds(
    val kind: String = "never",
    val on: String? = null,
    val after: Int? = null,
)

/**
 * #693: the rule a repeating job follows. `kind` is "schedule" (fixed
 * calendar dates, needs a due date) or "after_done" (counted from completion).
 * The id and the rule details are defaulted because the contact timeline sends
 * only kind, unit, every, paused and stopped.
 */
@Serializable
data class TaskRepeat(
    val id: String = "",
    val kind: String,
    val unit: String,
    val every: Int = 1,
    val weekdays: List<Int>? = null,
    val month_day: Int? = null,
    val nth: Int? = null,
    val nth_weekday: Int? = null,
    val ends: TaskRepeatEnds = TaskRepeatEnds(),
    val paused: Boolean = false,
    val stopped: Boolean = false,
    val remind_customer: Boolean? = null,
)

/** D64: `source` on every task row: a message or an answered call. */
@Serializable
data class TaskSource(
    val kind: String,
    val id: String,
    /** #718: a message source's direction on list rows; "note" is a note. */
    val direction: String? = null,
)

/** D64: the call a task was promoted from. The recording path stays server-side. */
@Serializable
data class TaskSourceCall(
    val id: String,
    val call_session_id: String,
    val caller_e164: String? = null,
    val caller_name: String? = null,
    val outcome: String? = null,
    val forward_seconds: Int = 0,
    val started_at: String,
    val ended_at: String? = null,
    val contact_id: String? = null,
    val has_voicemail: Boolean = false,
)

@Serializable
data class TaskContact(
    val id: String,
    val name: String? = null,
    /** Says who it is while they have no name. */
    val phone_e164: String? = null,
)

@Serializable
data class TaskProfile(
    val user_id: String,
    val display_name: String? = null,
)

@Serializable
data class TaskSourceMessage(
    val id: String,
    val body: String,
    val done_at: String? = null,
    val done_by_user_id: String? = null,
    val created_at: String,
    val direction: String,
)

/**
 * Merged activity+discussion item: kind 'event' (task_* audit) or 'note'
 * (task-linked internal note). Modeled flat — the absent kind's fields null.
 */
@Serializable
data class TaskActivityItem(
    val kind: String,
    val id: String,
    val created_at: String,
    // kind = event
    val type: String? = null,
    val payload: JsonObject? = null,
    val actor_user_id: String? = null,
    val actor: TaskProfile? = null,
    // kind = note
    val body: String? = null,
    val author_user_id: String? = null,
    val author: TaskProfile? = null,
)

/** A file on a task comment (#689). */
@Serializable
data class TaskFeedFile(
    val id: String,
    val file_name: String? = null,
    val content_type: String? = null,
    val size_bytes: Long? = null,
    val created_at: String,
    /** A smaller picture stands in for it: for a video, one still of it. */
    val has_preview: Boolean = false,
)

/**
 * One entry of GET /v1/tasks/:id/activity (#689): kind 'event' (a change to the
 * task), 'comment' (written on the task) or 'note' (the thread note a message
 * task came from). Flat: the other kinds' fields stay null.
 */
@Serializable
data class TaskFeedItem(
    val kind: String,
    val id: String,
    val created_at: String,
    val body: String? = null,
    val author: TaskProfile? = null,
    val edited_at: String? = null,
    val attachments: List<TaskFeedFile> = emptyList(),
)

/**
 * #294 — POST /v1/tasks/:id/photos/share.
 *
 * `url` is the ONLY time the plaintext token exists outside the customer's hands
 * (D75); it is never returned again, by any route, to anybody.
 */
@Serializable
data class JobPhotoLink(
    val url: String,
    val expires_at: String,
)

/** D224: that a customer can open the task's photos, and until when. */
@Serializable
data class JobPhotoShare(
    val expires_at: String,
    /** "sent" or "failed" for the text that carried it. Null for a link nobody texted. */
    val text: String? = null,
)

/** One item of the D28 derived attachments union (no URL — mint per item). */
@Serializable
data class TaskAttachmentItem(
    override val id: String,
    val source: String,
    val kind: String,
    val file_name: String? = null,
    val content_type: String? = null,
    val size_bytes: Long? = null,
    val created_at: String,
    /**
     * #294 — the three fields that make a job record out of a file list.
     *
     * All inherited from the NOTE a file arrived on, never set per file: D28 keeps
     * a task's attachments a derived view, and a per-file label would be the third
     * upload path it removed. All null for the customer's own texted media, which
     * did not arrive in visits and is nobody's before.
     *
     * Defaulted so a client running against an older server still decodes.
     */
    val note_id: String? = null,
    val work_phase: String? = null,
    val added_by_user_id: String? = null,
    /** Who added the file itself: they may delete it. Null for a customer's own media. */
    val uploaded_by_user_id: String? = null,
    /** A smaller picture stands in for it: for a video, one still of it. */
    val has_preview: Boolean = false,
    /** Set while a reported file is on hold (D349). */
    val quarantined_at: String? = null,
) : JobPhotoLike {
    override val noteId: String? get() = note_id
    override val workPhase: String? get() = work_phase
    override val addedByUserId: String? get() = added_by_user_id
    override val createdAt: String get() = created_at
}

@Serializable
data class TaskReminderState(
    val state: String,
    val next_send_at: String? = null,
)

/** One visit to the customer, however many are going. */
@Serializable
data class TaskVisit(
    /** One of its bookings. Null for a visit known only by its time. */
    val id: String? = null,
    val starts_at: String,
    /** Empty when nobody is going yet. */
    val assignee_ids: List<String> = emptyList(),
)

/** What is left to ask for about a finished task, and where the form for it opens. */
@Serializable
data class TaskToBill(
    val quote_id: String,
    val conversation_id: String,
    val amount_cents: Int = 0,
    val currency: String = "usd",
    val description: String = "",
)

@Serializable
data class TaskSettled(val quote_id: String, val amount_cents: Int = 0, val currency: String = "usd")

@Serializable
data class NextTask(
    val id: String,
    val due_on: String? = null,
    val due_at: String? = null,
    val scheduled_at: String? = null,
)

@Serializable
data class LastTask(val id: String, val done_at: String)

/** One answer to "how far off are you", and the text it sends the customer. */
@Serializable
data class OnMyWayChoice(val minutes: Int, val text: String)

/** Whoever told the customer they are driving there, and when they said they'd arrive. */
@Serializable
data class ComingNow(val by: String, val there_at: String)

/** The visit of today, as the customer knows it (D296). */
@Serializable
data class TaskOnMyWay(
    val coming: ComingNow? = null,
    /** The same, once the visit got a later time that nobody has written to them about. */
    val expected: ComingNow? = null,
    /** Somebody told them so just now, and it never arrived. */
    val failed: Boolean = false,
    /** The text with the new time goes within a minute, so they are as good as told. */
    val sending: Boolean = false,
    /** This member can bring back that text, for a customer who still expects the old time. */
    val tell: Boolean = false,
    /** What this member can tell them now. */
    val choices: List<OnMyWayChoice> = emptyList(),
    /** They go there themselves, so they can push it back when they run late. */
    val late: Boolean = false,
    val conversation_id: String,
)

/** GET /v1/tasks/:id. viewer_level 'none' withholds conversation content. */
@Serializable
data class TaskDetail(
    val id: String,
    val company_id: String,
    val message_id: String? = null,
    val source: TaskSource? = null,
    /** D64: the promoted call; null for a message task or when withheld. */
    val source_call: TaskSourceCall? = null,
    /** #689: null for a standalone task that was not linked to a conversation. */
    val conversation_id: String? = null,
    /** The customer's newest conversation, for a task that hangs off none. */
    val customer_conversation_id: String? = null,
    /** #689: the contact a standalone task was linked to. */
    val contact_id: String? = null,
    val contact: TaskContact? = null,
    val title: String,
    val description: String = "",
    /** D236: what there is to do on it, in order. */
    val checklist: List<ChecklistLine> = emptyList(),
    val assigned_user_id: String? = null,
    val due_at: String? = null,
    val due_on: String? = null,
    val due_time_set: Boolean? = null,
    val scheduled_at: String? = null,
    /** The visits still ahead, soonest first. Withheld at 'none'. */
    val visits: List<TaskVisit> = emptyList(),
    /** Finished, and it comes back: the next one nobody has done. */
    val next_task: NextTask? = null,
    /** Finished, and nobody has asked for this much of what they agreed to (D338). */
    val to_bill: TaskToBill? = null,
    /** Once nothing is left to bill: the last thing that was asked for it. */
    val payment: PaymentRequest? = null,
    /** Or that somebody said so. */
    val settled: TaskSettled? = null,
    /** Or that nobody quoted or asked for it: the conversation where its money can be asked for (D345). */
    val ask_in: String? = null,
    /** Open, and done before: the last time it was. */
    val last_task: LastTask? = null,
    /** On the day of the visit. Null when there is nothing to say, and withheld at 'none'. */
    val on_my_way: TaskOnMyWay? = null,
    val calendar_hold: Boolean = false,
    val created_by_user_id: String,
    val created_at: String,
    val updated_at: String,
    /**
     * DERIVED fields: done-ness lives on the source message server-side, so
     * list/detail responses include these but MUTATION responses (POST/PATCH
     * /v1/tasks*) return the raw row WITHOUT them. Defaults keep a 2xx
     * mutation response decodable — requiring them made every successful
     * task mutation throw and surface a false "something went wrong". When
     * replacing UI state from a mutation response, preserve the previous
     * done/status rather than trusting these defaults.
     */
    val done: Boolean = false,
    /** When it was finished, and by whom. */
    val done_at: String? = null,
    val done_by_user_id: String? = null,
    val status: String = "open",
    /**
     * #237: whether this job texts its customer before it happens, and whether
     * they said they would be there. Defaulted for the same reason the derived
     * fields above are — a mutation response omits them.
     */
    val reminders_off: Boolean = false,
    val reminders: TaskReminderState? = null,
    val confirmed_at: String? = null,
    val confirmed_by: String? = null,
    val assignee: TaskProfile? = null,
    val created_by: TaskProfile? = null,
    val source_message: TaskSourceMessage? = null,
    val attachments: List<TaskAttachmentItem> = emptyList(),
    /** Null when no link is live, or for a member who can't share. */
    val photo_share: JobPhotoShare? = null,
    val activity: List<TaskActivityItem> = emptyList(),
    val viewer_level: String = "text",
    /**
     * #689 D: whether the caller follows this task. Defaulted because a
     * mutation response omits it, like the derived fields above.
     */
    val subscribed: Boolean = false,
    /** #214 structured job address + provenance (see [Task]). */
    val addr_street: String? = null,
    val addr_unit: String? = null,
    val addr_city: String? = null,
    val addr_state: String? = null,
    val addr_postal_code: String? = null,
    val addr_country: String? = null,
    val addr_provenance: String? = null,
    /**
     * #693: how much it matters ("none" | "low" | "normal" | "high" | "urgent"),
     * the workspace tags on it, and the repeating job it belongs to. All
     * defaulted so a payload from an older server still decodes.
     */
    val priority: String = "normal",
    val labels: List<TaskLabel> = emptyList(),
    val series_id: String? = null,
    val occurrence_no: Int? = null,
    val repeat: TaskRepeat? = null,
    /**
     * #689 C: everyone on the job, first assignee first, and their names.
     * [assigned_user_id] stays and equals the first. Defaulted LAST so an older
     * server's payload still decodes; read through [taskAssigneeIds], which
     * falls back to the single id for a payload that lacks the field.
     */
    val assignee_ids: List<String> = emptyList(),
    val assignees: List<TaskProfile> = emptyList(),
    /** #690: the workspace-wide task number, shown as "T-142". Null on an older server. */
    val number: Int? = null,
    /** #722: what this member may do to the task now (complete, reopen, trash); null from an older API. */
    val allowed_actions: List<String>? = null,
)

// ---------------------------------------------------------------------------
// #214 — AI task enrichment (a pure SUGGESTION the user reviews before saving)
// + the per-company opt-in. Mirrors apps/web/src/lib/api/types.ts.
// ---------------------------------------------------------------------------

/** Where a task's address came from — drives the provenance badge. */
object AddressProvenance {
    const val MESSAGE = "message"
    const val CONTACT = "contact"
    const val COMPANY = "company"
    const val MANUAL = "manual"
}

/**
 * #214 provenance badge copy — shown ONLY for AI sources (message/contact/
 * company). "manual" and null return null (no badge). Pure, unit-testable, and
 * shared by the make-task sheet and the task-detail address section.
 *
 * #228: [locale] is last and defaulted, so the badge tests are untouched while
 * the two screens that know their reader can pass it.
 */
fun addressProvenanceLabel(provenance: String?, locale: String? = null): String? = when (provenance) {
    AddressProvenance.MESSAGE -> AppStrings.translate(locale, "domain.addrFromMessage")
    AddressProvenance.CONTACT -> AppStrings.translate(locale, "domain.addrFromContact")
    AddressProvenance.COMPANY -> AppStrings.translate(locale, "domain.addrFromAreaCode")
    else -> null
}

/** #214 a structured task/job address (enrichment result + read-back). */
@Serializable
data class TaskAddress(
    val street: String? = null,
    val unit: String? = null,
    val city: String? = null,
    val state: String? = null,
    val postal_code: String? = null,
    val country: String? = null,
)

/**
 * #214 the POST /v1/tasks/enrich result — a pure SUGGESTION. Any field may be
 * null (toggle off, nothing found, or a degraded/failed call, which resolves to
 * this all-null shape client-side). `enrichment_disabled` is true only when the
 * endpoint short-circuited because every toggle is off.
 */
@Serializable
data class TaskEnrichment(
    val address: TaskAddress? = null,
    /** The model's provenance; never "manual" (that's a user edit, client-side). */
    val address_provenance: String? = null,
    val due_at: String? = null,
    val enrichment_disabled: Boolean = false,
)

/**
 * #214 per-company enrichment opt-in (Settings → AI). Defaults ON to match the
 * server (GET /v1/company/ai-settings returns {true,true} when unset), so an
 * absent-field decode or a missing cache also resolves to ON.
 */
@Serializable
data class CompanyAiSettings(
    val enrich_task_address: Boolean = true,
    val enrich_task_due: Boolean = true,
    /** Offer AI-drafted replies in the composer. Never sent for you. */
    val suggest_replies: Boolean = true,
    /**
     * One sentence about what the business does, used to ground Lou's drafts.
     * Null means Lou has been told nothing and may not describe the business.
     */
    val business_description: String? = null,
    /**
     * Transcribe new voicemails. Off leaves the recording exactly as it was:
     * this only decides whether the words appear beside it.
     */
    val transcribe_voicemail: Boolean = true,
    /**
     * #367/D89: ask callers for the problem and the address in the voicemail
     * greeting, and break the transcript out into those fields.
     *
     * The one Lou setting that defaults to FALSE — every other one produces
     * something a member reads before a customer sees it, and this one changes
     * what a stranger hears when they ring, in the business's own name.
     */
    val voicemail_intake: Boolean = false,
    /**
     * #507: after a call ends, the crew member holds a button on their own
     * phone and says what was agreed; Lou writes their words down for them to
     * check and post as a note.
     *
     * Their own voice, about a call that has ENDED — never the call, never the
     * customer. D117 is why that line is the whole design and not a detail.
     */
    val call_wrapup: Boolean = true,
    /**
     * #247: whether a long or long-forgotten thread can be summarised on demand.
     *
     * The broadest disclosure of the five — a whole conversation leaves for
     * inference rather than one message, one field, or one recording — which is
     * why it is its own toggle rather than folded into drafting. A workspace
     * comfortable with Lou drafting a reply from the last twelve messages has
     * not thereby agreed to send forty.
     */
    val summarize_threads: Boolean = true,
)

/** Matches the column's CHECK constraint (migration 20260724120000). */
const val BUSINESS_DESCRIPTION_MAX = 280

/**
 * POST /v1/conversations/:id/reply-suggestions — up to three drafts the person
 * reads and edits. An empty list is the normal "nothing to offer" answer
 * (toggle off, nothing to reply to, over the monthly cap, model unavailable).
 */
@Serializable
data class ReplySuggestions(
    val suggestions: List<String> = emptyList(),
    val suggestions_disabled: Boolean = false,
    /**
     * Lou has not been told what this business does. The prompt refuses to say
     * anything about the trade without that line, so every draft is thinner
     * until someone writes it.
     */
    val business_unknown: Boolean = false,
    /** Why the list is empty; absent on success. See replyDraftMessage. */
    val reason: String? = null,
)

/**
 * Plain-language copy for an empty result. One blanket "nothing to suggest"
 * hid real breakage behind what looked like a shrug, so each reason says what
 * happened and whether trying again will help. Mirrors
 * suggestionFailureMessage in apps/web/src/lib/api/reply-suggestions.ts.
 */
fun replyDraftMessage(reason: String?, locale: String? = null): String = AppStrings.translate(
    locale,
    when (reason) {
        "disabled" -> "domain.draftsDisabled"
        // #250: a thread somebody marked as spam never spends AI budget.
        "spam" -> "domain.draftsSpam"
        "nothing_to_reply" -> "domain.draftsNothingToReply"
        // #581: billing, not breakage — so it must not say "try again", which is
        // not what fixes it. The same KEY everywhere Lou refuses for this
        // reason, so the wording cannot drift between them.
        "subscription_inactive" -> "domain.louPausedForBilling"
        "over_cap" -> "domain.draftsOverCap"
        "rate_limited" -> "domain.draftsRateLimited"
        "model_error", "unavailable" -> "domain.louUnreachable"
        "unusable_output" -> "domain.draftsUnusable"
        else -> "domain.draftsNone"
    },
)

/**
 * #214 the confirmed (enriched or hand-entered) job address a create/update
 * body carries. Every field nullable — a partial address is legitimate;
 * `provenance` is the enrichment's own value for a confirmed suggestion, or
 * "manual" for a hand-typed/edited address.
 */
data class TaskAddressInput(
    val street: String? = null,
    val unit: String? = null,
    val city: String? = null,
    val state: String? = null,
    val postal_code: String? = null,
    val country: String? = null,
    val provenance: String,
)
