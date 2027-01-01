package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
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
import com.loonext.android.features.thread.onTheWayWords
import com.loonext.android.ui.common.LineAction
import java.time.ZonedDateTime

/** Tells the customer somebody is driving there, on the day of the visit (D296), or that it will be later (D313). */
@Composable
internal fun OnMyWayButton(offer: TaskOnMyWay, onLate: () -> Unit, onSay: (OnMyWayChoice) -> Unit) = NextStepButton(
    NextStep(
        label = t(OnMyWay.Copy.ACTION),
        // It says that pressing one sends a text, so that is no surprise.
        heading = t(OnMyWay.Copy.PROMPT),
        actions = offer.choices.map { choice -> LineAction(OnMyWay.presetLabel(choice.minutes)) { onSay(choice) } },
        instead = if (offer.late) LineAction(t("contactsTasks.planLate"), onSelect = onLate) else null,
    ),
    LeadTone.PLAIN,
)

/** Whoever told the customer they are coming, while they are on the road. */
internal fun whoIsComing(said: TaskOnMyWay?, now: ZonedDateTime): ComingNow? = said?.coming?.takeIf { coming ->
    parseInstant(coming.there_at)?.let { OnMyWay.isDriving(it, now.toInstant()) } == true
}

/** What the customer was told about today, under their name. */
@Composable
internal fun OnMyWayLine(said: TaskOnMyWay, now: ZonedDateTime, choices: TaskChoices) {
    val coming = whoIsComing(said, now)
    val thereAt = parseInstant(coming?.there_at)
    val words = when {
        coming != null && thereAt != null -> onTheWayWords(
            thereAt, now,
            name = peopleNames(listOf(coming.by), choices, you = "", teammate = t("contactsTasks.teammate")).single(),
            isMe = coming.by == choices.meUserId,
        )
        said.failed -> t("inbox.forYouTextFailed")
        else -> return
    }
    Text(
        words,
        style = MaterialTheme.typography.bodyMedium,
        color = if (coming == null) missedInk() else MaterialTheme.colorScheme.onSurface,
        fontWeight = if (coming == null) FontWeight.Medium else null,
        modifier = Modifier.padding(start = TASK_ROW_START + TASK_TOUCH, end = TASK_SIDE, bottom = 8.dp),
    )
}
