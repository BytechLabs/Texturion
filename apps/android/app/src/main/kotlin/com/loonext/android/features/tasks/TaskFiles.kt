package com.loonext.android.features.tasks

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import coil3.compose.AsyncImage
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.jobs.WorkPhase
import com.loonext.android.core.jobs.groupJobPhotos
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.core.model.TaskAttachmentItem
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.compose.MmsKind
import com.loonext.android.features.compose.mmsKindOf
import com.loonext.android.features.thread.AttachmentFileChip
import com.loonext.android.features.thread.PlaySign
import com.loonext.android.features.thread.isVideoWithStill
import com.loonext.android.features.thread.AttachmentMenu
import com.loonext.android.features.thread.AttachmentViewer
import com.loonext.android.features.thread.DeleteFileDialog
import com.loonext.android.features.thread.LocalFileHolds
import com.loonext.android.features.thread.HeldPhoto
import com.loonext.android.features.thread.SaveInWords
import com.loonext.android.features.thread.attachmentFileName
import com.loonext.android.features.thread.isFileOnHold
import com.loonext.android.features.thread.rememberAttachmentSaver
import com.loonext.android.ui.common.ChoiceChip
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private const val PHOTOS_ACROSS = 3
private val PHOTO_GAP = 6.dp

/**
 * The photos of a task as small squares, with Before or After on them, then its other
 * files. Who took a photo and what can be done with it is asked once it is open.
 */
@Composable
internal fun TaskFiles(
    task: TaskDetail,
    editor: TaskEditor,
    mutations: TaskMutations,
    companyId: String,
    nameOf: (String?) -> String?,
    /** Whether this member may label and delete files. */
    canWrite: Boolean,
    onDeleted: () -> Unit,
    canDeleteFile: (TaskAttachmentItem) -> Boolean,
    modifier: Modifier = Modifier,
) {
    if (task.attachments.isEmpty()) return
    var deleting by remember { mutableStateOf<AttachmentSummary?>(null) }
    // What a customer texted stays, as part of the conversation.
    fun askToDelete(item: TaskAttachmentItem): (() -> Unit)? =
        if (item.source != "mms" && canDeleteFile(item)) ({ deleting = item.summary() }) else null

    Column(modifier.fillMaxWidth()) {
        TaskSectionHeading(t("contactsTasks.attachments"), Modifier.padding(horizontal = TASK_SIDE))
        // Oldest visit first, so the before sits ahead of the after.
        val listed = groupJobPhotos(task.attachments).flatMap { visit -> visit.items.map { it to visit } }
        val (photos, files) = listed.partition { (item, _) -> item.isPicture }
        Column(
            Modifier.padding(horizontal = TASK_SIDE).padding(bottom = 10.dp),
            verticalArrangement = Arrangement.spacedBy(PHOTO_GAP),
        ) {
            photos.chunked(PHOTOS_ACROSS).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(PHOTO_GAP)) {
                    row.forEach { (item, visit) ->
                        key(item.id) {
                            val noteId = visit.noteId
                            val taker = if (noteId == null) t("contactsTasks.photosFromCustomer") else nameOf(visit.addedByUserId) ?: t("contactsTasks.photosFromCrew")
                            AttachmentCell(
                                item,
                                mutations,
                                companyId,
                                onDelete = askToDelete(item),
                                onError = editor::report,
                                modifier = Modifier.weight(1f).aspectRatio(1f),
                                about = taker + ", " + TimestampFormat.label(visit.at, TimestampFormat.Style.LONG, LocalAppLocale.current),
                                phase = visit.workPhase,
                                onLabel = if (canWrite && noteId != null) ({ editor.labelPhotos(noteId, it) }) else null,
                            )
                        }
                    }
                    repeat(PHOTOS_ACROSS - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
            files.forEach { (item, _) ->
                key(item.id) { AttachmentCell(item, mutations, companyId, askToDelete(item), editor::report, Modifier.widthIn(max = 260.dp)) }
            }
        }
        if (task.allowed_actions?.contains("share_photos") == true) {
            ShareJobPhotos(task, editor, Modifier.padding(horizontal = TASK_SIDE))
        }
    }
    deleting?.let { file ->
        DeleteFileDialog(
            file = file,
            delete = { mutations.deleteAttachment(companyId, it) },
            onDeleted = {
                deleting = null
                onDeleted()
            },
            onDismiss = { deleting = null },
        )
    }
}

/** The files on something written about the task that the task doesn't show itself. */
@Composable
internal fun AttachmentRow(
    items: List<TaskAttachmentItem>,
    mutations: TaskMutations,
    companyId: String,
    onError: (String) -> Unit,
) {
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(items, key = { it.id }) { item ->
            AttachmentCell(
                item,
                mutations,
                companyId,
                onDelete = null,
                onError = onError,
                modifier = if (item.isPicture) Modifier.size(96.dp) else Modifier.widthIn(max = 260.dp),
            )
        }
    }
}

/** One photo or file. Its link is short-lived, so it is asked for each time and never kept. */
@Composable
private fun AttachmentCell(
    item: TaskAttachmentItem,
    mutations: TaskMutations,
    companyId: String,
    onDelete: (() -> Unit)?,
    onError: (String) -> Unit,
    modifier: Modifier,
    /** Who took it and when, said over the open photo. */
    about: String? = null,
    phase: String? = null,
    /** Null when it can't be labelled: the customer sent it, or this member only reads. */
    onLabel: ((String?) -> Unit)? = null,
) {
    val file = item.summary()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    // #240: a file that is opened or saved is the file itself, not the small picture shown here.
    val original: suspend () -> String = { mutations.attachmentUrl(companyId, file.id, "original").url }

    if (item.isPicture) {
        PhotoCell(file, { mutations.attachmentUrl(companyId, file.id).url }, original, onDelete, modifier, about, phase, onLabel)
        return
    }
    val holds = LocalFileHolds.current
    val isHeld = holds.isHeld(file)
    val saver = rememberAttachmentSaver(file.content_type, attachmentFileName(file), original)
    var menuOpen by remember(file.id) { mutableStateOf(false) }
    Column(modifier) {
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
                        if (cause.isFileOnHold) holds.setAndExplain(file) else onError(cause.userMessage(locale))
                    }
                }
            },
            mintOriginal = original,
            onDelete = onDelete,
            onLongPress = if (isHeld && onDelete == null) null else ({ menuOpen = true }),
            offersSave = false,
        )
        if (saver.saving || saver.failed) SaveInWords(saver)
        AttachmentMenu(saver, menuOpen, onDismiss = { menuOpen = false }, onDelete = onDelete, offersSave = !isHeld)
    }
}

@Composable
private fun PhotoCell(
    file: AttachmentSummary,
    preview: suspend () -> String,
    original: suspend () -> String,
    onDelete: (() -> Unit)?,
    modifier: Modifier,
    about: String?,
    phase: String?,
    onLabel: ((String?) -> Unit)?,
) {
    val locale = LocalAppLocale.current
    val label = phase?.let { WorkPhase.label(it, locale) }
    val video = mmsKindOf(file.content_type) == MmsKind.Video
    val name = listOfNotNull(t(if (video) "thread.mmsKindVideo" else "contactsTasks.photo"), label, about).joinToString(", ")
    var url by remember(file.id) { mutableStateOf<String?>(null) }
    var failed by remember(file.id) { mutableStateOf(false) }
    val holds = LocalFileHolds.current
    val isHeld = holds.isHeld(file)
    var attempt by remember(file.id) { mutableIntStateOf(0) }
    var open by remember(file.id) { mutableStateOf(false) }
    LaunchedEffect(file.id, isHeld, attempt) {
        failed = false
        if (isHeld) return@LaunchedEffect
        try {
            url = preview()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (cause: Exception) {
            if (cause.isFileOnHold) holds.set(file, true)
            // A video plays without its still.
            else failed = !video
        }
    }
    if (isHeld) {
        HeldPhoto(file, name, modifier)
        return
    }
    Surface(
        onClick = { if (failed) attempt++ else open = true },
        enabled = failed || video || url != null,
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceVariant,
        modifier = modifier.semantics {
            role = Role.Button
            contentDescription = name
        },
    ) {
        Box(Modifier.fillMaxSize()) {
            AsyncImage(
                model = url,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onError = { failed = url != null && !video },
                modifier = Modifier.fillMaxSize(),
            )
            if (failed) {
                Text(
                    t("thread.mediaRetry"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.align(Alignment.Center).padding(4.dp),
                )
            }
            if (video) PlaySign(36.dp, Modifier.align(Alignment.Center))
            if (label != null) {
                Text(
                    label,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(4.dp)
                        .background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.extraSmall)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                )
            }
        }
    }
    if (open) {
        AttachmentViewer(
            label = about ?: name,
            contentType = file.content_type,
            fileName = attachmentFileName(file),
            preview = url,
            mintOriginal = original,
            choices = onLabel?.let { { PhaseChoices(phase, it) } },
            onDelete = onDelete,
            onClose = { open = false },
        )
    }
}

@Composable
private fun PhaseChoices(phase: String?, onLabel: (String?) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        WorkPhase.ALL.forEach { option ->
            ChoiceChip(
                label = WorkPhase.label(option, LocalAppLocale.current),
                chosen = phase == option,
                onClick = { onLabel(option.takeIf { it != phase }) },
            )
        }
    }
}

/** A video with a still stands between the photos. */
private val TaskAttachmentItem.isPicture: Boolean
    get() = kind == "image" || isVideoWithStill(content_type, has_preview)

private fun TaskAttachmentItem.summary() = AttachmentSummary(
    id = id,
    content_type = content_type ?: "application/octet-stream",
    size_bytes = size_bytes,
    file_name = file_name,
    has_preview = has_preview,
    quarantined_at = quarantined_at,
)
