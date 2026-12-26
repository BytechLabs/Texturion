package com.loonext.android.features.thread

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.PhoneCallback
import androidx.compose.material.icons.outlined.PhoneForwarded
import androidx.compose.material.icons.outlined.PhoneMissed
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ConversationEvent
import com.loonext.android.features.calls.CallsRepository
import com.loonext.android.features.calls.VoicemailIntakeSummary
import com.loonext.android.features.calls.VoicemailPlayerRow
import com.loonext.android.features.calls.missedInk
import com.loonext.android.features.tasks.CallTaskSheet
import com.loonext.android.features.tasks.answeredCallSessionOf
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LineAction

/**
 * A call, where it happened (D245): one line that opens the call's own page, or
 * a voicemail on the customer's side, since it is something they said. Holding
 * either makes a task from it. The other thing drawn here is a file of theirs
 * that could not be kept, said in one quiet line.
 *
 * Mirrors apps/web/src/components/thread/call-line.tsx.
 */
@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
internal fun CallLine(
    graph: AppGraph,
    companyId: String,
    event: ConversationEvent,
    /** When it was, unless what is above already says so. */
    time: String?,
    names: Map<String, String>,
    contactName: String,
    onOpenCall: ((sessionId: String) -> Unit)?,
    onOpenTask: ((taskId: String) -> Unit)?,
) {
    val sentence = eventLine(event, names, contactName, LocalAppLocale.current)
    val sessionId = event.payloadString("call_session_id")
    if (event.type != "call_completed" || sessionId == null) {
        Text(
            sentence,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 8.dp),
        )
        return
    }

    val answered = answeredCallSessionOf(event)
    val canMakeTask = answered != null || event.voicemail_task != null
    var menuOpen by remember(event.id) { mutableStateOf(false) }
    var makingTask by remember(event.id) { mutableStateOf(false) }
    val open = { onOpenCall?.invoke(sessionId) ?: Unit }
    val hold: (() -> Unit)? = if (canMakeTask) ({ menuOpen = true }) else null

    Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
        if (event.payloadString("kind") == "voicemail") {
            Column(
                Modifier
                    .align(Alignment.CenterStart)
                    .padding(end = OTHER_SIDE)
                    .fillMaxWidth()
                    .clip(INBOUND_SHAPE)
                    .background(bubbleInColor())
                    .combinedClickable(onLongClick = hold, onClick = open)
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        t("thread.sysLeftVoicemail"),
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Icon(
                        Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                        contentDescription = null,
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
                val words = voicemailTranscriptOf(event)
                words?.let { Text(it, style = MaterialTheme.typography.bodyLarge) }
                VoicemailIntakeSummary(event.voicemail_intake)
                VoicemailPlayerRow(
                    repo = remember(graph) { CallsRepository(graph.api) },
                    companyId = companyId,
                    sessionId = sessionId,
                    seconds = event.payloadInt("voicemail_seconds") ?: 0,
                    // Only one written before its words were kept still has to ask for them.
                    transcriptShown = words != null,
                    onRowTap = open,
                )
            }
        } else {
            val ours = event.payloadString("direction") == "outbound"
            val missed = !ours && event.payloadString("outcome") == "missed"
            Row(
                Modifier
                    .align(if (ours) Alignment.CenterEnd else Alignment.CenterStart)
                    .clip(RoundedCornerShape(18.dp))
                    .background(MaterialTheme.colorScheme.surface)
                    .combinedClickable(role = Role.Button, onLongClick = hold, onClick = open)
                    .heightIn(min = 48.dp)
                    .padding(horizontal = 14.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    when {
                        ours -> Icons.Outlined.PhoneForwarded
                        missed -> Icons.Outlined.PhoneMissed
                        else -> Icons.Outlined.PhoneCallback
                    },
                    contentDescription = null,
                    tint = if (missed) missedInk() else LocalContentColor.current,
                    modifier = Modifier.size(IconSize.Default),
                )
                FlowRow(Modifier.weight(1f, fill = false), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(sentence, style = MaterialTheme.typography.bodySmall)
                    time?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        ActionMenu(menuOpen, { menuOpen = false }, listOf(LineAction(t("thread.makeTaskFromCall")) { makingTask = true }))
    }
    if (makingTask) {
        CallTaskSheet(
            graph = graph,
            companyId = companyId,
            conversationId = event.conversation_id,
            callerName = contactName,
            sessionId = answered,
            voicemailDraft = event.voicemail_task,
            onOpenTask = onOpenTask,
            onDismiss = { makingTask = false },
        )
    }
}
