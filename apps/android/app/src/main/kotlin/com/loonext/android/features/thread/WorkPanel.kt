package com.loonext.android.features.thread

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ConversationDetail
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.doneToggleAllowed
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.relativeTime
import com.loonext.android.ui.common.spokenTimeOf

/** Their number when the name isn't it, their address and what is worth knowing about them. */
internal fun whoLines(detail: ConversationDetail, contact: Contact?): List<String> {
    val name = contact?.name ?: detail.contact.name
    return listOfNotNull(
        name?.let { formatPhone(detail.contact_phone_e164 ?: detail.contact.phone_e164) },
        contact?.address ?: detail.contact.address,
        contact?.notes ?: detail.contact.notes,
    ).filter { it.isNotBlank() }
}

/**
 * Everything about a customer that isn't a text (D245): the money and the
 * tasks, under who they are, then the ways to the rest, their notes first. The
 * name and the line under it both open it. What that line leads with carries the same
 * colour here.
 *
 * Mirrors apps/web/src/components/thread/work-panel.tsx.
 */
@Composable
internal fun WorkPanel(
    /** Their number, address and what is worth knowing about them: what there is of it. */
    who: List<String>,
    work: ThreadWork,
    money: ThreadMoney,
    names: Map<String, String>,
    canWrite: Boolean,
    hasFiles: Boolean,
    onRetryTasks: () -> Unit,
    onTaskDone: (Task) -> Unit,
    onNewTask: () -> Unit,
    onOpenTask: ((taskId: String) -> Unit)?,
    onOpenNote: (noteId: String) -> Unit,
    onOpenGallery: () -> Unit,
    onOpenHistory: () -> Unit,
    onOpenDetails: () -> Unit,
    modifier: Modifier = Modifier,
) {
    // What can wait is an ordinary row here.
    val lead = work.lead?.takeUnless { it.quiet }
    fun toneOf(id: String) = lead?.takeIf { it.id == id }?.tone

    Column(modifier.fillMaxWidth()) {
        MoreRow(who.firstOrNull() ?: t("thread.customerDetails"), who.drop(1), t("thread.customerDetails"), onOpen = onOpenDetails)
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        if (money.lines.isNotEmpty() || money.actions.isNotEmpty() || money.failed) {
            WorkSection(t("thread.workMoney"), t("thread.addMoneyAria"), money.actions) {
                if (money.failed) LoadError(onRetry = money.retry, modifier = Modifier.padding(horizontal = 16.dp), variant = LoadErrorVariant.Inline)
                MoneyLines(money.lines, lead)
                money.panel()
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }

        val newTask = t("thread.newTask")
        WorkSection(t("thread.workTasks"), newTask, listOf(LineAction(newTask, onSelect = onNewTask)).takeIf { canWrite }.orEmpty()) {
            if (work.tasksFailed) LoadError(onRetry = onRetryTasks, modifier = Modifier.padding(horizontal = 16.dp), variant = LoadErrorVariant.Inline)
            val (done, open) = work.tasks.partition { it.task.done }
            var showsDone by rememberSaveable { mutableStateOf(false) }
            (if (showsDone) open + done else open).forEach { row ->
                TaskLine(
                    row = row,
                    tone = toneOf(row.task.id),
                    // Ticking it is already here, so only a different step is worth a button.
                    step = lead?.takeIf { it.id == row.task.id && !it.finishes }?.step,
                    onDone = if (canWrite && row.task.doneToggleAllowed()) ({ onTaskDone(row.task) }) else null,
                    onOpen = onOpenTask?.let { openTask -> { openTask(row.task.id) } },
                )
            }
            if (done.isNotEmpty()) {
                FoldButton(
                    if (showsDone) t("thread.hideDone") else t("thread.showDone", "count" to "${done.size}"),
                    showsDone,
                ) { showsDone = !showsDone }
            }
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

        if (work.notes.isNotEmpty()) {
            var showsNotes by rememberSaveable { mutableStateOf(false) }
            FoldRow(t("thread.workNotes"), work.notes.size, showsNotes) { showsNotes = !showsNotes }
            if (showsNotes) {
                work.notes.forEach { note ->
                    NoteLine(note, names[note.sent_by_user_id] ?: t("thread.teammate"), toneOf(note.id)) { onOpenNote(note.id) }
                }
            }
        }
        if (hasFiles) MoreRow(t("thread.photosAndFiles"), onOpen = onOpenGallery)
        MoreRow(t("thread.whatHappened"), onOpen = onOpenHistory)
    }
}

@Composable
private fun WorkSection(
    title: String,
    addLabel: String,
    add: List<LineAction>,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 16.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleSmall)
            if (add.isNotEmpty()) AddTo(addLabel, add)
        }
        content()
    }
}

@Composable
private fun AddTo(label: String, actions: List<LineAction>) {
    var open by remember { mutableStateOf(false) }
    val only = actions.singleOrNull()
    Box {
        IconButton(onClick = { only?.onSelect?.invoke() ?: run { open = true } }) {
            Icon(
                Icons.Outlined.Add,
                contentDescription = only?.label ?: label,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Large),
            )
        }
        ActionMenu(open, { open = false }, actions)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TaskLine(
    row: TaskRow,
    tone: LeadTone?,
    step: NextStep?,
    onDone: (() -> Unit)?,
    onOpen: (() -> Unit)?,
) {
    val task = row.task
    val colors = tone?.colors()
    val ink = colors?.ink ?: MaterialTheme.colorScheme.onSurface
    val ticks = t(if (task.done) "contactsTasks.markNotDone" else "contactsTasks.markDone")
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (colors == null) Modifier else Modifier.background(colors.fill))
            .clickable(enabled = onOpen != null, onClickLabel = t("thread.openTaskAria", "title" to task.title), role = Role.Button) { onOpen?.invoke() }
            .padding(start = 4.dp, end = 16.dp),
    ) {
        Checkbox(
            checked = task.done,
            onCheckedChange = onDone?.let { press -> { press() } },
            enabled = onDone != null,
            colors = CheckboxDefaults.colors(uncheckedColor = colors?.ink ?: MaterialTheme.colorScheme.outline),
            modifier = Modifier.semantics { contentDescription = ticks },
        )
        FlowRow(
            Modifier.weight(1f).padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f).widthIn(min = 150.dp).heightIn(min = 32.dp), verticalArrangement = Arrangement.Center) {
                Text(
                    task.title,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = if (task.done) FontWeight.Normal else FontWeight.Medium,
                    textDecoration = if (task.done) TextDecoration.LineThrough else null,
                    color = ink,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = if (task.done) Modifier.alpha(FINISHED_ALPHA) else Modifier,
                )
                if (row.line.isNotEmpty() && !task.done) {
                    LineUnder(
                        row.line,
                        visit = row.time?.booked == true,
                        color = when {
                            colors != null -> ink.copy(alpha = UNDER_ALPHA)
                            row.late -> warningInk()
                            else -> MaterialTheme.colorScheme.onSurfaceVariant
                        },
                        maxLines = 2,
                    )
                }
            }
            step?.let { NextStepButton(it, tone) }
        }
    }
}

private const val FINISHED_ALPHA = 0.65f

/** Pressing it goes to the note, where it was written. */
@Composable
private fun NoteLine(note: Message, author: String, tone: LeadTone?, onOpen: () -> Unit) {
    val colors = tone?.colors()
    val done = note.done_at != null
    Column(
        Modifier
            .fillMaxWidth()
            .then(if (colors == null) Modifier else Modifier.background(colors.fill))
            .clickable(role = Role.Button, onClick = onOpen)
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        val ink = colors?.ink ?: MaterialTheme.colorScheme.onSurface
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (note.pinned_at != null) {
                Icon(
                    Icons.Outlined.PushPin,
                    contentDescription = t("thread.pinnedOnTop"),
                    tint = ink.copy(alpha = UNDER_ALPHA),
                    modifier = Modifier.padding(top = 2.dp).size(IconSize.Small),
                )
            }
            Text(
                snippetOf(note),
                style = MaterialTheme.typography.bodyMedium,
                textDecoration = if (done) TextDecoration.LineThrough else null,
                color = ink,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = if (done) Modifier.alpha(FINISHED_ALPHA) else Modifier,
            )
        }
        val under = if (colors == null) MaterialTheme.colorScheme.onSurfaceVariant else ink.copy(alpha = UNDER_ALPHA)
        Row {
            Text("$author, ", style = MaterialTheme.typography.bodySmall, color = under)
            Text(
                relativeTime(note.created_at),
                style = MaterialTheme.typography.bodySmall,
                color = under,
                modifier = Modifier.spokenTimeOf(note.created_at),
            )
        }
    }
}

/** A list that opens where it stands, and how many are in it. */
@Composable
private fun FoldRow(label: String, count: Int, open: Boolean, onClick: () -> Unit) {
    val toggle = { onClick(); true }
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { if (open) collapse(action = toggle) else expand(action = toggle) }
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        Text("$count", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Icon(
            if (open) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}

/** The way to a list of its own, or to more about what it says. */
@Composable
internal fun MoreRow(label: String, under: List<String> = emptyList(), opens: String? = null, onOpen: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClickLabel = opens, onClick = onOpen)
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                label,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = if (under.isEmpty()) null else FontWeight.Medium,
            )
            under.forEach {
                Text(
                    it,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Icon(
            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}
