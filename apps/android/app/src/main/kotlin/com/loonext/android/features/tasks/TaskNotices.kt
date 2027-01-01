package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import com.loonext.android.AppGraph
import com.loonext.android.core.data.RecordDeletionRepository
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.RestoredRecord
import com.loonext.android.core.model.TextOffer
import com.loonext.android.core.model.TrashKind
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.LocalNoticeFloor
import com.loonext.android.ui.common.NoticeFloor
import com.loonext.android.ui.common.showOpen
import com.loonext.android.ui.common.showUndo
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import java.time.LocalDate

/**
 * #724: what just happened to a task, said after the form or screen it happened on
 * has closed, so one host at the app's root shows it.
 */
data class TaskNotice(
    val text: String,
    /** Offers to open this task. */
    val openTaskId: String? = null,
    /** What was deleted can be found in the Trash too. */
    val inTrash: Boolean = false,
    /** Offers to take it back. */
    val undo: (suspend () -> Unit)? = null,
)

/** Sends a change that goes through even when the screen it was pressed on closes right away. */
internal fun AppGraph.finish(change: suspend () -> Unit) {
    appScope.launch(Dispatchers.Main.immediate) { change() }
}

private const val RESTORES_AT_ONCE = 5

/**
 * Says that tasks went to the Trash. Undo brings back everything that was on them. [offers]
 * are the texts telling customers that their visit is off.
 */
internal fun AppGraph.sayDeleted(
    companyId: String,
    taskIds: List<String>,
    offers: List<TextOffer>,
    message: String,
    locale: String,
    onRestored: () -> Unit = {},
) {
    val deletion = RecordDeletionRepository(api)
    fun say(text: String) = taskNotices.tryEmit(TaskNotice(text))
    askToText(
        companyId, locale, taskIds, offers,
        TaskNotice(message, inTrash = true) {
            try {
                val restored = taskIds.chunked(RESTORES_AT_ONCE).flatMap { ids ->
                    coroutineScope { ids.map { async { deletion.restore(companyId, TrashKind.TASK, it) } }.awaitAll() }
                }
                askToText(companyId, locale, taskIds, restored.flatMap { it.offers })
                say(RestoredRecord(scheduled_missed = restored.sumOf { it.scheduled_missed }).notice(locale, "trash.restored"))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                say(cause.userMessage(locale))
            }
            onRestored()
        },
    )
}

/** Saves visits from a task's page, offers to text whoever is concerned, and says so with Undo. */
internal suspend fun AppGraph.saveVisits(
    planner: PlannerApi,
    companyId: String,
    monday: LocalDate,
    change: BookingChange,
    message: String,
    locale: String,
    onChanged: () -> Unit,
) {
    val saved = planner.save(monday, change)
    val tasks = saved.tasksOf(change)
    onChanged()
    askToText(companyId, locale, tasks, saved.offers, TaskNotice(saved.news(message, locale)) {
        try {
            askToText(companyId, locale, tasks, planner.save(monday, saved.undo).offers)
            onChanged()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (cause: Exception) {
            taskNotices.tryEmit(TaskNotice(cause.userMessage(locale)))
        }
    })
}

/** The notices, and under them the question about texting customers when there is one. */
@Composable
fun TaskNoticeHost(
    graph: AppGraph,
    companyId: String,
    onOpenTask: (taskId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val snackbar = remember { SnackbarHostState() }
    val openLabel = t("common.open")
    val undoLabel = t("thread.undo")
    val trashLabel = t("trash.viewTrash")
    LaunchedEffect(graph) {
        graph.taskNotices.collect { notice ->
            val taskId = notice.openTaskId
            when {
                notice.undo != null -> snackbar.showUndo(notice.text, undoLabel, trashLabel.takeIf { notice.inTrash }, notice.undo)
                taskId != null -> snackbar.showOpen(notice.text, openLabel) { onOpenTask(taskId) }
                else -> snackbar.showSnackbar(notice.text)
            }
        }
    }
    // Notices of the screen underneath, and the call chip, move above whatever is said here.
    val floor = LocalNoticeFloor.current
    DisposableEffect(floor) { onDispose { floor.top = null } }
    CompositionLocalProvider(LocalNoticeFloor provides remember { NoticeFloor() }) {
        Column(
            modifier.onGloballyPositioned { floor.top = if (it.size.height == 0) null else it.positionInRoot().y },
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            AppSnackbarHost(snackbar)
            TextQuestionCard(graph, companyId, Modifier.weight(1f, fill = false))
        }
    }
}
