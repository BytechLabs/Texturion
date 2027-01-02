package com.loonext.android.features.compose

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material.icons.outlined.Videocam
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.FileProvider
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.DropdownMenu
import java.io.File
import java.io.IOException
import java.util.UUID

private const val CAPTURES_DIRECTORY = "camera-captures"
private const val CAPTURE_MAX_AGE_MS = 86_400_000L
private const val MAX_LIBRARY_SELECTION = 10

class CameraFileProvider : FileProvider()

internal class AttachmentPicker(
    val takePhoto: () -> Unit,
    /** Null where a video can't go: a text to a customer. */
    val recordVideo: (() -> Unit)?,
    val pickPhotos: () -> Unit,
    val pickFiles: () -> Unit,
)

@Composable
internal fun rememberAttachmentPicker(
    mimeTypes: Array<String>,
    onCameraError: () -> Unit,
    /** A note takes videos too (D343). */
    forNote: Boolean = false,
    onPick: (List<Uri>) -> Unit,
): AttachmentPicker {
    val context = LocalContext.current
    var pendingPhoto by rememberSaveable { mutableStateOf<String?>(null) }
    val pictures = rememberLauncherForActivityResult(
        ActivityResultContracts.PickMultipleVisualMedia(MAX_LIBRARY_SELECTION),
        onResult = onPick,
    )
    val documents = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments(),
        onResult = onPick,
    )
    val onCaptured = { saved: Boolean ->
        val photo = pendingPhoto?.let { File(capturesDirectory(context), it) }
        pendingPhoto = null
        if (photo != null) {
            if (saved && photo.length() > 0) {
                onPick(listOf(captureUri(context, photo)))
            } else {
                photo.delete()
                if (saved) onCameraError()
            }
        }
    }
    val camera = rememberLauncherForActivityResult(TakePhoto(), onCaptured)
    val videoCamera = rememberLauncherForActivityResult(RecordVideo(), onCaptured)

    fun capture(name: String, with: ActivityResultLauncher<Uri>) {
        if (pendingPhoto != null) return
        val photo = newCapture(context, name)
        if (photo == null) {
            onCameraError()
            return
        }
        pendingPhoto = photo.relativeTo(capturesDirectory(context)).path
        try {
            with.launch(captureUri(context, photo))
        } catch (_: ActivityNotFoundException) {
            photo.delete()
            pendingPhoto = null
            onCameraError()
        }
    }
    return AttachmentPicker(
        takePhoto = { capture("photo.jpg", camera) },
        recordVideo = { capture("video.mp4", videoCamera) }.takeIf { forNote },
        pickPhotos = { pictures.launch(PickVisualMediaRequest(if (forNote) PickVisualMedia.ImageAndVideo else PickVisualMedia.ImageOnly)) },
        pickFiles = { documents.launch(mimeTypes) },
    )
}

@Composable
internal fun AttachmentMenu(
    picker: AttachmentPicker,
    enabled: Boolean,
    expanded: Boolean,
    dismiss: () -> Unit,
    additionalActions: @Composable ColumnScope.() -> Unit = {},
) {
    DropdownMenu(expanded = expanded, onDismissRequest = dismiss) {
        MenuItem("thread.takePhoto", Icons.Outlined.PhotoCamera, enabled) {
            dismiss()
            picker.takePhoto()
        }
        picker.recordVideo?.let { record ->
            MenuItem("thread.recordVideo", Icons.Outlined.Videocam, enabled) {
                dismiss()
                record()
            }
        }
        val library = if (picker.recordVideo == null) "thread.photoLibrary" else "thread.photosAndVideos"
        MenuItem(library, Icons.Outlined.PhotoLibrary, enabled) {
            dismiss()
            picker.pickPhotos()
        }
        MenuItem("thread.attachFiles", Icons.Outlined.AttachFile, enabled) {
            dismiss()
            picker.pickFiles()
        }
        additionalActions()
    }
}

@Composable
private fun MenuItem(labelKey: String, icon: ImageVector, enabled: Boolean, onClick: () -> Unit) = DropdownMenuItem(
    text = { Text(t(labelKey)) },
    leadingIcon = { Icon(icon, contentDescription = null) },
    enabled = enabled,
    onClick = onClick,
)

private class TakePhoto : ActivityResultContracts.TakePicture() {
    override fun createIntent(context: Context, input: Uri): Intent =
        super.createIntent(context, input).addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
        )
}

private class RecordVideo : ActivityResultContracts.CaptureVideo() {
    override fun createIntent(context: Context, input: Uri): Intent =
        super.createIntent(context, input)
            .putExtra(MediaStore.EXTRA_DURATION_LIMIT, MAX_RECORDED_VIDEO_SECONDS)
            .putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
}

/**
 * An empty file for the camera to fill, in a folder of its own, so a note shows a name without
 * a code in it. What was left behind a day ago goes.
 */
internal fun newCapture(context: Context, name: String): File? {
    val directory = capturesDirectory(context)
    val expiredAt = System.currentTimeMillis() - CAPTURE_MAX_AGE_MS
    directory.listFiles()?.filter { it.lastModified() < expiredAt }?.forEach { it.deleteRecursively() }
    val folder = File(directory, UUID.randomUUID().toString())
    val file = File(folder, name)
    return try {
        file.takeIf { folder.mkdirs() && it.createNewFile() }
    } catch (_: IOException) {
        null
    }
}

private fun capturesDirectory(context: Context): File = File(context.cacheDir, CAPTURES_DIRECTORY)

private fun capturesAuthority(context: Context) = "${context.packageName}.camera"

internal fun captureUri(context: Context, file: File): Uri =
    FileProvider.getUriForFile(context, capturesAuthority(context), file)

/** Deletes what our camera button made, once a smaller copy takes its place. Anything else stays. */
internal fun discardCapture(context: Context, uri: Uri) {
    if (uri.authority != capturesAuthority(context)) return
    val folder = uri.pathSegments.dropLast(1).lastOrNull() ?: return
    if (runCatching { UUID.fromString(folder) }.isSuccess) File(capturesDirectory(context), folder).deleteRecursively()
}

/** Nothing filmed or photographed stays on a phone that signed out. */
internal fun discardAllCaptures(context: Context) {
    capturesDirectory(context).deleteRecursively()
}
