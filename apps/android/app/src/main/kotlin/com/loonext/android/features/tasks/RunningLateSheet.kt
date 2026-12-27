package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException

private val DELAYS = listOf(30, 60, 120)

/**
 * Pushes what somebody still has today back, shows the new times first, and tells the customers (D309).
 *
 * Mirrors apps/web/src/components/tasks/running-late-dialog.tsx.
 */
@Composable
internal fun RunningLateSheet(
    /** Who is late. Of several, all have the same visits. */
    people: List<String>,
    meUserId: String,
    nameOf: (String) -> String?,
    busy: Boolean,
    load: suspend (person: String, minutes: Int) -> DayMove,
    onDismiss: () -> Unit,
    /** Also gets what to say once it is saved. */
    onMove: (BookingChange, String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val teammate = t("contactsTasks.teammate")
    var minutes by remember { mutableIntStateOf(DELAYS.first()) }
    var answer by remember { mutableStateOf<Pair<Int, DayMove>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var textCustomers by remember { mutableStateOf(true) }
    LaunchedEffect(minutes, attempt) {
        error = null
        try {
            answer = minutes to load(people.first(), minutes)
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            error = cause.userMessage(locale)
        }
    }

    val move = answer?.second
    val isReady = move != null && error == null && answer?.first == minutes && move.save.isNotEmpty()

    fun message(of: DayMove): String {
        fun counted(count: Int, one: String, many: String) =
            AppStrings.translate(locale, if (count == 1) one else many, mapOf("count" to "$count"))
        val texts = if (textCustomers) of.texts.size else 0
        return listOfNotNull(
            counted(of.visits.size, "contactsTasks.planLateSavedOne", "contactsTasks.planLateSavedMany"),
            if (texts > 0) counted(texts, "contactsTasks.planLateTextOne", "contactsTasks.planLateTextMany") else null,
        ).joinToString(" ")
    }

    PlannerSheet(
        t("contactsTasks.planLate"),
        onDismiss,
        subtitle = people.joinToString(", ") { (nameOf(it) ?: teammate).replace(' ', '\u00A0') }.takeIf { people != listOf(meUserId) },
        footer = {
            if (!move?.texts.isNullOrEmpty()) {
                SwitchRow(t("contactsTasks.planLateText"), textCustomers) { textCustomers = it }
            }
            Button(
                onClick = { move?.let { onMove(it.change(textCustomers).copy(late = true.takeIf { textCustomers }), message(it)) } },
                enabled = isReady && !busy,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) {
                Text(t("contactsTasks.planLateMove"))
            }
        },
    ) {
        SegmentedControl(
            DELAYS.map { delay ->
                Segment(
                    delay,
                    when (delay) {
                        30 -> t("contactsTasks.planLateMinutes", "count" to "$delay")
                        60 -> t("contactsTasks.planLateHour")
                        else -> t("contactsTasks.planLateHours", "count" to "${delay / 60}")
                    },
                )
            },
            selected = minutes,
            onSelect = { minutes = it },
            fill = true,
        )
        when {
            error != null -> LoadError(error, onRetry = { attempt++ }, variant = LoadErrorVariant.Inline)
            move == null -> SkeletonList(rows = 2)
            move.visits.isEmpty() -> Text(
                t("contactsTasks.planLateNone"),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            else -> Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (visit in move.visits) {
                    val others = visit.assignee_ids.takeUnless { people.containsAll(it) }.orEmpty()
                    MovedVisitCard(visit, others.map { nameOf(it) ?: teammate })
                }
                if (move.untold.isNotEmpty()) {
                    WarningLine(t("contactsTasks.planLateUntold", "names" to move.untold.joinToString(", ")))
                }
            }
        }
    }
}
