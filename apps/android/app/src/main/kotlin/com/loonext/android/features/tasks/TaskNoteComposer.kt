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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.AttachFile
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.features.compose.AttachmentMenu
import com.loonext.android.features.compose.ComposerDrafts
import com.loonext.android.features.compose.ComposerState
import com.loonext.android.features.compose.FileChipsRow
import com.loonext.android.features.compose.MAX_NOTE_FILES
import com.loonext.android.features.compose.MAX_NOTE_FILE_BYTES
import com.loonext.android.features.compose.isVideo
import com.loonext.android.features.compose.outboxFile
import com.loonext.android.features.compose.StagedFile
import com.loonext.android.features.compose.PreparingVideoLine
import com.loonext.android.features.compose.prepareNoteFiles
import com.loonext.android.features.compose.rememberAttachmentPicker
import com.loonext.android.features.thread.QueuedKind
import com.loonext.android.features.thread.QueuedSend
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.rememberHaptics
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

private data class TaskNoteFile(val uri: Uri, val name: String, val size: Long, val mime: String) {
    fun forOutbox(context: Context) = outboxFile(context, uri, name, mime)
}

/** Writes a note on a task, with files. It stays under the list it adds to. */
@Composable
internal fun TaskNoteComposer(
    graph: AppGraph,
    companyId: String,
    taskId: String,
    /** The thread the note goes in. Null keeps it on the task alone. */
    conversationId: String?,
    references: ReferenceSource?,
    meUserId: String,
    onKept: () -> Unit,
) {
    val context = LocalContext.current
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val draft = remember(graph, taskId) { ComposerState("task:$taskId", ComposerDrafts(context.applicationContext), graph.appScope) }
    var keeping by remember(taskId) { mutableStateOf(false) }

    val savedText = draft.text
    var bodyField by remember(taskId) {
        mutableStateOf(TextFieldValue(savedText, selection = TextRange(savedText.length)))
    }
    val body = bodyField.text
    var staged by remember(taskId) { mutableStateOf(listOf<TaskNoteFile>()) }
    var error by remember(taskId) { mutableStateOf<String?>(null) }
    var preparingVideo by remember(taskId) { mutableStateOf(false) }
    var videoWork by remember(taskId) { mutableStateOf<Job?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(draft) { draft.loadDraftOnce() }
    LaunchedEffect(savedText) {
        if (bodyField.text != savedText) bodyField = TextFieldValue(savedText, selection = TextRange(savedText.length))
    }
    /** Kept on the phone first, so no signal loses neither the words nor the photos (D226). */
    fun post() {
        val files = staged
        val note = QueuedSend(
            localId = UUID.randomUUID().toString(),
            companyId = companyId,
            conversationId = conversationId.orEmpty(),
            body = body.trim(),
            createdAt = Instant.now().toString(),
            ownerUserId = meUserId,
            kind = QueuedKind.NOTE,
            taskId = taskId,
        )
        keeping = true
        haptics.confirm()
        graph.appScope.launch(Dispatchers.Main.immediate) {
            val kept = graph.outbox.keep(note, files.map { it.forOutbox(context.applicationContext) })
            keeping = false
            if (!kept) {
                error = AppStrings.translate(locale, "thread.noteCannotKeep")
                return@launch
            }
            draft.clearForSend()
            staged = emptyList()
            error = null
            onKept()
            graph.outbox.flush()
        }
    }

    fun updateBody(value: TextFieldValue) {
        val field = value.copy(text = value.text.take(NOTE_BODY_MAX))
        bodyField = field
        draft.onTextChange(field.text)
        error = null
    }

    val placeholder = t("contactsTasks.noteComposerPlaceholder")
    var attachMenuOpen by remember { mutableStateOf(false) }
    val photoReadFailed = t("thread.photoReadFailed")
    val attachmentPicker = rememberAttachmentPicker(
        mimeTypes = arrayOf("*/*"),
        onCameraError = { error = photoReadFailed },
        forNote = true,
        onPick = stageFiles@{ uris ->
            if (uris.isEmpty()) return@stageFiles
            val room = MAX_NOTE_FILES - staged.size
            error = if (uris.size > room) AppStrings.translate(locale, "thread.attachLimitNote") else null
            val (videos, others) = uris.take(room).partition { isVideo(context, it) }
            fun add(files: List<TaskNoteFile>, problems: List<String> = emptyList()) {
                val (fits, tooBig) = files.partition { it.size <= MAX_NOTE_FILE_BYTES }
                staged = (staged + fits).distinctBy(TaskNoteFile::uri)
                error = problems.firstOrNull()
                    ?: AppStrings.translate(locale, "contactsTasks.noteFileTooBig").takeIf { tooBig.isNotEmpty() }
                    ?: error
            }
            // What can be attached at once doesn't wait for the videos, and stays when they are stopped.
            scope.launch { add(others.map { describeFile(context, it) }) }
            if (videos.isNotEmpty()) {
                videoWork = scope.launch {
                    val (ready, problems) = prepareNoteFiles(context, videos, locale, { preparingVideo = it })
                    add(ready.map { describeFile(context, it) }, problems)
                }
            }
        },
    )

    Column(
        Modifier
            .fillMaxWidth()
            .padding(start = 14.dp, end = 14.dp, top = 6.dp, bottom = 10.dp),
    ) {
        if (staged.isNotEmpty()) {
            FileChipsRow(
                files = staged.map { StagedFile(it.uri.toString(), it.uri, it.name, it.mime, it.size) },
                onRemove = { id ->
                    haptics.tap()
                    staged = staged.filterNot { it.uri.toString() == id }
                },
                enabled = !keeping,
                inset = 0.dp,
            )
        }
        if (preparingVideo) PreparingVideoLine({ videoWork?.cancel() })
        if (error != null) {
            Text(
                error.orEmpty(),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(vertical = 2.dp).announcesChanges(),
            )
        }
        // #690: `#` offers a task, a customer or a conversation. A note is never a text to a customer.
        ReferencePickerFor(
            source = references.takeUnless { keeping },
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
                        enabled = !keeping && !preparingVideo && staged.size < MAX_NOTE_FILES,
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
                        enabled = !keeping && staged.size < MAX_NOTE_FILES,
                        expanded = attachMenuOpen,
                        dismiss = { attachMenuOpen = false },
                    )
                }
                BasicTextField(
                    value = bodyField,
                    onValueChange = ::updateBody,
                    enabled = !keeping,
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
                IconButton(
                    enabled = !keeping && !preparingVideo && (body.isNotBlank() || staged.isNotEmpty()),
                    onClick = ::post,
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
