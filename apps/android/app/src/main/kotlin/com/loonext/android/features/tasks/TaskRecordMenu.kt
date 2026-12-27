package com.loonext.android.features.tasks

import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.DueChoice
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import com.loonext.android.AppGraph
import com.loonext.android.BuildConfig
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Task
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.TaskActionId
import com.loonext.android.ui.common.TaskActionsInput
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.taskActions
import com.loonext.android.ui.common.userMessage
import java.time.LocalDateTime
import java.time.ZonedDateTime
import kotlinx.coroutines.CancellationException

/** The link a task opens at on the web: the task list with the drawer on that task. */
internal fun taskLink(origin: String, taskId: String): String =
    "$origin/tasks?task=${java.net.URLEncoder.encode(taskId, "UTF-8")}"

/**
 * The task's menu with its own writes: done, a due date, people, copy link, open and delete.
 *
 * Delete asks first with a plain confirmation, because a row does not carry the
 * notes and files the detail screen weighs before it asks. A repeating job deletes
 * only the occurrence that was pointed at, the same as the web row menu.
 */
@Composable
internal fun TaskRecordMenu(
    task: Task,
    expanded: Boolean,
    onDismiss: () -> Unit,
    canDelete: Boolean,
    graph: AppGraph,
    companyId: String,
    onToggleDone: (Task, Boolean) -> Unit,
    /** Null in a one-person workspace. */
    onAssign: ((Task) -> Unit)?,
    onOpen: ((String) -> Unit)?,
    onChanged: () -> Unit,
    onMessage: (String) -> Unit,
) {
    val mutations = remember(graph) { TaskMutations(graph.api) }
    val clipboard = LocalClipboardManager.current
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val zone = LocalWorkspaceZone.current
    val due = taskDue(task, zone)
    var confirmDelete by remember { mutableStateOf(false) }

    RecordMenu(
        expanded = expanded,
        onDismiss = onDismiss,
        actions = taskActions(
            TaskActionsInput(
                done = task.done,
                // A list row does not carry the viewer's level; the server refuses what is not theirs.
                hasAccess = true,
                canDelete = canDelete,
                canOpen = onOpen != null,
                canCopyLink = true,
                allowedActions = task.allowed_actions,
                canMoveDue = !hasVisitAhead(task, ZonedDateTime.now(zone)),
                hasDue = due != null,
                canAssign = onAssign != null,
            ),
        ),
        onSelect = { actionId, subId ->
            when (actionId) {
                TaskActionId.OPEN -> onOpen?.invoke(task.id)
                TaskActionId.COPY_LINK -> {
                    haptics.tap()
                    clipboard.setText(AnnotatedString(taskLink(BuildConfig.APP_ORIGIN, task.id)))
                    onMessage(AppStrings.translate(locale, "recordMenu.linkCopied"))
                }
                TaskActionId.DONE -> onToggleDone(task, !task.done)
                TaskActionId.ASSIGN -> onAssign?.invoke(task)
                TaskActionId.DUE -> {
                    val choice = DueChoice.entries.find { it.name == subId } ?: return@RecordMenu
                    val now = LocalDateTime.now(zone)
                    val next = quickDueDays(now.toLocalDate())[choice]?.let { dueOnDay(it, due?.time, now) }
                    graph.finish {
                        try {
                            mutations.setDue(companyId, task.id, next, zone, scope = if (needsScopeChoice(task.repeat)) TaskScope.This else null)
                            onChanged()
                        } catch (cause: CancellationException) {
                            throw cause
                        } catch (cause: Exception) {
                            onMessage(cause.userMessage(locale))
                        }
                    }
                }
                TaskActionId.DELETE -> confirmDelete = true
            }
        },
    )

    if (confirmDelete) {
        ConfirmDialog(
            title = t("contactsTasks.deleteTaskTitle"),
            body = t("recordMenu.taskDeleteBody"),
            confirmLabel = t("contactsTasks.deleteTask"),
            onConfirm = {
                confirmDelete = false
                haptics.reject()
                graph.finish {
                    try {
                        mutations.delete(
                            companyId,
                            task.id,
                            scope = if (needsScopeChoice(task.repeat)) TaskScope.This else null,
                        )
                        onChanged()
                    } catch (cause: CancellationException) {
                        throw cause
                    } catch (cause: Exception) {
                        onMessage(cause.userMessage(locale))
                    }
                }
            },
            onDismiss = {
                confirmDelete = false
            },
        )
    }
}
