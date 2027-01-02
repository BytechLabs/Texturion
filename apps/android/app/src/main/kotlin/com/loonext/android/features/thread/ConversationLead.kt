package com.loonext.android.features.thread

import com.loonext.android.core.time.parseServerTime
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.time.Duration

/*
 * What the line under a customer's name says (D245): the one thing in this
 * conversation that needs somebody now or, when nothing does, what comes next.
 *
 * Ported from packages/shared/src/conversation-lead.ts. ConversationLeadTest runs
 * the same cases as the website and the iPhone.
 */

/** How long after today's work was to start the question turns from "on my way" to "is it done". */
private val WORK_UNDER_WAY: Duration = Duration.ofMinutes(30)

/** About how many lines of a conversation a phone shows. */
internal const val LINES_IN_SIGHT = 26

/** About how many lines a text or note takes up on a phone, with its photo and the space around it. */
internal fun linesOf(body: String, hasMedia: Boolean): Int = 2 + (body.length + 31) / 32 + if (hasMedia) 8 else 0

/** Most pressing first. [quiet] ones can wait: said with no colour and no button. */
@Serializable
internal enum class LeadKind(val quiet: Boolean = false) {
    @SerialName("disputed") DISPUTED,
    @SerialName("today") TODAY,
    @SerialName("undelivered") UNDELIVERED,
    @SerialName("picked") PICKED,
    @SerialName("to_book") TO_BOOK,
    @SerialName("to_bill") TO_BILL,
    @SerialName("owed") OWED,
    @SerialName("overdue") OVERDUE,
    @SerialName("note") NOTE,
    @SerialName("paid") PAID,
    @SerialName("draft") DRAFT,
    @SerialName("unanswered") UNANSWERED,
    @SerialName("offered") OFFERED(quiet = true),
    @SerialName("next") NEXT(quiet = true),
    @SerialName("asked") ASKED(quiet = true),
    @SerialName("sent") SENT(quiet = true),
}

@Serializable
internal data class Lead(
    val kind: LeadKind,
    /** The payment, quote, task or note it is about. */
    val id: String,
    /** Only for today's work: whether it should have begun by now. */
    @SerialName("under_way") val underWay: Boolean? = null,
)

@Serializable
internal data class LeadFacts(
    val now: String,
    /** The last time this person had the conversation open before now. Null when they never did. */
    @SerialName("seen_until") val seenUntil: String?,
    val payments: List<LeadPayment>,
    val quotes: List<LeadQuote>,
    /** The open ones, soonest first. */
    val tasks: List<LeadTask>,
    /** Times they were texted for a visit (D277), while the task still waits for one. */
    val offers: List<LeadOffer> = emptyList(),
    /** The newest note somebody else wrote. */
    val note: LeadNote?,
)

@Serializable
internal data class LeadPayment(
    val id: String,
    val state: String,
    @SerialName("paid_at") val paidAt: String?,
    /** Still owed, and long enough that a reminder is allowed or was sent. */
    val late: Boolean,
    /** The text that asked for it never arrived. */
    val undelivered: Boolean,
)

@Serializable
internal data class LeadQuote(
    val id: String,
    val status: String,
    /** They said yes, and the work has no day and no times offered for it. */
    @SerialName("to_book") val toBook: Boolean,
    /** The work is done, and nobody has asked for all of its money. */
    @SerialName("to_bill") val toBill: Boolean,
    @SerialName("can_send") val canSend: Boolean,
    @SerialName("can_remind") val canRemind: Boolean,
    /** The text with it never arrived. */
    val undelivered: Boolean,
)

@Serializable
internal data class LeadTask(
    val id: String,
    /** Booked or due today, and the time when it has one. */
    val today: Boolean,
    @SerialName("today_at") val todayAt: String?,
    val overdue: Boolean,
)

@Serializable
internal data class LeadOffer(
    @SerialName("task_id") val taskId: String,
    /** They answered with one that couldn't be booked by itself. */
    val picked: Boolean,
)

@Serializable
internal data class LeadNote(
    val id: String,
    @SerialName("created_at") val createdAt: String,
    /** About how many lines of a phone's screen came after it. */
    @SerialName("lines_since") val linesSince: Int,
)

private fun isAfter(at: String?, than: String?): Boolean {
    val moment = parseServerTime(at) ?: return false
    val before = parseServerTime(than) ?: return true
    return moment > before
}

/** The most pressing thing, then what comes next. Null when no money and no task is open. */
internal fun conversationLead(facts: LeadFacts): Lead? {
    val news = facts.note?.takeIf { it.linesSince >= LINES_IN_SIGHT && isAfter(it.createdAt, facts.seenUntil) }
    val today = facts.tasks.firstOrNull { it.today }
    val about = mapOf(
        LeadKind.DISPUTED to facts.payments.firstOrNull { it.state == "disputed" }?.id,
        LeadKind.TODAY to today?.id,
        // They were never asked, whatever else the quote or the payment says.
        LeadKind.UNDELIVERED to (facts.payments.firstOrNull { it.undelivered }?.id ?: facts.quotes.firstOrNull { it.undelivered }?.id),
        LeadKind.PICKED to facts.offers.firstOrNull { it.picked }?.taskId,
        LeadKind.TO_BOOK to facts.quotes.firstOrNull { it.toBook }?.id,
        LeadKind.TO_BILL to facts.quotes.firstOrNull { it.toBill }?.id,
        LeadKind.OWED to facts.payments.firstOrNull { it.late }?.id,
        LeadKind.OVERDUE to facts.tasks.firstOrNull { it.overdue }?.id,
        LeadKind.NOTE to news?.id,
        LeadKind.PAID to facts.payments.firstOrNull { it.state == "paid" && isAfter(it.paidAt, facts.seenUntil) }?.id,
        LeadKind.DRAFT to facts.quotes.firstOrNull { it.status == "draft" && it.canSend }?.id,
        LeadKind.UNANSWERED to facts.quotes.firstOrNull { it.canRemind }?.id,
        LeadKind.OFFERED to facts.offers.firstOrNull { !it.picked }?.taskId,
        LeadKind.NEXT to facts.tasks.firstOrNull()?.id,
        LeadKind.ASKED to facts.payments.firstOrNull { it.state == "requested" }?.id,
        LeadKind.SENT to facts.quotes.firstOrNull { it.status == "sent" || it.status == "viewed" }?.id,
    )
    val kind = LeadKind.entries.firstOrNull { about[it] != null } ?: return null
    return Lead(
        kind = kind,
        id = about.getValue(kind)!!,
        underWay = if (kind == LeadKind.TODAY) isUnderWay(today?.todayAt, facts.now) else null,
    )
}

private fun isUnderWay(startsAt: String?, now: String): Boolean {
    val start = parseServerTime(startsAt) ?: return false
    return Duration.between(start, parseServerTime(now) ?: return false) >= WORK_UNDER_WAY
}
