package com.loonext.android.features.thread

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.announcesChanges

/** The newest words of a note this phone has kept, and what it is waiting for (D226). */
data class WaitingNote(
    val localId: String,
    /** Empty once the words are saved and only files are left. */
    val body: String,
    val fileCount: Int,
    /** It was tried and nobody answered, so it goes by itself when there is a signal. */
    val noSignal: Boolean,
    val refusal: String?,
) {
    /** Asking again can help the words. A file that was turned down is turned down again. */
    val canTryAgain: Boolean get() = body.isNotBlank()
}

internal fun QueuedSend.asWaitingNote() = WaitingNote(
    localId = localId,
    body = if (savedNoteId == null) body else "",
    fileCount = media.size,
    noSignal = lastError != null,
    refusal = lastError.takeIf { blocked },
)

/** One that only waits needs nobody, so it says so and offers nothing. One that was refused asks. */
@Composable
internal fun WaitingNoteText(
    note: WaitingNote,
    onRetry: () -> Unit,
    onDelete: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var deleting by rememberSaveable(note.localId) { mutableStateOf(false) }
    Column(modifier.widthIn(max = 340.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (note.body.isNotBlank()) Text(note.body, style = MaterialTheme.typography.bodyMedium)
        if (note.fileCount > 0) {
            Text(
                if (note.fileCount == 1) t("thread.oneAttachment")
                else t("thread.manyAttachments", "count" to note.fileCount.toString()),
                style = MaterialTheme.typography.bodySmall,
            )
        }
        val color = if (note.refusal != null) MaterialTheme.colorScheme.error
        else MaterialTheme.colorScheme.onSurfaceVariant
        Row(
            Modifier.announcesChanges(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (note.refusal != null || note.noSignal) {
                Icon(
                    if (note.refusal != null) Icons.Outlined.ErrorOutline else Icons.Outlined.WifiOff,
                    contentDescription = null,
                    tint = color,
                    modifier = Modifier.size(IconSize.Small),
                )
            }
            Text(
                note.refusal ?: if (note.noSignal) t("thread.noteWaiting") else t("common.saving"),
                style = MaterialTheme.typography.bodySmall,
                color = color,
            )
        }
        if (note.refusal != null) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (note.canTryAgain) SecondaryButton(onClick = onRetry, compact = true) { Text(t("common.retry")) }
                SecondaryButton(onClick = { deleting = true }, compact = true) { Text(t("common.delete")) }
            }
        }
    }
    if (deleting) {
        ConfirmDialog(
            title = t(if (note.canTryAgain) "thread.deleteNoteTitle" else "thread.deleteFileTitle"),
            body = t("thread.deleteNoteBody"),
            confirmLabel = t("common.delete"),
            onConfirm = {
                deleting = false
                onDelete()
            },
            onDismiss = { deleting = false },
            destructive = true,
            dismissLabel = t("thread.keepIt"),
        )
    }
}
