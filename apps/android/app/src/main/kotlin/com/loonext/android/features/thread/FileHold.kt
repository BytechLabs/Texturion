package com.loonext.android.features.thread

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
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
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

/** A reported file somebody pressed, and what shows it again once it is released. */
class HeldFile(val id: String, val onReleased: () -> Unit)

/** Says why a file is on hold. Any photo, recording or file on the screen calls it. */
val LocalFileHold = staticCompositionLocalOf<(HeldFile) -> Unit> { {} }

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
    var held by remember { mutableStateOf<HeldFile?>(null) }
    CompositionLocalProvider(LocalFileHold provides { held = it }, content = content)
    held?.let { file -> FileOnHoldDialog(file, release, onDismiss = { held = null }) }
}

@Composable
private fun FileOnHoldDialog(file: HeldFile, release: (suspend (String) -> Unit)?, onDismiss: () -> Unit) {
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
                    release(file.id)
                    onDismiss()
                    file.onReleased()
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

/** Whether a file is on hold: reported before the list was read, or found out when it was opened. */
@Composable
fun rememberIsHeld(file: AttachmentSummary): MutableState<Boolean> =
    remember(file.id, file.quarantined_at) { mutableStateOf(file.quarantined_at != null) }

/** What stands in a reported photo's place. */
@Composable
fun HeldPhoto(id: String, name: String, modifier: Modifier = Modifier, onReleased: () -> Unit) {
    val show = LocalFileHold.current
    val onHold = t("thread.fileOnHold")
    Surface(
        onClick = { show(HeldFile(id, onReleased)) },
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = modifier.semantics {
            role = Role.Button
            contentDescription = "$name, $onHold"
        },
    ) {
        Column(
            Modifier.padding(4.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
        ) {
            HoldSign()
            Text(onHold, color = NoteAmber.ink(), style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
        }
    }
}

/** What stands in the place of any other reported file. */
@Composable
fun HeldFileRow(id: String, name: String, modifier: Modifier = Modifier, onReleased: () -> Unit) {
    val show = LocalFileHold.current
    Surface(
        onClick = { show(HeldFile(id, onReleased)) },
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = modifier.semantics { role = Role.Button },
    ) {
        Row(
            Modifier.heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 8.dp),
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
