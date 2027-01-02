package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.SmsFailed
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.compose.OnMyWay
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ComingNow
import com.loonext.android.core.model.OnMyWayChoice
import com.loonext.android.core.model.TaskOnMyWay
import com.loonext.android.features.calls.missedInk
import com.loonext.android.features.thread.LeadTone
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.features.thread.NextStep
import com.loonext.android.features.thread.NextStepButton
import com.loonext.android.features.thread.onTheWayWords
import com.loonext.android.features.thread.stillExpects
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.userMessage
import java.time.ZonedDateTime
import kotlinx.coroutines.CancellationException

/**
 * While somebody is being asked about the text with the new time, this says no less but asks nothing:
 * the question is the one place that does. Once they press Send, the old time is forgotten.
 */
internal fun TaskOnMyWay.whileAsking(isAsked: Boolean): TaskOnMyWay = when {
    isAsked -> copy(tell = false, late = false, choices = emptyList())
    sending -> copy(expected = null)
    else -> this
}

/** Brings back the text with the time a visit has now, for a customer who still expects the old one (D313). */
@Composable
internal fun tellThemStep(graph: AppGraph, companyId: String, taskId: String?): NextStep {
    val locale = LocalAppLocale.current
    var busy by remember(taskId) { mutableStateOf(false) }
    val label = t("contactsTasks.tellThem")
    return NextStep(label, busy = busy, actions = listOf(LineAction(label) {
        if (taskId == null) return@LineAction
        busy = true
        graph.finish {
            try {
                // With nothing to ask about, somebody told them in the meantime, and the line is read again.
                graph.askToText(companyId, locale, listOf(taskId), MessagingRepository(graph.api).offerLateText(companyId, taskId))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                graph.taskNotices.tryEmit(TaskNotice(cause.userMessage(locale)))
            } finally {
                busy = false
            }
        }
    }))
}

/**
 * Tells the customer somebody is driving there, on the day of the visit (D296), or that it will be later (D313).
 * On the road only that is left to say, in the same place. Somebody who still expects an earlier time hears that first.
 */
@Composable
internal fun OnMyWayButton(offer: TaskOnMyWay, tellThem: NextStep, onLate: () -> Unit, onSay: (OnMyWayChoice) -> Unit) {
    val late = if (offer.late) LineAction(t("contactsTasks.planLate"), onSelect = onLate) else null
    val step = when {
        offer.tell -> tellThem
        offer.choices.isNotEmpty() -> NextStep(
            label = t(OnMyWay.Copy.ACTION),
            // It says that pressing one sends a text, so that is no surprise.
            heading = t(OnMyWay.Copy.PROMPT),
            actions = offer.choices.map { choice -> LineAction(OnMyWay.presetLabel(choice.minutes)) { onSay(choice) } },
            instead = late,
        )
        late != null -> NextStep(late.label, listOf(late))
        else -> return
    }
    NextStepButton(step, LeadTone.PLAIN)
}

/** Whoever told the customer they are coming, while they are on the road. */
internal fun whoIsComing(said: TaskOnMyWay?, now: ZonedDateTime): ComingNow? = said?.coming?.takeIf { coming ->
    parseInstant(coming.there_at)?.let { OnMyWay.isDriving(it, now.toInstant()) } == true
}

/** What the customer was told about today, under their name. Amber once that no longer holds and they don't know. */
@Composable
internal fun OnMyWayLine(said: TaskOnMyWay, now: ZonedDateTime, choices: TaskChoices) {
    val coming = whoIsComing(said, now)
    val told = coming ?: said.expected
    val thereAt = parseInstant(told?.there_at)
    val isKnown = told != null && thereAt != null
    val isOutdated = isKnown && coming == null
    if (!isKnown && !said.failed) return
    val words = if (told != null && thereAt != null) {
        val isMe = told.by == choices.meUserId
        val somebody = t(if (coming != null) "contactsTasks.teammate" else "thread.sysATeammate")
        val name = peopleNames(listOf(told.by), choices, you = "", teammate = somebody).single()
        if (coming != null) onTheWayWords(thereAt, now, name, isMe) else stillExpects(thereAt, now, name, isMe)
    } else {
        t("inbox.forYouTextFailed")
    }
    val ink = when {
        coming != null -> MaterialTheme.colorScheme.onSurface
        isOutdated -> warningInk()
        else -> missedInk()
    }
    Row(Modifier.padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        if (coming == null) {
            val line = with(LocalDensity.current) { MaterialTheme.typography.bodyMedium.lineHeight.toDp() }
            val sign = if (isOutdated) Icons.Outlined.WarningAmber else Icons.Outlined.SmsFailed
            Box(Modifier.height(line), contentAlignment = Alignment.Center) {
                Icon(sign, contentDescription = null, tint = ink, modifier = Modifier.size(IconSize.Default))
            }
        }
        Text(
            words,
            style = MaterialTheme.typography.bodyMedium,
            color = ink,
            fontWeight = if (coming == null) FontWeight.Medium else null,
        )
    }
}
