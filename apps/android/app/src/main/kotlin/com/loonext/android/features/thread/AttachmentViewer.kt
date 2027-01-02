package com.loonext.android.features.thread

import android.content.Context
import android.net.Uri
import android.webkit.MimeTypeMap
import android.widget.MediaController
import android.widget.VideoView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.FileDownload
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.ZoomIn
import androidx.compose.material.icons.outlined.ZoomOut
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.Stable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.net.toUri
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.features.compose.MmsKind
import com.loonext.android.features.compose.mmsKindOf
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.SecondaryButton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URL
import javax.net.ssl.HttpsURLConnection

private val SAVE_FILE = RecordAction("save", "thread.saveAttachment", ActionGroup.ATTACHMENTS)
private val DELETE_FILE = RecordAction("delete", "thread.deleteFile", ActionGroup.DANGER, destructive = true)
private val REPORT_FILE = RecordAction("report", "thread.reportThisFile", ActionGroup.ATTACHMENTS)

private const val MAX_ZOOM = 4f
private const val ZOOM_STEP = 0.5f
private const val PHOTO_DECODE_EDGE = 4096

internal fun attachmentFileName(contentType: String): String {
    val extension = when (val mime = contentType.substringBefore(';').trim().lowercase()) {
        "text/vcard", "text/x-vcard" -> "vcf"
        "text/calendar" -> "ics"
        "audio/mp4" -> "m4a"
        "audio/3gpp", "video/3gpp" -> "3gp"
        else -> MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)
    }
    return if (extension == null) "attachment" else "attachment.$extension"
}

internal fun attachmentFileName(attachment: AttachmentSummary): String =
    attachment.file_name ?: attachmentFileName(attachment.content_type)

@Composable
internal fun AttachmentViewer(
    label: String,
    contentType: String,
    fileName: String = attachmentFileName(contentType),
    preview: String? = null,
    mintOriginal: suspend () -> String,
    /** What can be said about this file, pressed under it. */
    choices: (@Composable () -> Unit)? = null,
    /** Null for a file that can't be deleted. */
    onDelete: (() -> Unit)? = null,
    onClose: () -> Unit,
) {
    val video = mmsKindOf(contentType) == MmsKind.Video
    var attempt by remember { mutableIntStateOf(0) }
    var original by remember { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf(false) }
    var zoom by remember { mutableFloatStateOf(1f) }

    LaunchedEffect(attempt) {
        original = null
        failed = false
        try {
            original = mintOriginal()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            failed = true
        }
    }

    Dialog(
        onDismissRequest = onClose,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding()) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(label, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                    IconButton(onClick = onClose) {
                        Icon(
                            Icons.Outlined.Close,
                            contentDescription = t("common.close"),
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                }
                Box(
                    Modifier.weight(1f).fillMaxWidth().background(MaterialTheme.colorScheme.background),
                    contentAlignment = Alignment.Center,
                ) {
                    val source = original
                    if (video && source != null && !failed) {
                        key(source, attempt) { AttachmentVideo(source) { failed = true } }
                    } else if (!video && (preview != null || (source != null && !failed))) {
                        ZoomableAttachmentPhoto(
                            label = label,
                            preview = preview,
                            original = source?.takeUnless { failed },
                            zoom = zoom,
                            onZoom = { zoom = it },
                            onError = { failed = true },
                        )
                    } else if (!failed) {
                        if (preview == null) {
                            LoadingIndicator()
                        } else {
                            AsyncImage(preview, label, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
                            Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surface.copy(alpha = 0.9f)) {
                                LoadingIndicator(Modifier.padding(6.dp))
                            }
                        }
                    }
                    if (failed) {
                        Surface(
                            modifier = Modifier.align(Alignment.BottomCenter).padding(12.dp),
                            shape = MaterialTheme.shapes.medium,
                        ) {
                            SecondaryButton(onClick = { attempt++ }, compact = true) { Text(t("thread.mediaRetry")) }
                        }
                    }
                }
                choices?.let { Box(Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp)) { it() } }
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (!video) {
                        IconButton(enabled = zoom > 1f, onClick = { zoom = (zoom - ZOOM_STEP).coerceAtLeast(1f) }) {
                            Icon(
                                Icons.Outlined.ZoomOut,
                                contentDescription = t("thread.zoomOut"),
                                modifier = Modifier.size(IconSize.Default),
                            )
                        }
                        val reset = t("thread.resetZoom")
                        SecondaryButton(
                            enabled = zoom > 1f,
                            onClick = { zoom = 1f },
                            modifier = Modifier.semantics { contentDescription = reset },
                            compact = true,
                        ) {
                            Text("${(zoom * 100).toInt()}%")
                        }
                        IconButton(
                            enabled = (preview != null || (original != null && !failed)) && zoom < MAX_ZOOM,
                            onClick = { zoom = (zoom + ZOOM_STEP).coerceAtMost(MAX_ZOOM) },
                        ) {
                            Icon(
                                Icons.Outlined.ZoomIn,
                                contentDescription = t("thread.zoomIn"),
                                modifier = Modifier.size(IconSize.Default),
                            )
                        }
                    }
                    Spacer(Modifier.weight(1f))
                    if (onDelete != null) {
                        IconButton(
                            onClick = {
                                onClose()
                                onDelete()
                            },
                        ) {
                            Icon(
                                Icons.Outlined.Delete,
                                contentDescription = t("thread.deleteFile"),
                                modifier = Modifier.size(IconSize.Default),
                            )
                        }
                    }
                    AttachmentSaveButton(contentType, fileName, mintOriginal, withLabel = true)
                }
            }
        }
    }
}

@Composable
private fun ZoomableAttachmentPhoto(
    label: String,
    preview: String?,
    original: String?,
    zoom: Float,
    onZoom: (Float) -> Unit,
    onError: () -> Unit,
) {
    var pan by remember { mutableStateOf(Offset.Zero) }
    val context = LocalContext.current
    val zoomState by rememberUpdatedState(zoom)
    val request = remember(context, original) {
        original?.let { ImageRequest.Builder(context).data(it).size(PHOTO_DECODE_EDGE).build() }
    }
    var loaded by remember(original) { mutableStateOf(false) }

    Box(
        Modifier.fillMaxSize().clipToBounds().pointerInput(Unit) {
            detectTransformGestures { _, movement, scale, _ ->
                onZoom((zoomState * scale).coerceIn(1f, MAX_ZOOM))
                pan += movement
            }
        },
    ) {
        val imageModifier = Modifier.fillMaxSize().graphicsLayer {
            val limitX = size.width * (zoom - 1f) / 2
            val limitY = size.height * (zoom - 1f) / 2
            translationX = pan.x.coerceIn(-limitX, limitX)
            translationY = pan.y.coerceIn(-limitY, limitY)
            scaleX = zoom
            scaleY = zoom
        }
        if (!loaded && preview != null) {
            AsyncImage(preview, label, imageModifier, contentScale = ContentScale.Fit)
        }
        if (request != null) {
            AsyncImage(
                request,
                if (loaded || preview == null) label else null,
                imageModifier,
                contentScale = ContentScale.Fit,
                onSuccess = { loaded = true },
                onError = { onError() },
            )
        }
    }
    LaunchedEffect(zoom) { if (zoom == 1f) pan = Offset.Zero }
}

@Composable
private fun AttachmentVideo(source: String, onError: () -> Unit) {
    AndroidView(
        factory = { context ->
            VideoView(context).apply {
                val controls = MediaController(context)
                setMediaController(controls)
                // Opening it was the press on play.
                setOnPreparedListener {
                    it.start()
                    controls.show()
                }
                setOnErrorListener { _, _, _ ->
                    onError()
                    true
                }
                setVideoURI(source.toUri())
            }
        },
        modifier = Modifier.fillMaxSize(),
        onRelease = { it.stopPlayback() },
    )
}

/** Saves one file to the phone, wherever the person says. */
@Stable
internal class AttachmentSaver {
    var saving by mutableStateOf(false)
    var failed by mutableStateOf(false)
    var save: () -> Unit = {}
}

@Composable
internal fun rememberAttachmentSaver(
    contentType: String,
    fileName: String,
    mintOriginal: suspend () -> String,
): AttachmentSaver {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val saver = remember { AttachmentSaver() }
    val launch = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument(contentType.substringBefore(';').ifBlank { "application/octet-stream" }),
    ) { destination ->
        if (destination == null) return@rememberLauncherForActivityResult
        saver.saving = true
        saver.failed = false
        scope.launch {
            try {
                saveAttachment(context, mintOriginal(), destination)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                saver.failed = true
            } finally {
                saver.saving = false
            }
        }
    }
    saver.save = {
        try {
            launch.launch(fileName)
        } catch (_: Exception) {
            saver.failed = true
        }
    }
    return saver
}

/** Save in words: "Save", "Saving…", or that it didn't work and to try again. */
@Composable
internal fun SaveInWords(saver: AttachmentSaver) {
    SecondaryButton(onClick = saver.save, enabled = !saver.saving, compact = true) {
        Text(
            t(
                when {
                    saver.saving -> "thread.savingAttachment"
                    saver.failed -> "thread.mediaSaveFailed"
                    else -> "thread.saveAttachment"
                },
            ),
        )
    }
}

/** What can be done to a file that isn't there to press: save it, and delete or report it. */
@Composable
internal fun AttachmentMenu(
    saver: AttachmentSaver,
    expanded: Boolean,
    onDismiss: () -> Unit,
    onDelete: (() -> Unit)? = null,
    onReport: (() -> Unit)? = null,
    /** False while the file is on hold: nobody can open it, so nobody can save it. */
    offersSave: Boolean = true,
) {
    RecordMenu(
        expanded = expanded,
        onDismiss = onDismiss,
        actions = listOfNotNull(
            SAVE_FILE.takeIf { offersSave },
            DELETE_FILE.takeIf { onDelete != null },
            REPORT_FILE.takeIf { onReport != null },
        ),
        onSelect = { actionId, _ ->
            when (actionId) {
                DELETE_FILE.id -> onDelete?.invoke()
                REPORT_FILE.id -> onReport?.invoke()
                else -> saver.save()
            }
        },
    )
}

@Composable
internal fun AttachmentSaveButton(
    contentType: String,
    fileName: String = attachmentFileName(contentType),
    mintOriginal: suspend () -> String,
    withLabel: Boolean = false,
    /** Puts save in a menu with delete. */
    onDelete: (() -> Unit)? = null,
) {
    val saver = rememberAttachmentSaver(contentType, fileName, mintOriginal)
    if (withLabel || saver.failed) {
        SaveInWords(saver)
    } else if (onDelete != null) {
        var menuOpen by remember { mutableStateOf(false) }
        Box {
            IconButton(onClick = { menuOpen = true }, enabled = !saver.saving) {
                Icon(
                    Icons.Outlined.MoreHoriz,
                    contentDescription = t("thread.fileActions", "name" to fileName),
                    modifier = Modifier.size(IconSize.Default),
                )
            }
            AttachmentMenu(saver, menuOpen, onDismiss = { menuOpen = false }, onDelete = onDelete)
        }
    } else {
        IconButton(onClick = saver.save, enabled = !saver.saving) {
            Icon(
                Icons.Outlined.FileDownload,
                contentDescription = t("thread.saveAttachment"),
                modifier = Modifier.size(IconSize.Large),
            )
        }
    }
}

private suspend fun saveAttachment(context: Context, source: String, destination: Uri) =
    withContext(Dispatchers.IO) {
        val connection = URL(source).openConnection() as HttpsURLConnection
        try {
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            connection.inputStream.use { input ->
                checkNotNull(context.contentResolver.openOutputStream(destination, "wt")).use { output ->
                    input.copyTo(output)
                }
            }
        } finally {
            connection.disconnect()
        }
    }
