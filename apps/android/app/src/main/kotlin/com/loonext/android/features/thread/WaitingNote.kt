package com.loonext.android.features.thread

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.ConfirmDialog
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
)

internal fun QueuedSend.asWaitingNote() = WaitingNote(
    localId = localId,
    body = if (savedNoteId == null) body else "",
    fileCount = media.size,
    noSignal = lastError != null,
    refusal = lastError.takeIf { blocked },
)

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
        Text(
            note.refusal ?: if (note.noSignal) t("thread.noteWaiting") else t("common.saving"),
            style = MaterialTheme.typography.bodySmall,
            color = if (note.refusal != null) MaterialTheme.colorScheme.error
            else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.announcesChanges(),
        )
        if (note.refusal != null || note.noSignal) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryButton(onClick = onRetry, compact = true) { Text(t("common.retry")) }
                SecondaryButton(onClick = { deleting = true }, compact = true) { Text(t("common.delete")) }
            }
        }
    }
    if (deleting) {
        ConfirmDialog(
            title = t("thread.deleteNoteTitle"),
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
