package com.loonext.android.features.tasks

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowOutward
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.features.calls.formatCallDuration
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText

/** The text or call a task was made from, quoted. Pressing it opens where it came from. */
@Composable
internal fun TaskSourceBlock(
    task: TaskDetail,
    modifier: Modifier = Modifier,
    onOpenConversation: ((conversationId: String, messageId: String?) -> Unit)? = null,
    onOpenCall: ((sessionId: String) -> Unit)? = null,
    voicemailPlayer: @Composable (sessionId: String) -> Unit = {},
) {
    val message = task.source_message
    val call = task.source_call
    if (message == null && call == null) return
    val locale = LocalAppLocale.current
    val link = taskSourceLink(
        conversationId = task.conversation_id,
        messageId = task.message_id,
        source = task.source,
        call = call,
        sourceMessageDirection = message?.direction,
        contactName = task.contact?.name,
        locale = locale,
    )
    val session = link?.callSessionId
    val open: (() -> Unit)? = when {
        link == null -> null
        session != null && onOpenCall != null -> { { onOpenCall(session) } }
        else -> onOpenConversation?.let { { it(link.conversationId, link.messageId) } }
    }
    // "From a text" alone when the name already says what they wrote.
    val words = message?.body?.takeIf { body -> link == null || remember(body, task.title) { textSaysMore(body, task.title) } }
    val boxed = words != null || call != null
    Column(
        modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.medium)
            .then(if (boxed) Modifier.background(MaterialTheme.colorScheme.surfaceContainerHigh) else Modifier)
            .then(if (open == null) Modifier else Modifier.clickable(role = Role.Button, onClick = open))
            .padding(horizontal = if (boxed) 12.dp else 0.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        val quiet = MaterialTheme.colorScheme.onSurfaceVariant
        if (link != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    link.label,
                    style = MaterialTheme.typography.bodySmall,
                    color = quiet,
                    modifier = Modifier.weight(1f, fill = false),
                )
                if (open != null) Icon(Icons.Outlined.ArrowOutward, null, Modifier.size(IconSize.Small), tint = quiet)
            }
        }
        if (words != null) {
            Text(
                words.ifBlank { t("contactsTasks.aPhoto") },
                style = MaterialTheme.typography.bodyMedium,
            )
        }
        if (call != null) {
            val meta = timedText { time ->
                val talked = call.forward_seconds.takeIf { it > 0 }
                    ?.let { t("contactsTasks.callTalkTime", "duration" to formatCallDuration(it, locale)) }
                listOfNotNull(time(call.started_at), talked).joinToString(", ")
            }
            Text(
                meta.visible,
                style = MaterialTheme.typography.bodySmall,
                color = quiet,
                modifier = Modifier.spokenAs(meta),
            )
            if (call.has_voicemail) voicemailPlayer(call.call_session_id)
        }
    }
}
