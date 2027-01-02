package com.loonext.android.features.tasks

import android.content.Context
import androidx.compose.runtime.saveable.listSaver
import com.loonext.android.core.data.CacheKeys

/** The who filter's own values. Anything else is a user id. */
const val ASSIGNEE_ALL = "all"
const val ASSIGNEE_ME = "me"
const val ASSIGNEE_NONE = "none"

object TaskStatus {
    const val OPEN = "open"
    const val DONE = "done"
}

const val TASK_PAGE_SIZE = 100

/** What the task list is narrowed to. The default is everyone's tasks. */
data class TaskListFilters(
    val assignee: String = ASSIGNEE_ALL,
    val q: String = "",
    val priorities: Set<String> = emptySet(),
    val tagId: String? = null,
    /** One customer's tasks, on their page. */
    val contactId: String? = null,
) {
    val isNarrowed: Boolean get() = this != TaskListFilters()

    /** Whether nothing but whose tasks they are makes the list shorter. */
    val isOnlyWhose: Boolean get() = isNarrowed && copy(assignee = ASSIGNEE_ALL) == TaskListFilters()

    /** How many choices are on in the Filter menu. */
    val menuCount: Int get() = priorities.size + if (tagId == null) 0 else 1

    /** Whether the list is one person's own. */
    val isOnePerson: Boolean get() = assignee != ASSIGNEE_ALL && assignee != ASSIGNEE_NONE
}

internal val TaskListFiltersSaver = listSaver<TaskListFilters, String?>(
    save = { listOf(it.assignee, it.q, it.tagId) + it.priorities },
    restore = { saved ->
        val (assignee, q, tagId) = saved
        TaskListFilters(assignee.orEmpty(), q.orEmpty(), saved.drop(3).filterNotNull().toSet(), tagId)
    },
)

/**
 * The GET /v1/tasks query. The API reads "all" and "me" in `assigned_user_id` itself. Null
 * for [status] asks for open and done tasks.
 */
fun taskQueryParams(filters: TaskListFilters, status: String?, cursor: String? = null): Map<String, String?> {
    val unassigned = filters.assignee == ASSIGNEE_NONE
    return mapOf(
        "status" to status,
        "assigned_user_id" to filters.assignee.takeUnless { unassigned },
        "unassigned" to "true".takeIf { unassigned },
        "q" to filters.q.trim().ifEmpty { null },
        "priority" to TaskPriority.CHOICES.filter { it in filters.priorities }.joinToString(",").ifEmpty { null },
        "tag_id" to filters.tagId,
        "cursor" to cursor,
        "limit" to TASK_PAGE_SIZE.toString(),
    ) + listOfNotNull(filters.contactId?.let { "contact_id" to it })
}

private const val JUST_ME = "loonext.tasks-just-me"

private fun justMeKey(companyId: String, userId: String) = "$companyId:$userId"

/** What somebody's list opens with: everyone's tasks, or only their own once they chose that here. */
internal fun startingFilters(context: Context, companyId: String, userId: String): TaskListFilters {
    val isJustMe = context.getSharedPreferences(JUST_ME, Context.MODE_PRIVATE).getBoolean(justMeKey(companyId, userId), false)
    return TaskListFilters(assignee = if (isJustMe) ASSIGNEE_ME else ASSIGNEE_ALL)
}

/** Keeps whose list this is. A look at a colleague's work, or at what nobody has, doesn't change it. */
internal fun keepJustMe(context: Context, companyId: String, userId: String, assignee: String) {
    if (assignee != ASSIGNEE_ME && assignee != ASSIGNEE_ALL) return
    context.getSharedPreferences(JUST_ME, Context.MODE_PRIVATE).edit()
        .putBoolean(justMeKey(companyId, userId), assignee == ASSIGNEE_ME).apply()
}

/** The plain open list keeps the key the shell warms before the tab is opened. */
internal fun taskListKey(companyId: String, filters: TaskListFilters, status: String): String =
    if (status == TaskStatus.OPEN && !filters.isNarrowed) {
        CacheKeys.tasks(companyId)
    } else {
        CacheKeys.tasks(companyId, taskQueryParams(filters, status).values.joinToString("|"))
    }
