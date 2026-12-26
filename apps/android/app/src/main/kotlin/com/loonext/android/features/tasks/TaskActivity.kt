package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.TaskAttachmentItem
import com.loonext.android.core.model.TaskFeedFile
import com.loonext.android.core.model.TaskFeedItem
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.activity.ActivityCategory
import com.loonext.android.features.activity.ActivityEmpty
import com.loonext.android.features.activity.ActivityFailed
import com.loonext.android.features.activity.ActivityFilters
import com.loonext.android.features.activity.ActivityItem
import com.loonext.android.features.activity.ActivityPages
import com.loonext.android.features.activity.ActivityRecordType
import com.loonext.android.features.activity.ActivityRow
import com.loonext.android.features.activity.LONG_LIST_ROWS
import com.loonext.android.features.activity.ShowEarlier
import com.loonext.android.features.thread.WaitingNote
import com.loonext.android.features.thread.WaitingNoteText
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.Timestamp
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

private const val COMMENT_MAX_LENGTH = 4_000
private const val EDIT = "edit"
private const val DELETE = "delete"
private val COMMENT_ACTIONS = listOf(
    RecordAction(EDIT, "contactsTasks.commentEdit", ActionGroup.STATE),
    RecordAction(DELETE, "contactsTasks.commentDelete", ActionGroup.DANGER, destructive = true),
)

/** What people wrote on a task, oldest first. */
@Stable
internal class TaskNotes(
    private val mutations: TaskMutations,
    private val companyId: String,
    private val taskId: String,
) {
    /** Null until they load. */
    var items by mutableStateOf<List<TaskFeedItem>?>(null)
        private set
    var failed by mutableStateOf(false)
        private set
    private var nextCursor by mutableStateOf<String?>(null)
    val hasEarlier: Boolean get() = nextCursor != null

    suspend fun load() = read(cursor = null)

    suspend fun loadEarlier() {
        nextCursor?.let { read(it) }
    }

    private suspend fun read(cursor: String?) {
        try {
            val page = mutations.activity(companyId, taskId, cursor)
            // The same feed also has the changes, which the shared history already tells.
            val written = page.data.filter { it.kind == "comment" || it.kind == "note" }
            items = if (cursor == null) written else written + items.orEmpty()
            nextCursor = page.next_cursor
            failed = false
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            failed = items == null
        }
    }
}

internal sealed interface TaskActivityRow {
    val at: String

    data class Change(val item: ActivityItem) : TaskActivityRow {
        override val at get() = item.occurred_at
    }

    data class Note(val item: TaskFeedItem) : TaskActivityRow {
        override val at get() = item.created_at
    }
}

/** One list, oldest first. "Created" comes before anything else of the same moment. */
internal fun taskActivityRows(changes: List<ActivityItem>, notes: List<TaskFeedItem>): List<TaskActivityRow> =
    (changes.asReversed().map { TaskActivityRow.Change(it) } + notes.map { TaskActivityRow.Note(it) })
        .sortedWith(
            compareBy<TaskActivityRow> { parseInstant(it.at) }
                .thenBy { it !is TaskActivityRow.Change || it.item.kind != "created" },
        )

/** What was written on a task and what changed, in one list, so the newest sits above the note box. */
@Composable
internal fun TaskActivity(
    taskId: String,
    changes: ActivityPages,
    notes: TaskNotes,
    nameOf: (String?) -> String?,
    onOpenConversation: ((conversationId: String, messageId: String?) -> Unit)?,
    onOpenTask: ((taskId: String) -> Unit)?,
    onOpenContact: ((contactId: String) -> Unit)?,
    modifier: Modifier = Modifier,
    note: @Composable (TaskFeedItem) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val filter = changes.category
    val showsNotes = filter == null || filter == ActivityCategory.CHANGE
    val changeItems = changes.items
    val noteItems = notes.items
    val rows = remember(changeItems, noteItems, showsNotes) {
        taskActivityRows(changeItems.orEmpty(), if (showsNotes) noteItems.orEmpty() else emptyList())
    }
    val loading = (changeItems == null && !changes.failed) || (noteItems == null && !notes.failed)
    val hasEarlier = changes.hasEarlier || (showsNotes && notes.hasEarlier)

    Column(modifier.fillMaxWidth()) {
        TaskSectionHeading(t("contactsTasks.activity"), Modifier.padding(horizontal = TASK_SIDE))
        if (filter != null || changes.hasEarlier || rows.size > LONG_LIST_ROWS) {
            ActivityFilters(filter, onChoose = changes::choose, modifier = Modifier.padding(horizontal = TASK_SIDE))
        }
        if (loading) {
            SkeletonList(rows = 3, avatarSize = TASK_CIRCLE, rowPadding = PaddingValues(horizontal = TASK_SIDE, vertical = 10.dp))
            return@Column
        }
        if (changes.failed || notes.failed) {
            ActivityFailed(
                onRetry = {
                    scope.launch { changes.load() }
                    scope.launch { notes.load() }
                },
                modifier = Modifier.padding(horizontal = TASK_SIDE),
            )
        } else if (rows.isEmpty()) {
            ActivityEmpty(filtered = filter != null)
        }
        if (hasEarlier) {
            ShowEarlier(
                loading = changes.loadingEarlier,
                onClick = {
                    haptics.tap()
                    scope.launch { changes.loadEarlier() }
                    if (showsNotes) scope.launch { notes.loadEarlier() }
                },
            )
        }
        rows.forEach { row ->
            when (row) {
                is TaskActivityRow.Change -> key(row.item.id) {
                    ActivityRow(
                        item = row.item,
                        recordType = ActivityRecordType.TASK,
                        recordId = taskId,
                        nameOf = nameOf,
                        onOpenConversation = onOpenConversation,
                        onOpenTask = onOpenTask,
                        onOpenContact = onOpenContact,
                        modifier = Modifier.padding(start = TASK_ROW_START, end = TASK_SIDE, top = 8.dp, bottom = 8.dp),
                        iconColumn = TASK_TOUCH,
                    )
                }
                is TaskActivityRow.Note -> key(row.item.id) { note(row.item) }
            }
        }
    }
}

/** A note this phone has kept and the server does not have yet. It stands where the saved one will. */
@Composable
internal fun WaitingTaskNote(author: String, userId: String, note: WaitingNote, onRetry: () -> Unit, onDelete: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(start = TASK_ROW_START, end = TASK_SIDE)) {
        Box(Modifier.width(TASK_TOUCH).padding(top = 8.dp), contentAlignment = Alignment.TopCenter) {
            TaskAvatar(author, size = 24.dp, fontSize = 9.sp, memberId = userId)
        }
        Column(Modifier.weight(1f).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(author, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
            WaitingNoteText(note, onRetry = onRetry, onDelete = onDelete)
        }
    }
}

/** Something a person wrote, which they can change or take back. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun TaskNote(
    item: TaskFeedItem,
    author: String,
    canEdit: Boolean,
    canDelete: Boolean,
    mutations: TaskMutations,
    /** Outlives the screen, so a change is saved even if you leave right away. */
    saves: CoroutineScope,
    companyId: String,
    taskId: String,
    onDelete: suspend () -> Unit,
    onChanged: () -> Unit,
    onError: (String) -> Unit,
    references: ReferenceSource?,
    /** The files the task shows above. Here they are only counted. */
    taskFileIds: Set<String>,
) {
    val locale = LocalAppLocale.current
    var menuOpen by remember { mutableStateOf(false) }
    var draft by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    val actions = COMMENT_ACTIONS.filter { if (it.id == EDIT) canEdit else canDelete }

    fun change(send: suspend () -> Unit) {
        saving = true
        saves.launch(Dispatchers.Main.immediate) {
            try {
                send()
                draft = null
                onChanged()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                onError(cause.userMessage(locale))
            } finally {
                saving = false
            }
        }
    }

    Row(Modifier.fillMaxWidth().padding(start = TASK_ROW_START, end = 6.dp)) {
        Box(Modifier.width(TASK_TOUCH).padding(top = 8.dp), contentAlignment = Alignment.TopCenter) {
            TaskAvatar(author, size = 24.dp, fontSize = 9.sp, memberId = item.author?.user_id)
        }
        Column(Modifier.weight(1f).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                Text(author, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                Timestamp(item.created_at, style = TimestampFormat.Style.LONG, fontSize = 12.sp, color = quiet)
                if (item.edited_at != null) {
                    Text(t("contactsTasks.commentEdited"), style = MaterialTheme.typography.bodySmall, color = quiet)
                }
            }
            val editing = draft
            if (editing == null) {
                if (!item.body.isNullOrBlank()) {
                    ReferenceText(item.body, references, style = MaterialTheme.typography.bodyMedium)
                }
            } else {
                val fieldName = t("contactsTasks.commentEdit")
                OutlinedTextField(
                    value = editing,
                    onValueChange = { draft = it.take(COMMENT_MAX_LENGTH) },
                    textStyle = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.fillMaxWidth().semantics { contentDescription = fieldName },
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryButton(
                        enabled = !saving && (editing.isNotBlank() || item.attachments.isNotEmpty()),
                        onClick = { change { mutations.changeWords(companyId, taskId, item, editing.trim()) } },
                        compact = true,
                    ) { Text(t("contactsTasks.commentSave")) }
                    SecondaryButton(compact = true, onClick = { draft = null }) { Text(t("common.cancel")) }
                }
            }
            val (listed, others) = item.attachments.partition { it.id in taskFileIds }
            if (listed.isNotEmpty()) {
                Text(addedFilesText(listed), style = MaterialTheme.typography.bodyMedium, color = quiet)
            }
            if (others.isNotEmpty()) {
                AttachmentRow(others.map(::commentFile), mutations, companyId, onError)
            }
        }
        if (actions.isNotEmpty() && draft == null) {
            Box {
                IconButton(onClick = { menuOpen = true }, enabled = !saving) {
                    Icon(
                        Icons.Outlined.MoreHoriz,
                        contentDescription = t("contactsTasks.commentActions"),
                        tint = quiet,
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
                RecordMenu(
                    expanded = menuOpen,
                    onDismiss = { menuOpen = false },
                    actions = actions,
                    onSelect = { action, _ ->
                        if (action == EDIT) {
                            draft = item.body.orEmpty()
                        } else {
                            change(onDelete)
                        }
                    },
                )
            }
        }
    }
}

/** "Added 2 photos". */
@Composable
private fun addedFilesText(files: List<TaskFeedFile>): String {
    val photos = files.all { it.content_type.orEmpty().startsWith("image/") }
    return when {
        files.size > 1 -> t(if (photos) "contactsTasks.addedPhotos" else "contactsTasks.addedFiles", "count" to "${files.size}")
        photos -> t("contactsTasks.addedPhoto")
        else -> t("contactsTasks.addedFile")
    }
}

private fun commentFile(file: TaskFeedFile) = TaskAttachmentItem(
    id = file.id,
    source = "task_comment",
    kind = if (file.content_type.orEmpty().startsWith("image/")) "image" else "file",
    file_name = file.file_name,
    content_type = file.content_type,
    size_bytes = file.size_bytes,
    created_at = file.created_at,
)
