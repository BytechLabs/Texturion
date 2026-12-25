package com.loonext.android.features.onboarding

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Inbox
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.StickyNote2
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.JoiningNote
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import kotlinx.coroutines.launch

/**
 * The one screen somebody new to a crew sees, once: what whoever added them
 * wrote, three things that differ from texting off their own phone, and the
 * offer to turn on notifications (D208). The website and the iPhone show the same.
 *
 * @param oriented the server's answer for this membership, or null while it loads.
 */
@Composable
fun MemberOrientation(
    graph: AppGraph,
    companyId: String,
    workspace: String,
    role: String?,
    oriented: Boolean?,
    onFinished: () -> Unit,
) {
    if (!shouldShowOrientation(role, oriented)) return

    val ask = rememberNotificationAsk()

    // Null until it is read. A note that can't be read counts as no note.
    var joining by remember(companyId) { mutableStateOf<JoiningNote?>(null) }
    LaunchedEffect(companyId) {
        joining = runCatching { graph.meRepo.joiningNote(companyId) }.getOrDefault(JoiningNote())
    }
    // Waited for, so the note doesn't push the words down while somebody reads them.
    val joiningNote = joining ?: return

    fun finish() {
        // Closed before it is saved: a failed save only shows this once more.
        onFinished()
        // This is gone from the screen before the request ends, so it can't own it.
        graph.appScope.launch { runCatching { graph.meRepo.markOriented(companyId) } }
    }

    AlertDialog(
        onDismissRequest = { finish() },
        title = {
            Text(t("shell.orientationTitle", "workspace" to workspace), Modifier.semantics { heading() })
        },
        text = {
            // A note can be 500 characters, and the buttons have to stay in reach.
            Column(
                Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                joiningNoteToShow(joiningNote.note)?.let { Quote(it, joiningNote.from) }
                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Fact(Icons.Outlined.Inbox, t("shell.orientationInbox"))
                    Fact(Icons.Outlined.Phone, t("shell.orientationNumber"))
                    Fact(Icons.Outlined.StickyNote2, t("shell.orientationNotes"))
                    if (ask.askable) Fact(Icons.Outlined.Notifications, t("shell.orientationNotifications"))
                }
            }
        },
        confirmButton = {
            Button(onClick = { ask.ask(); finish() }) {
                Text(t(if (ask.askable) "shell.notificationsTurnOn" else "shell.orientationStartWorking"))
            }
        },
        dismissButton = if (ask.askable) {
            {
                SecondaryButton(onClick = { ask.decline(); finish() }) {
                    Text(t("shell.notificationsNotNow"))
                }
            }
        } else {
            null
        },
    )
}

@Composable
private fun Fact(icon: ImageVector, text: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(
            icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            // Level with the first line of text.
            modifier = Modifier.padding(top = 3.dp).size(IconSize.Default),
        )
        Text(text, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
    }
}

@Composable
private fun Quote(note: String, from: String?) {
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(
            joiningNoteAttribution(from, LocalAppLocale.current),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            "“$note”",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurface,
        )
    }
}

/**
 * Signed the way the invite email signs the same note. The name can be missing
 * while the note isn't.
 */
fun joiningNoteAttribution(from: String?, locale: String = MessageLocale.EN): String {
    val name = from?.trim()
    return if (name.isNullOrEmpty()) {
        AppStrings.translate(locale, "shell.orientationTheySaid")
    } else {
        AppStrings.translate(locale, "shell.orientationSays", mapOf("name" to name))
    }
}
