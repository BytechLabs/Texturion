package com.loonext.android.features.foryou

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.PhoneForwarded
import androidx.compose.material.icons.outlined.PhoneMissed
import androidx.compose.material.icons.outlined.Voicemail
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Call
import com.loonext.android.core.model.CallOutcome
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.ForYouTriageTask
import com.loonext.android.core.model.SpamReviewItem
import com.loonext.android.core.model.spamReviewReason
import com.loonext.android.features.calls.callOutcomeLabel
import com.loonext.android.features.calls.FoldedCall
import com.loonext.android.features.calls.callsToReturn
import com.loonext.android.features.calls.foldCalls
import com.loonext.android.features.calls.isActionableMiss
import com.loonext.android.features.calls.isNewVoicemail
import com.loonext.android.features.calls.missedInk
import com.loonext.android.ui.common.BlockedBadge
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.OptedOutBadge
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.plainText

/** Tasks nobody has yet. There is no tick: the thing to do with one is give it to somebody. */
@Composable
internal fun UnassignedTasksPanel(
    tasks: List<ForYouTriageTask>,
    total: Int,
    onOpenTask: (String) -> Unit,
    onSeeAll: () -> Unit,
) {
    val late = tasks.count { it.overdue }
    PanelSection(
        t("inbox.forYouSectionUnassigned"),
        figure = total.toString(),
        alert = if (late > 0) t("inbox.forYouLate", "count" to late.toString()) else null,
    ) {
        tasks.forEachIndexed { index, task ->
            if (index > 0) RowDivider()
            TaskQueueRow(task, onClick = { onOpenTask(task.task_id) })
        }
        if (total > tasks.size) SeeAllRow(t("quotes.showAll", "count" to total.toString()), onSeeAll)
    }
}

/** The member's own tasks that can wait: another day, or no day yet. */
@Composable
internal fun OtherTasksPanel(
    tasks: List<ForYouTask>,
    total: Int,
    onOpenTask: (String) -> Unit,
    onDone: ((ForYouTask) -> Unit)?,
    onSeeAll: () -> Unit,
) {
    PanelSection(t("inbox.forYouSectionTasks"), figure = total.toString()) {
        tasks.forEachIndexed { index, task ->
            if (index > 0) RowDivider()
            TaskQueueRow(task, onClick = { onOpenTask(task.task_id) }, onDone = onDone?.let { { it(task) } })
        }
        if (total > tasks.size) SeeAllRow(t("quotes.showAll", "count" to total.toString()), onSeeAll)
    }
}

private const val RECENT_CALLS_SHOWN = 5

/** More than show, for the ones [callsToShow] leaves out. */
internal const val RECENT_CALLS_LOADED = 15

/** What the calls panel shows: a call the list of needs already names isn't said again here. */
internal fun ForYouContent.callsToShow(): List<FoldedCall> {
    val named = (
        forYou.waiting_on_you.map { it.conversation_id to it.missed_call } +
            forYou.covering.map { it.conversation_id to it.missed_call } +
            forYou.triage?.conversations.orEmpty().map { it.conversation_id to it.missed_call }
        ).toMap()
    val rest = recentCalls
        .filterNot { call -> named[call.conversation_id]?.let { isActionableMiss(call) || it.at == call.started_at } == true }
    return foldCalls(rest).take(RECENT_CALLS_SHOWN)
}

/** The last few calls, and the way in to the rest. */
@Composable
internal fun RecentCallsPanel(calls: List<FoldedCall>, blockedPhones: Set<String>, onOpenConversation: (String) -> Unit, onOpenCalls: (() -> Unit)?) {
    val locale = LocalAppLocale.current
    val toReturn = callsToReturn(calls.map { it.call })
    PanelSection(t("inbox.forYouRecentCalls")) {
        calls.forEachIndexed { index, (call, times) ->
            if (index > 0) RowDivider()
            val blocked = call.caller_e164 in blockedPhones
            val waits = isActionableMiss(call) && call.id in toReturn && !blocked
            val fresh = isNewVoicemail(call) && !blocked
            val outcome = if (fresh) t("shell.callHistoryNewVoicemail") else callOutcomeLabel(call, locale, withReason = !blocked, times = times)
            PersonRow(
                name = call.contact_name?.ifBlank { null } ?: call.caller_name?.ifBlank { null },
                phone = call.caller_e164,
                detail = plainText(outcome),
                detailColor = when {
                    waits -> missedInk()
                    fresh -> MaterialTheme.colorScheme.onSurface
                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                },
                at = call.started_at,
                isNew = fresh,
                chip = when {
                    blocked -> ({ BlockedBadge() })
                    call.opted_out -> ({ OptedOutBadge() })
                    else -> null
                },
                // The face, unless nobody got to talk: then it has to show at a glance.
                sign = when {
                    waits -> ({ RowSign(Icons.Outlined.PhoneMissed, missedInk()) })
                    call.outcome == CallOutcome.VOICEMAIL -> ({ RowSign(Icons.Outlined.Voicemail) })
                    call.outcome == CallOutcome.MISSED && call.direction == "outbound" -> ({ RowSign(Icons.Outlined.PhoneForwarded) })
                    else -> null
                },
                onOpen = { call.conversation_id?.let(onOpenConversation) ?: onOpenCalls?.invoke() },
            )
        }
        if (onOpenCalls != null) SeeAllRow(t("inbox.forYouViewAllCalls"), onOpenCalls)
    }
}

/**
 * #342: spam marks that do not look like spam. A marked conversation is silent
 * everywhere else, so after a slip a customer keeps texting nobody.
 */
@Composable
internal fun SpamReviewPanel(
    items: List<SpamReviewItem>,
    onOpenConversation: (String) -> Unit,
    onAnswer: (conversationId: String, notSpam: Boolean) -> Unit,
) {
    val locale = LocalAppLocale.current
    PanelSection(t("inbox.forYouSectionSpamReview"), figure = items.size.toString()) {
        items.forEachIndexed { index, item ->
            if (index > 0) RowDivider()
            MenuRow(
                title = item.contact?.name?.ifBlank { null } ?: formatPhone(item.contact?.phone_e164),
                detail = spamReviewReason(item, locale),
                onOpen = { onOpenConversation(item.conversation_id) },
                actions = listOf(
                    LineAction(t("inbox.forYouNotSpam")) { onAnswer(item.conversation_id, true) },
                    LineAction(t("inbox.forYouStillSpam")) { onAnswer(item.conversation_id, false) },
                ),
            )
        }
    }
}
