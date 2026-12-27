package com.loonext.android.features.tasks

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.workspaceZone
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.userMessage
import java.time.LocalDate
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Books a task over the page it was found on, so the customer is still there
 * afterwards. A booking that can't be saved leaves the sheet as it was.
 *
 * Mirrors apps/web/src/components/tasks/book-task-dialog.tsx.
 */
@Composable
internal fun BookTaskSheet(
    graph: AppGraph,
    companyId: String,
    taskId: String,
    timezone: String?,
    onClose: () -> Unit,
    onOpenTask: (String) -> Unit,
    /** What was booked, in words, and how to take it back. */
    onSaved: (news: String, undo: suspend () -> Unit) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val planner = remember(companyId, taskId) { PlannerApi(graph.api, companyId, taskId) }
    val monday = remember(timezone) { mondayOf(LocalDate.now(workspaceZone(timezone))) }
    var week by remember { mutableStateOf<PlannerWeek?>(null) }
    var failed by remember { mutableStateOf(false) }
    var attempt by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(planner, attempt) {
        failed = false
        try {
            week = planner.week(monday)
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
            failed = true
        }
    }

    fun save(change: BookingChange, message: String) {
        busy = true
        error = null
        scope.launch {
            try {
                val saved = planner.save(monday, change)
                onSaved(saved.news(message, locale)) { planner.save(monday, saved.undo) }
                onClose()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                busy = false
            }
        }
    }

    val opened = week
    if (opened == null) {
        PlannerSheet(t("contactsTasks.planBookTask"), onClose) {
            if (failed) {
                LoadError(onRetry = { attempt++ }, variant = LoadErrorVariant.Inline)
            } else {
                SkeletonList(rows = 3)
            }
        }
        return
    }
    BookingSheet(
        opened = opened,
        start = BookingStart(taskId = taskId),
        from = opened.today,
        busy = busy,
        error = error,
        loadWeek = planner::week,
        onDismiss = onClose,
        onBook = { choice, days -> save(days.changeFor(choice), bookedMessage(choice, days, locale)) },
        // Nothing is booked yet, so there is nothing to take off.
        onRemove = { _, _ -> },
        onOpenTask = {
            onClose()
            onOpenTask(it)
        },
    )
}
