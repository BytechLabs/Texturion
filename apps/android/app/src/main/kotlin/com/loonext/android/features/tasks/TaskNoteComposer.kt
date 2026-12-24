package com.loonext.android.features.tasks

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.features.compose.AttachmentMenu
import com.loonext.android.features.compose.MAX_NOTE_FILES
import com.loonext.android.features.compose.MAX_NOTE_FILE_BYTES
import com.loonext.android.features.compose.rememberAttachmentPicker
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage

/** Writes a note on a task, with files. It stays under the list it adds to. */
@Composable
internal fun TaskNoteComposer(
    graph: AppGraph,
    companyId: String,
    taskId: String,
    /** The thread the note goes in. Null keeps it on the task alone. */
    conversationId: String?,
    references: ReferenceSource?,
    onPosted: () -> Unit,
) {
    val context = LocalContext.current
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val submission = remember(graph, taskId) { graph.taskNoteUploads.forTask(taskId) }
    val progress by submission.progress.collectAsStateWithLifecycle()
    val posting = progress == TaskNoteProgress.Posting || progress is TaskNoteProgress.Uploading

    val savedText = submission.draft.text
    var bodyField by remember(taskId) {
        mutableStateOf(TextFieldValue(savedText, selection = TextRange(savedText.length)))
    }
    val body = bodyField.text
    var staged by remember(taskId) { mutableStateOf(listOf<TaskNoteFile>()) }
    // The note that went without these files, so sending again adds them to it.
    var noteMissingFiles by remember(taskId) { mutableStateOf<String?>(null) }
    var error by remember(taskId) { mutableStateOf<String?>(null) }

    LaunchedEffect(submission) { submission.draft.loadDraftOnce() }
    LaunchedEffect(savedText) {
        if (bodyField.text != savedText) bodyField = TextFieldValue(savedText, selection = TextRange(savedText.length))
    }
    LaunchedEffect(progress) {
        when (val result = progress) {
            is TaskNoteProgress.Posted -> {
                if (!submission.consumeResult(result)) return@LaunchedEffect
                staged = result.note.missing
                noteMissingFiles = result.note.id.takeIf { staged.isNotEmpty() }
                error = when (staged.size) {
                    0 -> null
                    1 -> AppStrings.translate(locale, "contactsTasks.noteUploadFailedOne")
                    else -> AppStrings.translate(
                        locale, "contactsTasks.noteUploadFailedMany", mapOf("count" to "${staged.size}"),
                    )
                }
                onPosted()
            }
            is TaskNoteProgress.Failed -> {
                if (submission.consumeResult(result)) error = result.cause.userMessage(locale)
            }
            else -> Unit
        }
    }

    fun updateBody(value: TextFieldValue) {
        val field = value.copy(text = value.text.take(NOTE_BODY_MAX))
        bodyField = field
        submission.draft.onTextChange(field.text)
        error = null
    }

    val placeholder = t("contactsTasks.noteComposerPlaceholder")
    var attachMenuOpen by remember { mutableStateOf(false) }
    val photoReadFailed = t("thread.photoReadFailed")
    val attachmentPicker = rememberAttachmentPicker(
        mimeTypes = arrayOf("*/*"),
        onCameraError = { error = photoReadFailed },
        onPick = stageFiles@{ uris ->
            if (uris.isEmpty()) return@stageFiles
            val room = MAX_NOTE_FILES - staged.size
            val (fits, tooBig) = uris.take(room).map { describeFile(context, it) }.partition { it.size <= MAX_NOTE_FILE_BYTES }
            error = when {
                uris.size > room ->
                    AppStrings.translate(locale, "contactsTasks.noteFilesCap", mapOf("count" to "$MAX_NOTE_FILES"))
                tooBig.isNotEmpty() -> AppStrings.translate(locale, "contactsTasks.noteFileTooBig")
                else -> null
            }
            staged = (staged + fits).distinctBy(TaskNoteFile::uri)
        },
    )

    Column(
        Modifier
            .fillMaxWidth()
            .padding(start = 14.dp, end = 14.dp, top = 6.dp, bottom = 10.dp),
    ) {
        if (staged.isNotEmpty()) {
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.padding(bottom = 4.dp),
            ) {
                items(staged.size, key = { staged[it].uri.toString() }) { index ->
                    val file = staged[index]
                    AssistChip(
                        enabled = !posting,
                        onClick = {
                            haptics.tap()
                            staged = staged - file
                            if (staged.isEmpty()) noteMissingFiles = null
                        },
                        label = {
                            Text(file.name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        },
                        trailingIcon = {
                            Icon(
                                Icons.Outlined.Close,
                                contentDescription = t(
                                    "contactsTasks.removeNamed",
                                    "name" to file.name,
                                ),
                                modifier = Modifier.size(IconSize.Small),
                            )
                        },
                    )
                }
            }
        }
        if (error != null) {
            Text(
                error.orEmpty(),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(vertical = 2.dp).announcesChanges(),
            )
        }
        val upload = progress as? TaskNoteProgress.Uploading
        if (upload != null) {
            Text(
                t("contactsTasks.noteUploading", "file" to "${upload.current}", "total" to "${upload.total}"),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        // #690: `#` offers a task, a customer or a conversation. A note is never a text to a customer.
        ReferencePickerFor(
            source = references.takeUnless { posting },
            value = bodyField,
            onValueChange = ::updateBody,
        )
        Surface(
            shape = RoundedCornerShape(26.dp),
            color = MaterialTheme.colorScheme.surface,
            shadowElevation = 2.dp,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                Modifier.padding(start = 4.dp, end = 7.dp, top = 7.dp, bottom = 7.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                Box {
                    IconButton(
                        enabled = !posting && staged.size < MAX_NOTE_FILES,
                        onClick = {
                            haptics.tap()
                            attachMenuOpen = true
                        },
                    ) {
                        Icon(
                            Icons.Outlined.AttachFile,
                            contentDescription = t("contactsTasks.attachFiles"),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                    AttachmentMenu(
                        picker = attachmentPicker,
                        enabled = !posting && staged.size < MAX_NOTE_FILES,
                        expanded = attachMenuOpen,
                        dismiss = { attachMenuOpen = false },
                    )
                }
                BasicTextField(
                    value = bodyField,
                    onValueChange = ::updateBody,
                    enabled = !posting,
                    textStyle = MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onSurface),
                    cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                    maxLines = 4,
                    decorationBox = { inner ->
                        Box {
                            if (body.isEmpty()) {
                                Text(
                                    placeholder,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            inner()
                        }
                    },
                    modifier = Modifier
                        .weight(1f)
                        .align(Alignment.CenterVertically)
                        .padding(horizontal = 4.dp, vertical = 10.dp)
                        .semantics { contentDescription = placeholder },
                )
                val sendInteraction = remember { MutableInteractionSource() }
                // Only a note in a conversation can be files with nothing written.
                val canSendFilesAlone = conversationId != null || noteMissingFiles != null
                IconButton(
                    enabled = !posting && (body.isNotBlank() || (canSendFilesAlone && staged.isNotEmpty())),
                    onClick = {
                        if (submission.send(companyId, taskId, conversationId, staged, noteMissingFiles)) {
                            haptics.confirm()
                            error = null
                        }
                    },
                    colors = IconButtonDefaults.filledIconButtonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary,
                    ),
                    interactionSource = sendInteraction,
                    // Its middle meets the middle of one line of text.
                    modifier = Modifier
                        .padding(5.dp)
                        .size(38.dp)
                        .pressScale(sendInteraction),
                ) {
                    Icon(
                        Icons.Outlined.ArrowUpward,
                        contentDescription = t("contactsTasks.postNote"),
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
            }
        }
    }
}

private fun describeFile(context: Context, uri: Uri): TaskNoteFile {
    val resolver = context.contentResolver
    val mime = resolver.getType(uri) ?: "application/octet-stream"
    var name = "file"
    var size = -1L
    runCatching {
        resolver.query(uri, null, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (nameIndex >= 0) name = cursor.getString(nameIndex) ?: name
                if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) {
                    size = cursor.getLong(sizeIndex)
                }
            }
        }
    }
    return TaskNoteFile(uri = uri, name = name, size = size, mime = mime)
}
