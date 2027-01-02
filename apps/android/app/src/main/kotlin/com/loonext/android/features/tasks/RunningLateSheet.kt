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
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.workspaceNow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException

private val DELAYS = listOf(30, 60, 120)

/** The same for somebody about themselves, from the page they are on: the visit's or the conversation's. */
@Composable
internal fun RunLateSheet(
    graph: AppGraph,
    companyId: String,
    meUserId: String,
    nameOf: (String) -> String?,
    onDismiss: () -> Unit,
    onChanged: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val monday = mondayOf(workspaceNow().toLocalDate())
    val planner = remember(companyId) { PlannerApi(graph.api, companyId) }
    RunningLateSheet(
        people = listOf(meUserId),
        meUserId = meUserId,
        nameOf = nameOf,
        busy = false,
        load = planner::late,
        onDismiss = onDismiss,
        onMove = { change, message ->
            onDismiss()
            graph.finish {
                try {
                    graph.saveVisits(planner, companyId, monday, change, message, locale, onChanged)
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (cause: Exception) {
                    graph.taskNotices.tryEmit(TaskNotice(cause.userMessage(locale)))
                }
            }
        },
    )
}

/**
 * Pushes what somebody still has today back, shows the new times first, and then offers to text the customers (D313).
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

    fun message(of: DayMove): String = AppStrings.translate(
        locale,
        if (of.visits.size == 1) "contactsTasks.planLateSavedOne" else "contactsTasks.planLateSavedMany",
        mapOf("count" to "${of.visits.size}"),
    )

    PlannerSheet(
        t("contactsTasks.planLate"),
        onDismiss,
        subtitle = people.joinToString(", ") { (nameOf(it) ?: teammate).replace(' ', '\u00A0') }.takeIf { people != listOf(meUserId) },
        footer = {
            Button(
                onClick = { move?.let { onMove(it.change().copy(late = true), message(it)) } },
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
            }
        }
    }
}
