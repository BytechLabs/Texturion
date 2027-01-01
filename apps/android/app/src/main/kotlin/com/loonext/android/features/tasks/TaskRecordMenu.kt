package com.loonext.android.features.tasks

import com.loonext.android.ui.common.DueChoice
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import com.loonext.android.AppGraph
import com.loonext.android.BuildConfig
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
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

/** The task's menu: done, a due date, people, copy link, open and delete. */
@Composable
internal fun TaskRecordMenu(
    task: Task,
    expanded: Boolean,
    onDismiss: () -> Unit,
    canDelete: Boolean,
    canWrite: Boolean,
    graph: AppGraph,
    companyId: String,
    onToggleDone: (Task, Boolean) -> Unit,
    /** Null in a one-person workspace. */
    onAssign: ((Task) -> Unit)?,
    onOpen: ((String) -> Unit)?,
    onDelete: (Task) -> Unit,
    onChanged: () -> Unit,
    onMessage: (String) -> Unit,
) {
    val mutations = remember(graph) { TaskMutations(graph.api) }
    val clipboard = LocalClipboardManager.current
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val zone = LocalWorkspaceZone.current
    val due = taskDue(task, zone)

    RecordMenu(
        expanded = expanded,
        onDismiss = onDismiss,
        actions = taskActions(
            TaskActionsInput(
                done = task.done,
                // A list row does not carry the viewer's level; the server refuses what is not theirs.
                hasAccess = canWrite,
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
                            val scope = if (needsScopeChoice(task.repeat)) TaskScope.This else null
                            val saved = mutations.setDue(companyId, task.id, next, zone, scope)
                            graph.askToText(companyId, locale, listOf(task.id), saved.offers)
                            onChanged()
                        } catch (cause: CancellationException) {
                            throw cause
                        } catch (cause: Exception) {
                            onMessage(cause.userMessage(locale))
                        }
                    }
                }
                TaskActionId.DELETE -> onDelete(task)
            }
        },
    )
}
