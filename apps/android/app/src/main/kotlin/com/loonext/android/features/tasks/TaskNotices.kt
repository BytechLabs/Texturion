package com.loonext.android.features.tasks

import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.showOpen
import com.loonext.android.ui.common.showUndo
import kotlinx.coroutines.Dispatchers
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
