package com.loonext.android.features.foryou

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.PhoneMissed
import androidx.compose.material.icons.outlined.SmsFailed
import androidx.compose.material.icons.outlined.SpeakerNotesOff
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material.icons.outlined.Voicemail
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.loonext.android.core.dashboard.NeedsYou
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ForYouDispute
import com.loonext.android.core.model.ForYouFollowUp
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.ForYouTextAlert
import com.loonext.android.core.time.workspaceNow
import com.loonext.android.features.calls.missedInk
import com.loonext.android.features.inbox.messagePreview
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.billingCurrencyOrNull
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.features.tasks.VisitOffer
import com.loonext.android.features.tasks.offerLine
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.features.thread.answerDay
import com.loonext.android.ui.common.DsChip
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.EmptyStateSize
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.UnsentTextIcon
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.plainText
import com.loonext.android.ui.common.timedText

/**
 * D262: what needs this member today, as one list. A few show, so what the rest
 * of the page says is in view without scrolling.
 */
@Composable
internal fun NeedsYouList(
    needs: List<NeedRow>,
    offers: List<VisitOffer>,
    /** Customers waiting beyond the ones the server sent. */
    notSent: Int,
    emptyTitle: String,
    onOpenConversation: (String) -> Unit,
    onOpenTask: (String) -> Unit,
    onTaskDone: ((ForYouTask) -> Unit)?,
    onReminderDone: (ForYouFollowUp) -> Unit,
    onOpenInbox: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val picked = remember(offers) { offers.filter { it.pickedTime != null }.associateBy { it.conversation_id } }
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

                    is NeedRow.Dispute -> DisputeRow(need.item) { onOpenConversation(need.id) }

                    is NeedRow.Work -> TaskQueueRow(need.item, onClick = { onOpenTask(need.id) }, onDone = onTaskDone?.let { { it(need.item) } })

                    is NeedRow.Reminder -> ReminderRow(need.item, { onOpenConversation(need.id) }) { onReminderDone(need.item) }

                    is NeedRow.Waiting -> WaitingRow(need, picked[need.id]) { onOpenConversation(need.id) }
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

/** Somebody they asked to be reminded about. The tick is for when it is dealt with some other way. */
@Composable
private fun ReminderRow(reminder: ForYouFollowUp, onOpen: () -> Unit, onDone: () -> Unit) {
    val name = reminder.contact?.name?.ifBlank { null }
        ?: reminder.contact?.phone_e164?.let(::formatPhone)
        ?: t("inbox.forYouUnknownCaller")
    TickRow(name, onOpen, onDone, doneLabel = t("inbox.forYouFinishReminder", "name" to name)) {
        // What they wrote down, which three days later is the only thing that says what to do.
        val why = reminder.note?.ifBlank { null }?.let(::plainText)
            ?: timedText { time -> t("inbox.forYouWhyNoReply", "when" to time(reminder.last_message_at)) }
        RowDetail(why, sign = Icons.Outlined.NotificationsActive)
    }
}

/** Quiet, because it is a fact and not a new customer. */
@Composable
private fun QuietChip(says: String) = DsChip(
    says,
    container = MaterialTheme.colorScheme.surfaceContainerHigh,
    content = MaterialTheme.colorScheme.onSurfaceVariant,
)

@Composable
private fun WaitingRow(
    need: NeedRow.Waiting,
    /** They answered with a time, and nobody has booked it. */
    offer: VisitOffer?,
    onOpen: () -> Unit,
) {
    val missed = need.missed
    // They heard nothing, so it isn't their turn.
    val failed = missed == null && need.said?.failed == true
    val picked = offer.takeIf { missed == null && !failed }
    PersonRow(
        name = need.contact?.name,
        phone = need.contact?.phone_e164,
        detail = when {
            failed -> plain(t("inbox.forYouTextFailed"))
            missed == null -> plain(
                picked?.let { t("inbox.forYouNotBooked", "picked" to offerLine(it, workspaceNow(), LocalAppLocale.current)) }
                    ?: messagePreview(need.said),
            )
            missed.voicemail -> plain(t("thread.sysLeftVoicemail"))
            else -> plain(t("thread.sysMissedCall"))
        },
        detailColor = if (missed == null && !failed) MaterialTheme.colorScheme.onSurfaceVariant else missedInk(),
        at = need.at,
        chip = when {
            need.offToday != null -> ({
                // The first name alone, so the customer's own name keeps its room.
                val first = need.offToday.trim().substringBefore(' ').ifEmpty { t("settingsMore.aTeammateCapital") }
                QuietChip(t("inbox.forYouOff", "name" to first))
            })
            need.isNew -> ({ DsChip(t("inbox.forYouNewLead")) })
            // Beside a visit it would read as if nobody had the visit.
            need.isUntaken && picked == null -> ({ QuietChip(t("thread.unassigned")) })
            else -> null
        },
        sign = when {
            failed -> ({ RowSign(Icons.Outlined.SmsFailed, missedInk()) })
            missed != null -> ({ RowSign(if (missed.voicemail) Icons.Outlined.Voicemail else Icons.Outlined.PhoneMissed, missedInk()) })
            picked != null -> ({ RowSign(Icons.Outlined.EditCalendar) })
            else -> null
        },
        onOpen = onOpen,
    )
}

@Composable
private fun DisputeRow(dispute: ForYouDispute, onOpen: () -> Unit) {
    val amount = formatMoney(dispute.amount_cents, billingCurrencyOrNull(dispute.currency) ?: BillingCurrency.USD, locale = LocalAppLocale.current)
    PersonRow(
        name = dispute.contact.name,
        phone = dispute.contact.phone_e164,
        detail = plain(t("inbox.forYouDispute", "amount" to amount, "date" to answerDay(dispute.answer_by).orEmpty())),
        detailColor = warningInk(),
        sign = { RowSign(Icons.Outlined.WarningAmber, warningInk()) },
        onOpen = onOpen,
    )
}

@Composable
private fun TextAlertRow(alert: ForYouTextAlert, onOpen: () -> Unit) {
    val (words, sign) = when (alert.kind) {
        "text_failed" -> "inbox.forYouTextFailed" to Icons.Outlined.SmsFailed
        "not_told" -> "inbox.forYouNotTold" to UnsentTextIcon
        "not_told_opted_out" -> "inbox.forYouNotToldOptedOut" to Icons.Outlined.SpeakerNotesOff
        else -> "inbox.forYouOptOutHint" to Icons.Outlined.SpeakerNotesOff
    }
    val ink = if (alert.kind == "text_failed") MaterialTheme.colorScheme.error else warningInk()
    PersonRow(
        name = alert.contact.name,
        phone = alert.contact.phone_e164,
        detail = plain(t(words)),
        detailColor = ink,
        sign = { RowSign(sign, ink) },
        onOpen = onOpen,
    )
}

/** A line with no time in it reads the way it looks. */
private fun plain(text: String): TimedText? = text.takeIf { it.isNotEmpty() }?.let(::plainText)
