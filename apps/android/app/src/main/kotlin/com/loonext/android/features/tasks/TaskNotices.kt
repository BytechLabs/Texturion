package com.loonext.android.features.tasks

import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import com.loonext.android.AppGraph
import com.loonext.android.core.data.RecordDeletionRepository
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.BookingCorrection
import com.loonext.android.core.model.RestoredRecord
import com.loonext.android.core.model.TrashKind
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.showOpen
import com.loonext.android.ui.common.showUndo
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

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

/** Says that tasks went to the Trash. Undo brings back everything that was on them. */
internal fun AppGraph.sayDeleted(
    companyId: String,
    taskIds: List<String>,
    message: String,
    locale: String,
    onRestored: () -> Unit = {},
) {
    val deletion = RecordDeletionRepository(api)
    fun say(text: String) = taskNotices.tryEmit(TaskNotice(text))
    taskNotices.tryEmit(
        TaskNotice(message, inTrash = true) {
            try {
                val restored = taskIds.chunked(RESTORES_AT_ONCE).flatMap { ids ->
                    coroutineScope { ids.map { async { deletion.restore(companyId, TrashKind.TASK, it) } }.awaitAll() }
                }
                say(restoredLine(restored.firstOrNull { it.correction != null } ?: restored.first(), locale))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                say(cause.userMessage(locale))
            }
            onRestored()
        },
    )
}

/** "Restored", and what a customer is told about their visit. */
internal fun restoredLine(restored: RestoredRecord, locale: String): String =
    withCorrection(restored.notice(locale, "trash.restored"), restored.correction, locale)

internal fun withCorrection(said: String, correction: BookingCorrection?, locale: String): String =
    if (correction == null) said else "$said. ${correctionLine(correction, locale)}"

@Composable
fun TaskNoticeHost(
    graph: AppGraph,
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
    AppSnackbarHost(snackbar, modifier = modifier)
}
