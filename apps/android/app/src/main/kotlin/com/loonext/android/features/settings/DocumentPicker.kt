package com.loonext.android.features.settings

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import com.loonext.android.core.i18n.t
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val MEGABYTE = 1024L * 1024

/** What each upload route takes. [refusalKey] is what the picker says about any other file. */
enum class DocumentRules(
    internal val mimeTypes: List<String>,
    internal val maxBytes: Long,
    internal val refusalKey: String,
) {
    Transfer(
        listOf("application/pdf", "image/png", "image/jpeg"),
        10 * MEGABYTE,
        "settings.docWrongKind",
    ),

    /** The carrier takes nothing else for adding texting to a landline. */
    Landline(listOf("application/pdf"), 5 * MEGABYTE, "settings.docNotPdf"),
}

/** Launches the system document picker for one multipart field at a time. */
class DocumentPickerState internal constructor(private val launch: (String) -> Unit) {
    /** Open the picker; the chosen file becomes the part named [fieldName]. */
    fun pick(fieldName: String) = launch(fieldName)
}

/**
 * A document picker for the LOA / carrier-invoice / bill upload routes. The
 * server enforces the same [accepts]; bytes are read off the main thread.
 */
@Composable
fun rememberDocumentPicker(
    accepts: DocumentRules,
    onPicked: (DocumentUpload) -> Unit,
    onError: (String) -> Unit,
): DocumentPickerState {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var pendingField by remember { mutableStateOf<String?>(null) }
    // Both refusals are written from the launcher's callback, which runs long
    // after this composition ended, so they are read HERE and closed over — the
    // `MfaGate` pattern. `t()` is a composable read and neither of these is.
    val wrongKind = t(accepts.refusalKey)
    val unreadable = t("settings.docUnreadable")

    val launcher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri ->
        val field = pendingField
        pendingField = null
        if (field == null || uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            try {
                val upload = withContext(Dispatchers.IO) { readDocument(context, uri, field, accepts) }
                if (upload == null) {
                    onError(wrongKind)
                } else {
                    onPicked(upload)
                }
            } catch (_: Exception) {
                onError(unreadable)
            }
        }
    }

    return remember {
        DocumentPickerState { field ->
            pendingField = field
            launcher.launch(accepts.mimeTypes.toTypedArray())
        }
    }
}

private fun readDocument(
    context: Context,
    uri: Uri,
    fieldName: String,
    accepts: DocumentRules,
): DocumentUpload? {
    val resolver = context.contentResolver
    val mime = resolver.getType(uri) ?: return null
    if (mime !in accepts.mimeTypes) return null

    var displayName: String? = null
    var size: Long? = null
    resolver.query(uri, null, null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
            val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (nameIndex >= 0) displayName = cursor.getString(nameIndex)
            val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
            if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) size = cursor.getLong(sizeIndex)
        }
    }
    if ((size ?: 0L) > accepts.maxBytes) return null

    val bytes = resolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
    if (bytes.size > accepts.maxBytes) return null

    val fallbackExtension = when (mime) {
        "application/pdf" -> "pdf"
        "image/png" -> "png"
        else -> "jpg"
    }
    return DocumentUpload(
        fieldName = fieldName,
        fileName = displayName?.takeIf { it.isNotBlank() } ?: "$fieldName.$fallbackExtension",
        mimeType = mime,
        bytes = bytes,
    )
}
