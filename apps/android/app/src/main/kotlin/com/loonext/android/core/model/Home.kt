package com.loonext.android.core.model

import com.loonext.android.core.i18n.AppStrings
import kotlinx.serialization.Serializable

// --- For You (D23) ---

@Serializable
data class ForYouWaiting(
    val conversation_id: String,
    val status: String,
    val contact: ContactSummary? = null,
    val assigned_user_id: String? = null,
    val last_message_at: String,
    val unread: Boolean = false,
    /** 0 a late task, 1 unread, 2 read and unanswered (lower = more urgent). */
    val urgency: Int = 2,
    val last_message: ConversationSnippet? = null,
    val missed_call: ForYouMissedCall? = null,
)

/** A call nobody took or returned, with nothing said on either side since. */
@Serializable
data class ForYouMissedCall(val at: String, val voicemail: Boolean = false)

/** A visit somebody else is going to. */
@Serializable
data class TeammateVisit(val name: String? = null, val starts_at: String)

/** What a For you row says about a task. */
interface QueuedTask {
    val title: String
    val due_at: String?

    /** The day alone, when no time was given. */
    val due_on: String?
    val scheduled_at: String?
    val overdue: Boolean
    val customer: String?
    val address: String?
    val teammate_visit: TeammateVisit? get() = null
    val calendar_hold: Boolean get() = false
}

@Serializable
data class ForYouTask(
    val task_id: String,
    override val title: String,
    /** Null for a standalone task with no conversation (#689). */
    val conversation_id: String? = null,
    /** Null for a task promoted from a call (D64), or a standalone one. */
    val message_id: String? = null,
    val assigned_user_id: String? = null,
    override val due_at: String? = null,
    override val due_on: String? = null,
    /** When this member is next booked on it in Planner. */
    override val scheduled_at: String? = null,
    /** The next visit somebody else is going to, when this member has none. */
    override val teammate_visit: TeammateVisit? = null,
    override val overdue: Boolean = false,
    override val calendar_hold: Boolean = false,
    override val customer: String? = null,
    override val address: String? = null,
) : QueuedTask

/**
 * #342 — one spam-marked thread whose activity does not look like spam.
 *
 * A spam-marked thread appends silently, never notifies, and is frozen at the
 * moment it was marked, so it sinks in every list including the spam filter.
 * Right for a robotexter, catastrophic for a mis-tap: the customer keeps
 * texting and the business believes they stopped.
 */
@Serializable
data class SpamReviewItem(
    val conversation_id: String,
    val contact: ContactSummary? = null,
    val marked_at: String,
    val marked_by_user_id: String? = null,
    /** Inbound since the mark, or since it was last confirmed. */
    val inbound_since: Int = 0,
    /** The REAL latest inbound time — not the frozen list sort key. */
    val last_inbound_at: String,
    /** We texted this number before marking it. The strongest signal. */
    val we_texted_them: Boolean = false,
    /** Messages spread across days rather than one burst. */
    val sustained: Boolean = false,
    val high_volume: Boolean = false,
)

@Serializable
data class SpamReviewPage(val data: List<SpamReviewItem> = emptyList())

/**
 * #342: why this thread was raised, in the order the signals are trusted.
 * A count alone reads as a counter; naming the signal reads as the mistake it
 * probably is.
 *
 * #228: [locale] is last and defaulted, so a caller that has not been given the
 * reader's language keeps the English it had.
 */
fun spamReviewReason(item: SpamReviewItem, locale: String? = null): String = when {
    item.we_texted_them -> AppStrings.translate(locale, "domain.spamWhyTexted")
    item.sustained -> AppStrings.translate(locale, "domain.spamWhySustained")
    else -> AppStrings.translate(
        locale,
        "domain.spamWhyCount",
        mapOf("count" to item.inbound_since.toString()),
    )
}

@Serializable
data class ForYouTriageConversation(
    val conversation_id: String,
    val status: String,
    val contact: ContactSummary? = null,
    val last_message_at: String,
    val unread: Boolean = false,
    val last_message: ConversationSnippet? = null,
    val missed_call: ForYouMissedCall? = null,
)

/** A customer of somebody who is off today, so anybody's answer will do (D350). */
@Serializable
data class ForYouCovering(
    val conversation_id: String,
    val status: String,
    val contact: ContactSummary? = null,
    val assignee_name: String? = null,
    val last_message_at: String,
    val last_message: ConversationSnippet? = null,
    val missed_call: ForYouMissedCall? = null,
)

@Serializable
data class ForYouTriageTask(
    val task_id: String,
    override val title: String,
    val conversation_id: String? = null,
    /** Null for a task promoted from a call (D64), or a standalone one. */
    val message_id: String? = null,
    override val due_at: String? = null,
    override val due_on: String? = null,
    /** The next visit booked for it, before anybody is going. */
    override val scheduled_at: String? = null,
    override val overdue: Boolean = false,
    override val customer: String? = null,
    override val address: String? = null,
) : QueuedTask

/**
 * #293 — one follow-up reminder that has come DUE.
 *
 * Its own section rather than folded into "waiting on you": that one means
 * "you have not answered them". This means "they have not answered YOU, and
 * you asked to be told" — a different job, and the highest-value one in the
 * business to be reminded about.
 */
@Serializable
data class ForYouFollowUp(
    val conversation_id: String,
    val status: String,
    val contact: ContactSummary? = null,
    val last_message_at: String,
    val unread: Boolean = false,
    /** When you asked to be reminded. Always past by the time it is here. */
    val due_at: String,
    /** The reason you gave, if you gave one. */
    val note: String? = null,
    val last_message: ConversationSnippet? = null,
)

/** Owner/admin-only strip; the whole field is null for a member. */
@Serializable
data class ForYouTriage(
    val conversations: List<ForYouTriageConversation> = emptyList(),
    val tasks: List<ForYouTriageTask> = emptyList(),
)

/**
 * GET /v1/reports/response-time (#239) — how fast this workspace answers a NEW
 * customer, and how that changed since they started.
 *
 * Every number here is computed server-side; the client does no arithmetic on
 * them. A median computed twice is a median that can disagree with itself, and
 * the whole value of this metric is that the crew trusts it. The definition lives
 * in docs/RESPONSE-TIME.md.
 */
@Serializable
data class ResponseTimeSide(
    val leads: Int = 0,
    val answered: Int = 0,
    val median_seconds: Double? = null,
)

@Serializable
data class ResponseTimeMember(
    val user_id: String,
    val answered: Int = 0,
    val median_seconds: Double? = null,
    val name: String? = null,
)

/**
 * #482: one line's response time.
 *
 * ALREADY labelled and already filtered by the server — an empty list means the
 * leads arrived on one number, where this row would repeat the headline. There
 * is no condition here to get wrong, which is the point: the same rule written
 * in three clients is three chances to disagree about it.
 */
@Serializable
data class ResponseTimeNumber(
    val phone_number_id: String,
    /** The number a person would recognise, e.g. "+14165551234". */
    val number_e164: String,
    /** What the crew calls it, when somebody named it. */
    val label: String? = null,
    val leads: Int = 0,
    val answered: Int = 0,
    val median_seconds: Double? = null,
)

@Serializable
data class ResponseTimeBaseline(
    val leads: Int = 0,
    val answered: Int = 0,
    val median_seconds: Double? = null,
)

@Serializable
data class ResponseTimeWindow(val days: Int = 30)

/**
 * #313 — the satisfaction report, hand-ported from the web client's type.
 *
 * Every refusal in here is the SERVER's: `average` arrives null when the sample
 * is too thin to mean anything, and `by_member` arrives null when the owner has
 * not turned per-person scores on. This client never fills either gap — the
 * whole point is that three clients cannot disagree about when five answers
 * become a trend.
 */
@Serializable
data class SatisfactionMember(
    val user_id: String = "",
    /** Null when the profile row is missing — our gap, not "Unknown". */
    val name: String? = null,
    val answered: Int = 0,
    /** Null when this member alone is under the floor. */
    val average: Double? = null,
)

@Serializable
data class SatisfactionBaseline(
    val since: String = "",
    val until: String = "",
    val answered: Int = 0,
    val average: Double = 0.0,
)

@Serializable
data class PoorRatedJob(
    val task_id: String,
    val score: Int,
    val title: String? = null,
)

@Serializable
data class SatisfactionReport(
    val window: ResponseTimeWindow = ResponseTimeWindow(),
    val asked: Int = 0,
    val answered: Int = 0,
    val average: Double? = null,
    val sample_too_small: Boolean = false,
    val minimum_sample: Int = 0,
    val distribution: Map<String, Int> = emptyMap(),
    /** Jobs that needed a call back. Each already woke somebody that day. */
    val poor: Int = 0,
    val poor_jobs: List<PoorRatedJob> = emptyList(),
    val by_member: List<SatisfactionMember>? = null,
    val per_member_enabled: Boolean = false,
    val baseline: SatisfactionBaseline? = null,
    val improved_by: Double? = null,
    val truncated: Boolean = false,
    val row_limit: Int = 0,
)

@Serializable
data class UnansweredCustomer(
    val conversation_id: String,
    val contact: ContactSummary,
    /** When they first wrote or called. */
    val opened_at: String,
)

@Serializable
data class ResponseTimeReport(
    val window: ResponseTimeWindow = ResponseTimeWindow(),
    val leads: Int = 0,
    val answered: Int = 0,
    /** The leak, named. Never hidden beside the median it would otherwise flatter. */
    val unanswered: Int = 0,
    /** Who they are, newest first, a hundred at most (D380). */
    val unanswered_customers: List<UnansweredCustomer> = emptyList(),
    val median_seconds: Double? = null,
    val p90_seconds: Double? = null,
    val business_hours: ResponseTimeSide = ResponseTimeSide(),
    val after_hours: ResponseTimeSide = ResponseTimeSide(),
    /** NULL means the owner has not opted in — not that the crew answered nothing. */
    val by_member: List<ResponseTimeMember>? = null,
    /** #482: slowest line first. Empty for a one-number workspace. */
    val by_number: List<ResponseTimeNumber> = emptyList(),
    val per_member_enabled: Boolean = false,
    val baseline: ResponseTimeBaseline? = null,
    val baseline_unavailable: String? = null,
    val improved_by_seconds: Double? = null,
    val split_truncated: Boolean = false,
    val split_row_limit: Int = 0,
)

/**
 * #306: what each list holds in all. The server sends the first twenty of each.
 * Null from a server that is behind this app, and then the rows are counted.
 */
@Serializable
data class ForYouTotals(
    val waiting_on_you: Int = 0,
    val my_tasks: Int = 0,
    val triage_conversations: Int = 0,
    val triage_tasks: Int = 0,
    val covering: Int = 0,
    /** #293: follow-up reminders that have come due. */
    val follow_ups: Int = 0,
)

/** A card payment their bank took back, and until when Stripe takes an answer (D365). */
@Serializable
data class ForYouDispute(
    val conversation_id: String,
    val answer_by: String,
    val contact: ContactSummary,
)

@Serializable
data class ForYouTextAlert(
    val conversation_id: String,
    /** text_failed, opt_out_hint, or not_told (not_told_opted_out for somebody who replied STOP): their visit changed, and nobody has sent the text about it (D317). */
    val kind: String,
    val contact: ContactSummary,
)

@Serializable
data class ForYou(
    /**
     * #293. Empty from an older Worker, which is "no reminders" — the state
     * every client written before this shipped was already rendering.
     */
    val follow_ups: List<ForYouFollowUp> = emptyList(),
    val text_alerts: List<ForYouTextAlert> = emptyList(),
    /** Only for somebody who can answer them, soonest first. */
    val disputes: List<ForYouDispute> = emptyList(),
    /** Unsent texts for customers who still believe what they were told before. */
    val not_told: List<TextOffer> = emptyList(),
    val waiting_on_you: List<ForYouWaiting> = emptyList(),
    val covering: List<ForYouCovering> = emptyList(),
    val my_tasks: List<ForYouTask> = emptyList(),
    val triage: ForYouTriage? = null,
    /** #306. Null from an older Worker; see [ForYouTotals]. */
    val totals: ForYouTotals? = null,
    /** Somebody else could take a customer nobody has yet. */
    val has_teammates: Boolean = false,
)

// --- Notifications (D24 derived feed) ---

object NotificationType {
    const val INBOUND_MESSAGE = "inbound_message"
    const val ASSIGNED = "assigned"
    const val TASK_ASSIGNED = "task_assigned"
    const val MISSED_CALL = "missed_call"
    const val MENTION = "mention"
    const val WEBHOOK_DISABLED = "webhook_disabled"
}

@Serializable
data class NotificationItem(
    val id: String,
    val type: String,
    val conversation_id: String? = null,
    val message_id: String? = null,
    val task_id: String? = null,
    val contact: ContactSummary? = null,
    val created_at: String,
    val unread: Boolean = false,
)

/**
 * #343 - whether the workspace's daily notification allowance is spent.
 *
 * At the ceiling notifications stop reaching EVERY member while only the owner
 * is emailed, so a tech's phone just goes quiet and the reasonable inference is
 * that the business had a slow afternoon. `resets_at` is the company's next
 * LOCAL midnight.
 */
@Serializable
data class AlertPause(
    val email_paused: Boolean = false,
    val push_paused: Boolean = false,
    val resets_at: String? = null,
) {
    val anyPaused: Boolean get() = email_paused || push_paused
}

@Serializable
data class UnreadCount(
    val count: Int,
    /** #343. Null from an older Worker - treat as nothing paused. */
    val alert_pause: AlertPause? = null,
    val unread_conversations: Int? = null,
)

@Serializable
data class MarkReadResult(val last_seen_at: String)

/** POST /v1/notifications/:id/read — false when it was already read. */
@Serializable
data class NewlyRead(val newly_read: Boolean)

/** GET /v1/notification-prefs (+ vapid_public_key for web; unused natively). */
@Serializable
data class NotificationPrefs(
    val email_enabled: Boolean,
    val push_enabled: Boolean,
    /**
     * #244: this member's own do-not-disturb window, "22:00"/"07:00". Both or
     * neither — half a window is not a window. Null on every member who has
     * not set one.
     */
    val quiet_from: String? = null,
    val quiet_to: String? = null,
    /** Their own zone; null falls back to the workspace's. */
    val quiet_timezone: String? = null,
    /**
     * #297: category -> "immediate" | "batched" | "summary". An ABSENT key
     * means immediate, which is what every member receives today — so an empty
     * map and "never touched this" are the same state, deliberately.
     */
    val delivery: Map<String, String> = emptyMap(),
    /** How long a group waits. Null when nothing is grouped. */
    val batch_window_minutes: Int? = null,
    /** When the daily summary goes, in their own clock. Null = no summary. */
    val summary_at: String? = null,
)

/**
 * #354 — one period's pipeline, as GET /v1/reports/pipeline returns it.
 *
 * Every figure is computed server-side: a win rate computed twice is a win rate
 * that can disagree with itself, and this one is a claim about the customer's
 * own business.
 */
@Serializable
data class PipelineOpenItem(
    val id: String,
    val conversation_id: String,
    val label: String? = null,
    val amount_cents: Int? = null,
    val currency: String? = null,
)

/** A quote that was won or lost, and whose it was. */
@Serializable
data class DecidedQuote(
    val conversation_id: String,
    val outcome: String,
    val at: String,
    val contact: ContactSummary,
    /** Null with the amount when somebody only marked the conversation, and no quote was sent from here. */
    val description: String? = null,
    /** What the customer gave as the reason, or whoever heard it wrote down. */
    val decline_reason: String? = null,
    val amount_cents: Int? = null,
    /** The dearest of several prices, when they picked none. */
    val highest_cents: Int? = null,
    val currency: String? = null,
)

@Serializable
data class PipelineReport(
    val quoted: Int = 0,
    val won: Int = 0,
    val lost: Int = 0,
    /** Quoted, and neither won nor lost yet. The money still outstanding. */
    val open: Int = 0,
    val median_days_to_win: Double? = null,
    val open_items: List<PipelineOpenItem> = emptyList(),
    val open_items_total: Int? = null,
    /** The ones [won] and [lost] count, newest first. */
    val decided: List<DecidedQuote> = emptyList(),
)

/** Which tag each stage currently IS, so a rename never breaks a link. */
@Serializable
data class PipelineStageTag(
    val stage: String = "",
    val tag_id: String = "",
    val name: String = "",
)

@Serializable
data class PipelineReportResponse(
    val days: Int = 30,
    val current: PipelineReport = PipelineReport(),
    val previous: PipelineReport = PipelineReport(),
    val win_rate: Int? = null,
    val previous_win_rate: Int? = null,
    /**
     * Null when there is not enough decided work to say anything honest.
     *
     * #228: ENGLISH, composed by the server, and still on the wire for builds
     * that predate [insight_key]. This client prefers the key.
     */
    val insight: String? = null,
    /**
     * The same insight as a catalogue key, so the reader's own language
     * answers.
     *
     * The server cannot resolve the language itself — `profiles.locale`'s null
     * means "ask the device", which only this side knows.
     */
    val insight_key: String? = null,
    /** What to substitute into it. Null exactly when [insight_key] is. */
    val insight_vars: Map<String, String>? = null,
    val stages: List<PipelineStageTag> = emptyList(),
)

// --- Referrals (#288/#399) ---

/**
 * #399 — this workspace's referral link, and what it has done.
 *
 * `link` is null when the server has no site origin configured; the code alone is
 * still usable, and a broken URL that looks authoritative is not.
 */
@Serializable
data class ReferralsView(
    val code: String = "",
    val link: String? = null,
    val referrals: List<ReferralRow> = emptyList(),
    val rewarded_this_year: Int = 0,
    val reward_cap_per_year: Int = 0,
)

@Serializable
data class ReferralRow(
    val id: String = "",
    val created_at: String = "",
    /** invited | signed_up | active | rewarded | voided, from the shared rule. */
    val stage: String = "invited",
)

/**
 * #288 — whether this crew has earned the ask.
 *
 * The DECISION is the server's, made once by `referralAskDecision` in
 * packages/shared, so the three clients cannot disagree about when an owner gets
 * asked for a favour. This carries the answer and the number the headline quotes.
 *
 * `ask` defaults to false, which is the safe direction for a payload this app
 * cannot parse: the cost of not asking is a month, and the cost of asking at the
 * wrong moment is the credibility #288 exists to protect.
 */
@Serializable
data class ReferralMoment(
    val ask: Boolean = false,
    /** Why not. For us, never shown to the owner. */
    val refusal: String? = null,
    val customers: Int = 0,
)
