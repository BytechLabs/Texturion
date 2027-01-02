package com.loonext.android.features.thread

import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.GppMaybe
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.features.compose.NoteAmber
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** The reported files of one screen. */
class FileHolds(val explain: (AttachmentSummary) -> Unit = {}) {
    private val found = mutableStateMapOf<String, Pair<String?, Boolean>>()

    /**
     * What this screen found out itself wins over what its list says, until the list says
     * something new: a tile that scrolls away and back starts from the list again.
     */
    fun isHeld(file: AttachmentSummary): Boolean =
        found[file.id]?.takeIf { (listed) -> listed == file.quarantined_at }?.second ?: (file.quarantined_at != null)

    fun set(file: AttachmentSummary, isHeld: Boolean) {
        found[file.id] = file.quarantined_at to isHeld
    }

    /** Somebody pressed a file and it turned out to be on hold. */
    fun setAndExplain(file: AttachmentSummary) {
        set(file, true)
        explain(file)
    }
}

val LocalFileHolds = staticCompositionLocalOf { FileHolds() }

/**
 * #317: a file hidden by number access answers not_found on purpose, so this code on a
 * file's link means that it was reported, and nothing else. Trying again won't open it.
 */
val Throwable.isFileOnHold: Boolean
    get() = (this as? ApiException)?.code == ApiErrorCode.FORBIDDEN

/** Around a screen that shows files. An owner or admin may decide that a reported one was fine (D102). */
@Composable
fun FileHoldHost(repo: MessagingRepository, companyId: String, me: Me, content: @Composable () -> Unit) {
    val role = me.memberships.firstOrNull { it.company_id == companyId }?.role
    val mayRelease = MemberRole.has(role, Capability.SETTINGS_MANAGE)
    FileHoldHost(if (mayRelease) ({ repo.releaseAttachment(companyId, it) }) else null, content)
}

@Composable
internal fun FileHoldHost(release: (suspend (String) -> Unit)?, content: @Composable () -> Unit) {
    var asked by remember { mutableStateOf<AttachmentSummary?>(null) }
    val holds = remember { FileHolds(explain = { asked = it }) }
    CompositionLocalProvider(LocalFileHolds provides holds, content = content)
    asked?.let { file ->
        FileOnHoldDialog(
            release = release?.let { { it(file.id) } },
            onReleased = { holds.set(file, false) },
            onDismiss = { asked = null },
        )
    }
}

@Composable
private fun FileOnHoldDialog(release: (suspend () -> Unit)?, onReleased: () -> Unit, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    var releasing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    if (release == null) {
        AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text(t("thread.fileOnHoldTitle")) },
            text = { Text(t("thread.fileOnHoldReason") + " " + t("thread.fileOnHoldWho")) },
            confirmButton = { SecondaryButton(onClick = onDismiss) { Text(t("common.close")) } },
        )
        return
    }
    ConfirmDialog(
        title = t("thread.fileOnHoldTitle"),
        body = t("thread.fileOnHoldReason"),
        confirmLabel = t("thread.releaseFile"),
        onConfirm = {
            releasing = true
            error = null
            scope.launch {
                try {
                    release()
                    onReleased()
                    onDismiss()
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                }
                releasing = false
            }
        },
        onDismiss = onDismiss,
        pending = releasing,
        error = error,
    )
}

/** What stands in a reported photo's place. */
@Composable
fun HeldPhoto(file: AttachmentSummary, name: String, modifier: Modifier = Modifier, onLongPress: (() -> Unit)? = null) {
    val onHold = t("thread.fileOnHold")
    Column(
        modifier.held(file, 14.dp, onLongPress).semantics { contentDescription = "$name, $onHold" }.padding(4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
    ) {
        HoldSign()
        Text(onHold, color = NoteAmber.ink(), style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
    }
}

/** What stands in the place of any other reported file. */
@Composable
fun HeldFileRow(file: AttachmentSummary, name: String, modifier: Modifier = Modifier, onLongPress: (() -> Unit)? = null) {
    Row(
        modifier.held(file, 12.dp, onLongPress).heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        HoldSign()
        Column {
            Text(name, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(t("thread.fileOnHold"), color = NoteAmber.ink(), style = MaterialTheme.typography.bodySmall)
        }
    }
}

/** Pressing says why. Holding opens the menu that the file itself would open. */
@Composable
private fun Modifier.held(file: AttachmentSummary, corner: Dp, onLongPress: (() -> Unit)?): Modifier {
    val holds = LocalFileHolds.current
    return clip(RoundedCornerShape(corner))
        .background(MaterialTheme.colorScheme.surfaceContainerHigh)
        .combinedClickable(role = Role.Button, onLongClick = onLongPress, onClick = { holds.explain(file) })
}

@Composable
private fun HoldSign() {
    Icon(
        Icons.Outlined.GppMaybe,
        contentDescription = null,
        tint = NoteAmber.ink(),
        modifier = Modifier.size(IconSize.Large),
    )
}
