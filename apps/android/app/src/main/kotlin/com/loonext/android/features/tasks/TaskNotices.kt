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

/**
 * #724: what just happened to a task, said after the form or screen it happened on
 * has closed, so one host at the app's root shows it.
 */
data class TaskNotice(
    val text: String,
    /** Offers to open this task. */
    val openTaskId: String? = null,
)

@Composable
fun TaskNoticeHost(
    graph: AppGraph,
    onOpenTask: (taskId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val snackbar = remember { SnackbarHostState() }
    val openLabel = t("common.open")
    LaunchedEffect(graph) {
        graph.taskNotices.collect { notice ->
            val taskId = notice.openTaskId
            if (taskId == null) {
                snackbar.showSnackbar(notice.text)
            } else {
                snackbar.showOpen(notice.text, openLabel) { onOpenTask(taskId) }
            }
        }
    }
    AppSnackbarHost(snackbar, modifier = modifier)
}
