package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AddTask
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ConversationEvent
import com.loonext.android.core.model.TaskContact
import com.loonext.android.core.model.TaskSourceCall
import com.loonext.android.core.model.VoicemailTaskDraft
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.formatPhone
import kotlinx.serialization.json.JsonPrimitive

/** Who rang, for a task promoted from a call: name, else number, else unknown. */
fun taskCallerName(call: TaskSourceCall, locale: String?): String =
    call.caller_name?.takeIf { it.isNotBlank() }
        ?: call.caller_e164?.takeIf { it.isNotBlank() }?.let { formatPhone(it) }
        ?: AppStrings.translate(locale, "contactsTasks.callUnknownCaller")

/** Who a task is for: their name, else their number. Null when it is for nobody. */
fun taskCustomerName(contact: TaskContact?, call: TaskSourceCall?, locale: String?): String? =
    listOf(contact?.name, call?.caller_name).firstOrNull { !it.isNullOrBlank() }
        ?: contact?.phone_e164?.takeIf { it.isNotBlank() }?.let { formatPhone(it) }
        ?: call?.let { taskCallerName(it, locale) }

/**
 * The carrier session id of a timeline line that narrates an ANSWERED call, else
 * null. A voicemail or transfer line carries a `kind`, and an outbound or missed
 * call is not one a task can come from: the server refuses anything but an
 * answered call. Mirrors the web's system-line.tsx.
 */
fun answeredCallSessionOf(event: ConversationEvent): String? {
    if (event.type != "call_completed") return null
    fun text(key: String): String? =
        (event.payload[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
    if (text("outcome") != "answered") return null
    if (event.payload.containsKey("kind")) return null
    return text("call_session_id")?.takeIf { it.isNotBlank() }
}

/**
 * "Make a task" on an answered call or a voicemail. A line in a conversation knows only
 * the call's [sessionId].
 */
@Composable
fun CallTaskButton(
    graph: AppGraph,
    companyId: String,
    conversationId: String,
    callerName: String,
    modifier: Modifier = Modifier,
    callId: String? = null,
    sessionId: String? = null,
    voicemailDraft: VoicemailTaskDraft? = null,
    onOpenTask: ((taskId: String) -> Unit)? = null,
    /** With words where it stands on its own, and only its icon at the end of a line. */
    withWords: Boolean = false,
) {
    var open by remember(callId, sessionId) { mutableStateOf(false) }
    if (withWords) {
        SecondaryButton(onClick = { open = true }, modifier = modifier, compact = true) { Text(t("recordMenu.makeTask")) }
    } else {
        IconButton(onClick = { open = true }, modifier = modifier.size(48.dp)) {
            Icon(
                Icons.Outlined.AddTask,
                contentDescription = t("thread.makeTaskFromCall"),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
    }
    if (open) {
        CallTaskSheet(
            graph = graph,
            companyId = companyId,
            conversationId = conversationId,
            callerName = callerName,
            callId = callId,
            sessionId = sessionId,
            voicemailDraft = voicemailDraft,
            onOpenTask = onOpenTask,
            onDismiss = { open = false },
        )
    }
}

/** The new task a call starts, filled in from what was said. */
@Composable
internal fun CallTaskSheet(
    graph: AppGraph,
    companyId: String,
    conversationId: String,
    callerName: String,
    onDismiss: () -> Unit,
    callId: String? = null,
    sessionId: String? = null,
    voicemailDraft: VoicemailTaskDraft? = null,
    onOpenTask: ((taskId: String) -> Unit)? = null,
) {
    val locale = LocalAppLocale.current
    NewTaskSheet(
        graph = graph,
        companyId = companyId,
        start = remember { newTaskFromCall(callerName, conversationId, callId, sessionId, voicemailDraft, locale) },
        onDismiss = onDismiss,
        onOpenTask = onOpenTask,
    )
}
