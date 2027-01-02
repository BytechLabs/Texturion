package com.loonext.android.features.foryou

import com.loonext.android.core.dashboard.Need
import com.loonext.android.core.dashboard.NeedKind
import com.loonext.android.core.dashboard.NeedsYou
import com.loonext.android.core.model.ContactSummary
import com.loonext.android.core.model.ConversationSnippet
import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.ForYouDispute
import com.loonext.android.core.model.ForYouFollowUp
import com.loonext.android.core.model.ForYouMissedCall
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.ForYouTextAlert
import com.loonext.android.features.tasks.taskWhen
import java.time.ZonedDateTime

/** One row of the list at the top of For you. */
internal sealed interface NeedRow : Need {
    data class TextAlert(val item: ForYouTextAlert) : NeedRow {
        override val kind = NeedKind.TEXT_ALERT
        override val id get() = item.conversation_id
    }

    data class Dispute(val item: ForYouDispute) : NeedRow {
        override val kind = NeedKind.TEXT_ALERT
        override val id get() = item.conversation_id
    }

    data class Work(val item: ForYouTask, val isVisitToday: Boolean) : NeedRow {
        override val kind = if (isVisitToday) NeedKind.VISIT else NeedKind.TASK
        override val id get() = item.task_id
        override val at get() = item.scheduled_at
    }

    data class Reminder(val item: ForYouFollowUp) : NeedRow {
        override val kind = NeedKind.REMINDER
        override val id get() = item.conversation_id
    }

    /** A customer nobody has answered: this member's, or nobody's yet. */
    data class Waiting(
        override val id: String,
        override val at: String,
        val isNew: Boolean,
        val contact: ContactSummary?,
        val said: ConversationSnippet?,
        /** The call nobody took or returned, when that is why they wait. */
        val missed: ForYouMissedCall? = null,
        /** Nobody has this customer yet, and there is a crew to take them. */
        val isUntaken: Boolean = false,
        /** Whose customer this is, when that person is off today. Blank without a name. */
        val offToday: String? = null,
    ) : NeedRow {
        override val kind = if (isNew) NeedKind.LEAD else NeedKind.WAITING
    }
}

/** Late, today, or to sort out. A visit only a teammate is going to is theirs. */
internal fun ForYouTask.isForToday(now: ZonedDateTime): Boolean {
    if (calendar_hold) return true
    if (teammate_visit != null) return false
    val time = taskWhen(scheduled_at, due_on, due_at, now) ?: return false
    return time.day <= now.toLocalDate()
}

/** Booked for today, so somebody is expected. */
private fun ForYouTask.isVisitToday(now: ZonedDateTime): Boolean {
    if (calendar_hold || teammate_visit != null) return false
    val time = taskWhen(scheduled_at, due_on, due_at, now) ?: return false
    return time.booked && time.day == now.toLocalDate()
}

/** D262: everything that needs this member today, in the order to deal with it. */
internal fun ForYou.needsYou(now: ZonedDateTime): List<NeedRow> = NeedsYou.inOrder(
    buildList {
        // First, because it has a day after which the money is gone.
        disputes.mapTo(this) { NeedRow.Dispute(it) }
        text_alerts.mapTo(this) { NeedRow.TextAlert(it) }
        not_told.mapTo(this) {
            val contact = ContactSummary(id = "", name = it.recipient, phone_e164 = it.phone_e164.orEmpty())
            NeedRow.TextAlert(ForYouTextAlert(it.conversation_id, if (it.opted_out) "not_told_opted_out" else "not_told", contact))
        }
        my_tasks.filter { it.isForToday(now) }.mapTo(this) { NeedRow.Work(it, it.isVisitToday(now)) }
        follow_ups.mapTo(this) { NeedRow.Reminder(it) }
        waiting_on_you.mapTo(this) {
            val at = it.missed_call?.at ?: it.last_message_at
            NeedRow.Waiting(it.conversation_id, at, it.status == "new", it.contact, it.last_message, it.missed_call)
        }
        covering.mapTo(this) {
            val at = it.missed_call?.at ?: it.last_message_at
            NeedRow.Waiting(
                it.conversation_id, at, it.status == "new", it.contact, it.last_message, it.missed_call,
                offToday = it.assignee_name.orEmpty(),
            )
        }
        triage?.conversations.orEmpty().mapTo(this) {
            val at = it.missed_call?.at ?: it.last_message_at
            NeedRow.Waiting(it.conversation_id, at, it.status == "new", it.contact, it.last_message, it.missed_call, has_teammates)
        }
    },
)

/** Customers waiting that the server counted and did not send: it sends twenty of each (#306). */
internal val ForYou.waitingNotSent: Int
    get() {
        val counted = totals ?: return 0
        return (counted.waiting_on_you - waiting_on_you.size).coerceAtLeast(0) +
            (counted.covering - covering.size).coerceAtLeast(0) +
            (counted.triage_conversations - triage?.conversations.orEmpty().size).coerceAtLeast(0)
    }
