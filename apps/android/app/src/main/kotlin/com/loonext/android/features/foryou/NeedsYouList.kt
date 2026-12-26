package com.loonext.android.features.foryou

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.PhoneMissed
import androidx.compose.material.icons.outlined.SpeakerNotesOff
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material.icons.outlined.Voicemail
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.loonext.android.core.dashboard.NeedsYou
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.ForYouTextAlert
import com.loonext.android.features.calls.missedInk
import com.loonext.android.features.inbox.messagePreview
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.EmptyStateSize
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.plainText
import com.loonext.android.ui.common.timedText

/**
 * D247: what needs this member today, as one list. A few show, so what the rest
 * of the page says is in view without scrolling.
 */
@Composable
internal fun NeedsYouList(
    needs: List<NeedRow>,
    /** Customers waiting beyond the ones the server sent. */
    notSent: Int,
    emptyTitle: String,
    onOpenConversation: (String) -> Unit,
    onOpenTask: (String) -> Unit,
    onTaskDone: (ForYouTask) -> Unit,
    onOpenInbox: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var showsAll by rememberSaveable { mutableStateOf(false) }
    PaperCard(modifier.fillMaxWidth()) {
        if (needs.isEmpty()) {
            EmptyState(
                title = emptyTitle,
                description = t("inbox.forYouNewLeadsHere"),
                icon = Icons.Outlined.TaskAlt,
                size = EmptyStateSize.Panel,
            )
            return@PaperCard
        }
        val shown = if (showsAll) needs else NeedsYou.first(needs)
        shown.forEachIndexed { index, need ->
            key(need.kind, need.id) {
                if (index > 0) RowDivider()
                when (need) {
                    is NeedRow.TextAlert -> TextAlertRow(need.item) { onOpenConversation(need.id) }

                    is NeedRow.Work -> TaskQueueRow(need.item, onClick = { onOpenTask(need.id) }, onDone = { onTaskDone(need.item) })

                    is NeedRow.Reminder -> PersonRow(
                        name = need.item.contact?.name,
                        phone = need.item.contact?.phone_e164,
                        // What they wrote down, which three days later is the only thing that says what to do.
                        detail = need.item.note?.takeIf { it.isNotBlank() }?.let(::plain)
                            ?: timedText { time -> t("inbox.forYouWhyNoReply", "when" to time(need.item.last_message_at)) },
                        sign = { RowSign(Icons.Outlined.NotificationsActive) },
                        onOpen = { onOpenConversation(need.id) },
                    )

                    is NeedRow.Waiting -> WaitingRow(need) { onOpenConversation(need.id) }
                }
            }
        }
        if (shown.size < needs.size) {
            ShowAllRow(needs.size + notSent) { showsAll = true }
        } else if (notSent > 0) {
            SeeAllRow(t("inbox.forYouMoreInInbox", "count" to notSent.toString()), onOpenInbox)
        }
    }
}

@Composable
private fun WaitingRow(need: NeedRow.Waiting, onOpen: () -> Unit) {
    val missed = need.missed
    PersonRow(
        name = need.contact?.name,
        phone = need.contact?.phone_e164,
        detail = when {
            missed == null -> plain(messagePreview(need.said))
            missed.voicemail -> plain(t("thread.sysLeftVoicemail"))
            else -> plain(t("thread.sysMissedCall"))
        },
        detailColor = if (missed == null) MaterialTheme.colorScheme.onSurfaceVariant else missedInk(),
        at = need.at,
        chip = if (need.isNew) t("inbox.forYouNewLead") else null,
        sign = missed?.let {
            { RowSign(if (it.voicemail) Icons.Outlined.Voicemail else Icons.Outlined.PhoneMissed, missedInk()) }
        },
        onOpen = onOpen,
    )
}

@Composable
private fun TextAlertRow(alert: ForYouTextAlert, onOpen: () -> Unit) {
    val failed = alert.kind == "text_failed"
    val ink = if (failed) MaterialTheme.colorScheme.error else warningInk()
    PersonRow(
        name = alert.contact.name,
        phone = alert.contact.phone_e164,
        detail = plain(t(if (failed) "inbox.rowNotDelivered" else "inbox.forYouOptOutHint")),
        detailColor = ink,
        sign = { RowSign(if (failed) Icons.Outlined.WarningAmber else Icons.Outlined.SpeakerNotesOff, ink) },
        onOpen = onOpen,
    )
}

/** A line with no time in it reads the way it looks. */
private fun plain(text: String): TimedText? = text.takeIf { it.isNotEmpty() }?.let(::plainText)
