package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.compose.OnMyWay
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ComingNow
import com.loonext.android.core.model.OnMyWayChoice
import com.loonext.android.core.model.TaskOnMyWay
import com.loonext.android.features.calls.missedInk
import com.loonext.android.features.thread.LeadTone
import com.loonext.android.features.thread.NextStep
import com.loonext.android.features.thread.NextStepButton
import com.loonext.android.features.thread.onTheWayTime
import com.loonext.android.features.thread.onTheWayWords
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LineAction
import java.time.Instant
import java.time.ZonedDateTime

/**
 * Tells the customer somebody is driving there, on the day of the visit (D296), or that it will be later (D313).
 * On the road only that is left to say, in the same place.
 */
@Composable
internal fun OnMyWayButton(offer: TaskOnMyWay, onLate: () -> Unit, onSay: (OnMyWayChoice) -> Unit) {
    val late = if (offer.late) LineAction(t("contactsTasks.planLate"), onSelect = onLate) else null
    val step = when {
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
    Row(Modifier.padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        if (isOutdated) {
            val line = with(LocalDensity.current) { MaterialTheme.typography.bodyMedium.lineHeight.toDp() }
            Box(Modifier.height(line), contentAlignment = Alignment.Center) {
                Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = warningInk(), modifier = Modifier.size(IconSize.Default))
            }
        }
        Text(
            words,
            style = MaterialTheme.typography.bodyMedium,
            color = when {
                coming != null -> MaterialTheme.colorScheme.onSurface
                isOutdated -> warningInk()
                else -> missedInk()
            },
            fontWeight = if (coming == null) FontWeight.Medium else null,
        )
    }
}

/** "Still expects Sam about 9:20 AM". */
@Composable
private fun stillExpects(thereAt: Instant, now: ZonedDateTime, name: String, isMe: Boolean): String {
    val time = "time" to onTheWayTime(thereAt, now)
    return if (isMe) t("contactsTasks.stillExpectsYou", time) else t("contactsTasks.stillExpects", "name" to name, time)
}
