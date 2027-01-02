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
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.PauseCircle
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ConversationDetail
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.doneToggleAllowed
import com.loonext.android.features.inbox.TagChip
import com.loonext.android.features.tasks.PriorityMark
import com.loonext.android.features.tasks.WarningLine
import com.loonext.android.features.tasks.priorityInk
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.CountPill
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.relativeTime
import com.loonext.android.ui.common.spokenTimeOf

/** Their number when the name isn't it, and their address. */
internal fun whoLines(detail: ConversationDetail, contact: Contact?): List<String> {
    val name = contact?.name ?: detail.contact.name
    return listOfNotNull(
        name?.let { formatPhone(detail.contact_phone_e164 ?: detail.contact.phone_e164) },
        contact?.address ?: detail.contact.address,
    ).filter { it.isNotBlank() }
}

/**
 * Everything about a customer that isn't a text (D245): the money and the
 * tasks, under who they are, then the ways to the rest, their notes first. The
 * name and the line under it both open it. What the line leads with keeps its colour
 * and its button here, so it is the same thing in both places.
 *
 * Mirrors apps/web/src/components/thread/work-panel.tsx.
 */
@Composable
internal fun WorkPanel(
    /** Their number and address: what there is of it. */
    who: List<String>,
    tags: List<Tag>,
    /** What is written down about them for good, listed with the notes so there is one place to look. */
    memo: String?,
    work: ThreadWork,
    money: ThreadMoney,
    names: Map<String, String>,
    canWrite: Boolean,
    hasFiles: Boolean,
    onRetryTasks: () -> Unit,
    onTaskDone: (Task) -> Unit,
    onNewTask: () -> Unit,
    onOpenTask: ((taskId: String) -> Unit)?,
    onOpenGallery: () -> Unit,
    onOpenHistory: () -> Unit,
    onOpenDetails: () -> Unit,
    modifier: Modifier = Modifier,
) {
    // What can wait is an ordinary row here.
    val lead = work.lead?.takeUnless { it.quiet }
    Column(modifier.fillMaxWidth()) {
        MoreRow(who.firstOrNull() ?: t("thread.customerDetails"), who.drop(1), t("thread.customerDetails"), tags, onOpen = onOpenDetails)
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        if (money.lines.isNotEmpty() || money.actions.isNotEmpty() || money.failed) {
            WorkSection(t("thread.workMoney"), t("thread.addMoneyAria"), money.actions, money.onClose) {
                if (money.failed) LoadError(onRetry = money.retry, modifier = Modifier.padding(horizontal = 16.dp), variant = LoadErrorVariant.Inline)
                money.panel()
                // Beside a form, the amount of another job gets typed into it.
                if (money.onClose == null) MoneyLines(money.lines, lead)
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }

        val newTask = t("thread.newTask")
        WorkSection(t("thread.workTasks"), newTask, listOf(LineAction(newTask, onSelect = onNewTask)).takeIf { canWrite }.orEmpty()) {
            if (work.tasksFailed) LoadError(onRetry = onRetryTasks, modifier = Modifier.padding(horizontal = 16.dp), variant = LoadErrorVariant.Inline)
            val (done, open) = work.tasks.filterNot { it.task.id in work.sold }.partition { it.task.done }
            var showsDone by rememberSaveable { mutableStateOf(false) }
            val line = @Composable { row: TaskRow ->
                TaskLine(
                    row = row,
                    lead = lead?.takeIf { it.id == row.task.id },
                    onDone = if (canWrite && row.task.doneToggleAllowed()) ({ onTaskDone(row.task) }) else null,
                    onOpen = onOpenTask?.let { openTask -> { openTask(row.task.id) } },
                )
            }
            open.forEach { line(it) }
            if (done.isNotEmpty()) {
                FoldButton(
                    if (showsDone) t("thread.hideDone") else t("thread.showDone", "count" to "${done.size}"),
                    showsDone,
                ) { showsDone = !showsDone }
                if (showsDone) done.forEach { line(it) }
            }
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

        val noteCount = work.notes.size + (if (memo == null) 0 else 1)
        if (noteCount > 0) {
            // Open by themselves when the line is about one of them.
            var notesFold by rememberSaveable { mutableStateOf<Boolean?>(null) }
            val showsNotes = notesFold ?: work.notes.any { it.id == lead?.id }
            FoldRow(t("thread.workNotes"), showsNotes, count = noteCount) { notesFold = !showsNotes }
            if (showsNotes) {
                memo?.let { MemoLine(it, onOpenDetails) }
                work.notes.forEach { note ->
                    NoteLine(
                        note = note,
                        author = names[note.sent_by_user_id] ?: t("thread.teammate"),
                        tone = lead?.takeIf { it.id == note.id }?.tone,
                    ) { work.onOpenNote(note.id) }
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
    /** While a form is open here, the way out stands where the way in was. */
    onClose: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val place = remember { BringIntoViewRequester() }
    val formOpen = onClose != null
    LaunchedEffect(formOpen) { if (formOpen) place.bringIntoView() }
    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
        Row(
            Modifier.fillMaxWidth().bringIntoViewRequester(place).heightIn(min = 48.dp).padding(start = 16.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleSmall)
            if (onClose != null) {
                IconButton(onClick = onClose) {
                    Icon(
                        Icons.Outlined.Close,
                        contentDescription = t("common.cancel"),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(IconSize.Large),
                    )
                }
            } else if (add.isNotEmpty()) {
                AddTo(addLabel, add)
            }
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
    /** What the line under the name says about it, when it leads with this one. */
    lead: LeadLine?,
    onDone: (() -> Unit)?,
    onOpen: (() -> Unit)?,
) {
    val task = row.task
    val ticks = t(if (task.done) "contactsTasks.markNotDone" else "contactsTasks.markDone")
    val tone = lead?.tone ?: LeadTone.LATE.takeIf { row.late }
    val look = tone?.colors()
    val quiet = look?.ink?.copy(alpha = 0.8f) ?: MaterialTheme.colorScheme.onSurfaceVariant
    // The circle already finishes it, so only a different step is worth a button.
    val step = lead?.step?.takeUnless { lead.finishes }
    val arrow: @Composable (Modifier) -> Unit = {
        Icon(
            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
            contentDescription = null,
            tint = quiet,
            modifier = it.size(IconSize.Default),
        )
    }
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (look != null) Modifier.background(look.fill) else Modifier)
            .clickable(enabled = onOpen != null, onClickLabel = t("thread.openTaskAria", "title" to task.title), role = Role.Button) { onOpen?.invoke() }
            .padding(start = 4.dp, end = 16.dp),
    ) {
        Checkbox(
            checked = task.done,
            onCheckedChange = onDone?.let { press -> { press() } },
            enabled = onDone != null,
            colors = CheckboxDefaults.colors(uncheckedColor = look?.ink ?: MaterialTheme.colorScheme.outline),
            modifier = Modifier.semantics { contentDescription = ticks },
        )
        // With large text the button goes under the words rather than squeezing them.
        FlowRow(
            Modifier.weight(1f).align(Alignment.CenterVertically),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                Modifier.weight(1f).widthIn(min = wordsMin()).padding(vertical = 8.dp).heightIn(min = 32.dp),
                verticalArrangement = Arrangement.Center,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        task.title,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = if (task.done) FontWeight.Normal else FontWeight.Medium,
                        color = look?.ink ?: MaterialTheme.colorScheme.onSurface,
                        textDecoration = if (task.done) TextDecoration.LineThrough else null,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false).alpha(if (task.done) FINISHED_ALPHA else 1f),
                    )
                    // Beside the words, as on the line, so it isn't taken for more of the button.
                    if (onOpen != null && step != null) arrow(Modifier)
                }
                // It can't start yet, however urgent it is.
                val blocker = task.blocked_by.takeUnless { task.done }
                blocker?.let { BlockedLine(it, look?.ink ?: MaterialTheme.colorScheme.onSurface) }
                if (!task.done || row.line.isNotEmpty()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (!task.done && blocker == null) PriorityMark(task.priority, look?.ink ?: priorityInk(task.priority))
                        val line = when (lead?.told) {
                            Told.HOLDS -> lead.title
                            Told.OUTDATED -> row.day
                            null -> row.line
                        }
                        if (line.isNotEmpty()) {
                            LineUnder(
                                line,
                                visit = row.visit,
                                color = quiet,
                                maxLines = if (lead?.told == null) 2 else Int.MAX_VALUE,
                            )
                        }
                    }
                    if (row.offer?.clash == true) WarningLine(t("contactsTasks.offerBusy"), ink = look?.ink ?: MaterialTheme.colorScheme.onSurface)
                }
                lead?.takeIf { it.told == Told.OUTDATED }?.let { OutdatedLine(it.title, it.tone.colors().ink) }
            }
            step?.let { NextStepButton(it, lead.tone) }
        }
        if (onOpen != null && step == null) arrow(Modifier.align(Alignment.CenterVertically))
    }
}

/** They were told another time than the one over it. */
@Composable
private fun OutdatedLine(words: String, color: Color) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = color, modifier = Modifier.size(IconSize.Small))
        Text(words, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium, color = color)
    }
}

@Composable
private fun BlockedLine(blocker: String, color: Color) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.PauseCircle, contentDescription = null, tint = color, modifier = Modifier.size(IconSize.Small))
        Text(
            buildAnnotatedString {
                withStyle(SpanStyle(fontWeight = FontWeight.Medium)) { append(t("taskLinks.relBlockedBy")) }
                append(" ")
                append(blocker)
            },
            style = MaterialTheme.typography.bodySmall,
            color = color,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

private const val FINISHED_ALPHA = 0.65f

/** What their details say about them for good. Pressing it goes there. */
@Composable
private fun MemoLine(memo: String, onOpen: () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onOpen)
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Text(memo, style = MaterialTheme.typography.bodyMedium)
        Text(
            t("thread.inTheirDetails"),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** Pressing it goes to the note, where it was written. */
@Composable
private fun NoteLine(note: Message, author: String, tone: LeadTone?, onOpen: () -> Unit) {
    val look = tone?.colors()
    val quiet = look?.ink?.copy(alpha = 0.8f) ?: MaterialTheme.colorScheme.onSurfaceVariant
    val done = note.done_at != null
    Column(
        Modifier
            .fillMaxWidth()
            .then(if (look != null) Modifier.background(look.fill) else Modifier)
            .clickable(role = Role.Button, onClick = onOpen)
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (note.pinned_at != null) {
                Icon(
                    Icons.Outlined.PushPin,
                    contentDescription = t("thread.pinnedOnTop"),
                    tint = quiet,
                    modifier = Modifier.padding(top = 2.dp).size(IconSize.Small),
                )
            }
            Text(
                snippetOf(note),
                style = MaterialTheme.typography.bodyMedium,
                color = look?.ink ?: MaterialTheme.colorScheme.onSurface,
                textDecoration = if (done) TextDecoration.LineThrough else null,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = if (done) Modifier.alpha(FINISHED_ALPHA) else Modifier,
            )
        }
        Row {
            Text("$author, ", style = MaterialTheme.typography.bodySmall, color = quiet)
            Text(
                relativeTime(note.created_at),
                style = MaterialTheme.typography.bodySmall,
                color = quiet,
                modifier = Modifier.spokenTimeOf(note.created_at),
            )
        }
    }
}

/** A list that opens where it stands, and how many are in it. */
@Composable
internal fun FoldRow(
    label: String,
    open: Boolean,
    count: Int? = null,
    style: TextStyle = MaterialTheme.typography.bodyMedium,
    side: Dp = 16.dp,
    onClick: () -> Unit,
) {
    val toggle = { onClick(); true }
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { if (open) collapse(action = toggle) else expand(action = toggle) }
            .heightIn(min = 48.dp)
            .padding(horizontal = side, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(label, Modifier.weight(1f), style = style)
        if (count != null) CountPill(count)
        Icon(
            if (open) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}

/** The way to a list of its own, or to more about what it says. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MoreRow(
    label: String,
    under: List<String> = emptyList(),
    opens: String? = null,
    tags: List<Tag> = emptyList(),
    style: TextStyle = MaterialTheme.typography.bodyMedium,
    side: Dp = 16.dp,
    onOpen: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClickLabel = opens, onClick = onOpen)
            .heightIn(min = 48.dp)
            .padding(horizontal = side, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                label,
                style = style,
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
            if (tags.isNotEmpty()) {
                FlowRow(
                    Modifier.padding(top = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) { tags.forEach { TagChip(it) } }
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
