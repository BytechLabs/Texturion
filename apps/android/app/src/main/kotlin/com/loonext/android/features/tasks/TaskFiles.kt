package com.loonext.android.features.tasks

import android.content.Intent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import coil3.compose.AsyncImage
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.jobs.groupJobPhotos
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.core.model.TaskAttachmentItem
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.features.thread.AttachmentFileChip
import com.loonext.android.features.thread.AttachmentViewer
import com.loonext.android.features.thread.DeleteFileDialog
import com.loonext.android.features.thread.attachmentFileName
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** The photos and files on a task, by the visit each arrived on. */
@Composable
internal fun TaskFiles(
    task: TaskDetail,
    mutations: TaskMutations,
    companyId: String,
    nameOf: (String?) -> String?,
    onDeleted: () -> Unit,
    canDeleteFile: (TaskAttachmentItem) -> Boolean,
    onError: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (task.attachments.isEmpty()) return
    Column(modifier.fillMaxWidth()) {
        TaskSectionHeading(t("contactsTasks.attachments"), Modifier.padding(horizontal = TASK_SIDE))
        groupJobPhotos(task.attachments).forEach { group ->
            Box(Modifier.padding(horizontal = TASK_SIDE)) {
                PhotoGroupHeader(
                    phase = group.workPhase,
                    at = group.at,
                    addedByUserId = group.addedByUserId,
                    fromCustomer = group.noteId == null,
                    nameOf = nameOf,
                )
            }
            AttachmentRow(
                group.items,
                mutations,
                companyId,
                onDeleted,
                onError,
                canDeleteFile = canDeleteFile,
                contentPadding = PaddingValues(horizontal = TASK_SIDE),
                modifier = Modifier.padding(bottom = 10.dp),
            )
        }
        if (task.allowed_actions?.contains("share_photos") == true) {
            Box(Modifier.padding(horizontal = TASK_SIDE)) {
                ShareJobPhotos(
                    taskId = task.id,
                    photoCount = task.attachments.count { it.kind == "image" },
                    mutations = mutations,
                    companyId = companyId,
                    onError = onError,
                )
            }
        }
    }
}

@Composable
internal fun AttachmentRow(
    items: List<TaskAttachmentItem>,
    mutations: TaskMutations,
    companyId: String,
    /** Null when these files can't be deleted from here. */
    onDeleted: (() -> Unit)?,
    onError: (String) -> Unit,
    modifier: Modifier = Modifier,
    canDeleteFile: (TaskAttachmentItem) -> Boolean = { true },
    contentPadding: PaddingValues = PaddingValues(),
) {
    var deleting by remember { mutableStateOf<AttachmentSummary?>(null) }
    LazyRow(
        modifier,
        contentPadding = contentPadding,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        items(items, key = { it.id }) { item ->
            val file = item.summary()
            // What a customer texted stays, as part of the conversation.
            val canDelete = onDeleted != null && item.source != "mms" && canDeleteFile(item)
            AttachmentCell(
                file = file,
                isPhoto = item.kind == "image",
                mutations = mutations,
                companyId = companyId,
                onDelete = if (canDelete) ({ deleting = file }) else null,
                onError = onError,
            )
        }
    }
    deleting?.let { file ->
        DeleteFileDialog(
            file = file,
            delete = { mutations.deleteAttachment(companyId, it) },
            onDeleted = {
                deleting = null
                onDeleted?.invoke()
            },
            onDismiss = { deleting = null },
        )
    }
}

/** One photo or file. Its link is short-lived, so it is asked for each time and never kept. */
@Composable
private fun AttachmentCell(
    file: AttachmentSummary,
    isPhoto: Boolean,
    mutations: TaskMutations,
    companyId: String,
    onDelete: (() -> Unit)?,
    onError: (String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    // #240: a file that is opened or saved is the file itself, not the small picture shown here.
    val original: suspend () -> String = { mutations.attachmentUrl(companyId, file.id, "original").url }

    if (isPhoto) {
        PhotoCell(file, { mutations.attachmentUrl(companyId, file.id).url }, original, onDelete, onError)
        return
    }
    AttachmentFileChip(
        attachment = file,
        onInk = true,
        onOpen = {
            scope.launch {
                try {
                    context.startActivity(Intent(Intent.ACTION_VIEW, original().toUri()))
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (cause: Exception) {
                    onError(cause.userMessage(locale))
                }
            }
        },
        mintOriginal = original,
        onDelete = onDelete,
        modifier = Modifier.widthIn(max = 260.dp),
    )
}

@Composable
private fun PhotoCell(
    file: AttachmentSummary,
    preview: suspend () -> String,
    original: suspend () -> String,
    onDelete: (() -> Unit)?,
    onError: (String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val label = file.file_name ?: t("contactsTasks.photo")
    var url by remember(file.id) { mutableStateOf<String?>(null) }
    var failed by remember(file.id) { mutableStateOf(false) }
    var open by remember(file.id) { mutableStateOf(false) }
    LaunchedEffect(file.id) {
        try {
            url = preview()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (cause: Exception) {
            failed = true
            onError(cause.userMessage(locale))
        }
    }
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceVariant,
        modifier = Modifier.size(96.dp),
    ) {
        when {
            url != null -> AsyncImage(
                model = url,
                contentDescription = label,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .fillMaxSize()
                    .clickable(role = Role.Button, onClick = { open = true }),
            )

            failed -> LoadError(t("contactsTasks.couldntLoad"))

            else -> Box(Modifier.fillMaxSize())
        }
    }
    if (open) {
        AttachmentViewer(
            label = label,
            contentType = file.content_type,
            fileName = attachmentFileName(file),
            preview = url,
            mintOriginal = original,
            onDelete = onDelete,
            onClose = { open = false },
        )
    }
}

private fun TaskAttachmentItem.summary() = AttachmentSummary(
    id = id,
    content_type = content_type ?: "application/octet-stream",
    size_bytes = size_bytes,
    file_name = file_name,
    uploaded_by_user_id = uploaded_by_user_id,
)
