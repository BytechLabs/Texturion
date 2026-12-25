package com.loonext.android.features.thread

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.relativeTime

/**
 * What happened in a conversation that nobody said (D241): who took it, closed
 * it, quoted it or got paid, newest first. It used to sit between the texts.
 *
 * Mirrors apps/web/src/components/thread/history.tsx.
 */
@Composable
internal fun ThreadHistory(
    controller: ThreadController,
    names: Map<String, String>,
    contactName: String,
    /** Every task of the conversation, to say which one a line is about. */
    tasks: List<TaskRow>,
    onOpenTask: ((taskId: String) -> Unit)?,
    onOpenMessage: (messageId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val locale = LocalAppLocale.current
    val rows = remember(controller.events) { whatHappened(controller.events) }
    val bodies = remember(controller.messages) { controller.messages.associate { it.id to it.body } }
    Column(modifier.fillMaxWidth().padding(bottom = 16.dp)) {
        Text(
            t("thread.whatHappened"),
            style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp).semantics { heading() },
        )
        if (rows.isEmpty()) {
            Text(
                t("thread.nothingHappened"),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            )
        }
        rows.forEach { event ->
            val target = eventTargetOf(event)
            val sentence = eventLine(event, names, contactName, locale, bodies::get)
            // A line about a task doesn't say which one, so the task's name leads it.
            val about = (target as? EventTarget.OpenTask)?.let { goes -> tasks.firstOrNull { it.task.id == goes.taskId }?.task?.title }
            val open: (() -> Unit)? = when (target) {
                is EventTarget.OpenTask -> onOpenTask?.let { openTask -> { openTask(target.taskId) } }
                is EventTarget.JumpToMessage -> ({ onOpenMessage(target.messageId) })
                null -> null
            }
            Column(
                Modifier
                    .fillMaxWidth()
                    .then(if (open == null) Modifier else Modifier.clickable(role = Role.Button, onClick = open))
                    .heightIn(min = 48.dp)
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.Center,
            ) {
                Text(about ?: sentence, style = MaterialTheme.typography.bodyMedium)
                Text(
                    listOfNotNull(sentence.takeIf { about != null }, relativeTime(event.created_at, style = TimestampFormat.Style.LONG))
                        .joinToString(", "),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        if (!controller.eventsExhausted) {
            SecondaryButton(
                onClick = controller::loadOlderEvents,
                modifier = Modifier.padding(horizontal = 16.dp),
                enabled = !controller.loadingEvents,
                compact = true,
            ) { Text(t(if (controller.loadingEvents) "activity.loadingMore" else "activity.showEarlier")) }
        }
    }
}
