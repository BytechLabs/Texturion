package com.loonext.android.features.thread

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Asks before deleting a file, since a deleted file can't be put back. */
@Composable
internal fun DeleteFileDialog(
    file: AttachmentSummary,
    delete: suspend (fileId: String) -> Unit,
    onDeleted: () -> Unit,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    var deleting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    ConfirmDialog(
        title = t("thread.deleteFileTitle"),
        body = file.file_name?.let { t("thread.deleteFileNamedBody", "name" to it) } ?: t("thread.deleteFileBody"),
        confirmLabel = t("thread.deleteFile"),
        onConfirm = {
            haptics.reject()
            deleting = true
            error = null
            scope.launch {
                try {
                    delete(file.id)
                    onDeleted()
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    deleting = false
                }
            }
        },
        onDismiss = onDismiss,
        destructive = true,
        pending = deleting,
        error = error,
    )
}
