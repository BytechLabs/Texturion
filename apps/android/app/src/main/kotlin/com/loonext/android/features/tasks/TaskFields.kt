package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Chat
import androidx.compose.material.icons.automirrored.outlined.Label
import androidx.compose.material.icons.automirrored.outlined.Notes
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Directions
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.Group
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material.icons.outlined.Repeat
import androidx.compose.material.icons.outlined.WarningAmber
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.TaskLabel
import com.loonext.android.core.model.TaskProfile
import com.loonext.android.features.thread.LeadTone
import com.loonext.android.features.thread.colors
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.isLargeText
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.wrappedGap
import java.time.LocalDate
import java.time.ZonedDateTime

private const val ADDRESS_MAX_LENGTH = 200
private const val CHECKLIST = "checklist"
private const val AGAIN = "again"

/** What a task says about itself, the same before it exists and after. */
internal data class TaskFieldValues(
    val due: TaskDue? = null,
    val assigneeIds: List<String> = emptyList(),
    val customer: String? = null,
    /** One line, as [addressLine] writes it. */
    val address: String = "",
    /** Where an address nobody typed came from. */
    val addressSource: String? = null,
    val notes: String = "",
    val priority: String? = null,
    val labels: List<TaskLabel> = emptyList(),
    val repeat: RepeatDraft? = null,
)

internal class TaskFieldEdits(
    val onDue: (TaskDue?) -> Unit,
    val onAssignees: (List<String>) -> Unit,
    /** Null when the text or call a task came from decides its customer, and once a saved task has one. */
    val onCustomer: ((Contact?) -> Unit)?,
    val onAddress: (String) -> Unit,
    val onNotes: (text: String, was: String) -> Unit,
    val onPriority: (String) -> Unit,
    val onAddLabel: (TaskLabel) -> Unit,
    val onRemoveLabel: (TaskLabel) -> Unit,
    /** The day is set when the repeat needs a first one and the task has none. */
    val onRepeat: (RepeatDraft?, firstDue: TaskDue?) -> Unit,
)

/** The people, tags and customers a task's fields choose from. */
internal class TaskChoices(
    /** Active members. Null until they load, which counts as a crew so that nothing moves when they do. */
    val people: List<Member>?,
    val meUserId: String,
    /** Names the task came with, for people the member list doesn't have. */
    val profiles: List<TaskProfile> = emptyList(),
    val loadTags: suspend () -> List<Tag>,
    val searchCustomers: suspend (String) -> List<Contact>,
) {
    val hasCrew = people == null || people.size > 1
}

private enum class Picking { Due, People, Customer, Priority, Repeat, CustomRepeat, Tags }

/** Typed where it stands, so choosing it from "More" brings its row out. */
private enum class Typed { Address, Notes }

/**
 * The New task form and the task's own screen both draw this. Only what a task says is
 * a row, and what is out of the ordinary comes first: that it is urgent, or waits on
 * another task. What it doesn't say yet is a few buttons for the next thing to do, with
 * the rest behind "More".
 */
@Composable
internal fun TaskFields(
    values: TaskFieldValues,
    edits: TaskFieldEdits,
    choices: TaskChoices,
    now: ZonedDateTime,
    modifier: Modifier = Modifier,
    /** The task exists, so each change saves by itself. */
    saved: Boolean = false,
    /** What it says is text, and nothing is offered. */
    readOnly: Boolean = false,
    /** When it was finished, and by whom. There is nothing left to plan about it then, so its due date goes. */
    finished: (@Composable () -> Unit)? = null,
    /** Left out once there is a checklist, and before the task exists. */
    onAddChecklist: (() -> Unit)? = null,
    /** The tasks that have to be done first. */
    blockers: (@Composable () -> Unit)? = null,
    /** When somebody is going. */
    booking: (@Composable () -> Unit)? = null,
    /** The visits, or who finished it, name everybody already. */
    peopleAreNamed: Boolean = false,
    /** Books the first visit, or adds a day to the ones ahead. Null when there is none to book. */
    onBook: (() -> Unit)? = null,
    /** The day somebody is going, which a repeat counts from. */
    bookedDay: LocalDate? = null,
    dueMarks: (@Composable () -> Unit)? = null,
    onOpenCustomer: (() -> Unit)? = null,
    onOpenConversation: (() -> Unit)? = null,
    /** Tells them somebody is driving there. */
    onMyWay: (@Composable () -> Unit)? = null,
    /** What they were told about today. */
    told: (@Composable () -> Unit)? = null,
    /** Whether the customer is reminded, under their name. */
    reminder: (@Composable () -> Unit)? = null,
    references: ReferenceSource? = null,
    /** Who each visit of a repeat can be texted to, empty when their name isn't known. */
    textingCustomer: String? = null,
    /** Asks for the money of finished work, when nobody did. */
    billing: (@Composable () -> Unit)? = null,
    /** Has the finished work done again, that many months from now. */
    onAgain: ((months: Int) -> Unit)? = null,
    /** When the next one is, once this one is finished. */
    nextOne: (@Composable () -> Unit)? = null,
    /** When it was done last, on the one that came after. */
    lastOne: (@Composable () -> Unit)? = null,
    saveFailures: Int = 0,
) {
    val locale = LocalAppLocale.current
    val links = LocalUriHandler.current
    val focusManager = LocalFocusManager.current
    val haptics = rememberHaptics()
    var picking by remember { mutableStateOf<Picking?>(null) }
    var typing by remember { mutableStateOf<Typed?>(null) }
    /** "Do this again" was picked under "More". */
    var again by remember { mutableStateOf(false) }
    fun pick(field: Picking) {
        haptics.tap()
        // Text still being typed saves before a sheet covers it.
        focusManager.clearFocus()
        picking = field
    }

    val today = now.toLocalDate()
    val due = values.due
    val countsFrom = due?.day ?: maxOf(bookedDay ?: today, today)
    val flagged = TaskPriority.isFlagged(values.priority)
    val hasCrew = choices.hasCrew
    // A task that isn't made yet has no visit to book, so the day it's due comes first.
    val done = finished != null
    val offersDue = due == null && !saved && !done

    Column(modifier.fillMaxWidth()) {
        finished?.invoke()
        if (flagged) {
            val ink = priorityInk(values.priority)
            FieldRow(priorityIcon(values.priority), iconInk = ink) {
                FieldButton(
                    text = t(TaskPriority.labelKey(values.priority)),
                    onClick = { pick(Picking.Priority) }.takeUnless { readOnly },
                    label = t("contactsTasks.priority"),
                    color = ink,
                    weight = FontWeight.SemiBold,
                )
            }
        }
        blockers?.invoke()
        booking?.invoke()
        if (due != null && !done) {
            val isPast = due.isPast(now.toLocalDateTime())
            // Once somebody is going, its visit is the date to go by, as in the list.
            // Somebody goes after the day it is due, and that day can still be met.
            val tooLate = !isPast && values.repeat == null && bookedDay != null && bookedDay > due.day
            val late = isPast && (bookedDay == null || bookedDay < today)
            FieldRow(
                if (tooLate) Icons.Outlined.WarningAmber else Icons.Outlined.CalendarToday,
                late = late,
                iconInk = if (tooLate) warningInk() else MaterialTheme.colorScheme.onSurfaceVariant,
                action = dueMarks,
            ) {
                FieldButton(
                    text = t(if (isPast) "thread.leadWasDue" else "contactsTasks.dueWhen", "when" to formatWhen(due.toWhen(now.zone), now, locale)),
                    onClick = { pick(Picking.Due) }.takeUnless { readOnly },
                    color = if (late) LeadTone.LATE.colors().ink else MaterialTheme.colorScheme.onSurface,
                )
            }
        }
        if (!peopleAreNamed && values.assigneeIds.isNotEmpty() && (hasCrew || values.assigneeIds.size > 1)) {
            FieldRow(Icons.Outlined.Group) {
                FieldButton(
                    text = peopleText(values.assigneeIds, choices),
                    onClick = { pick(Picking.People) }.takeUnless { readOnly },
                    label = t("contactsTasks.assignee"),
                )
            }
        }
        if (values.customer != null) CustomerRow(
            customer = values.customer,
            onPick = edits.onCustomer?.let { { pick(Picking.Customer) } },
            onRemove = edits.onCustomer?.let { change -> { change(null) } },
            onOpen = onOpenCustomer,
            onOpenConversation = onOpenConversation,
            onMyWay = onMyWay,
            told = told,
        )
        reminder?.invoke()
        if (values.address.isNotEmpty() || typing == Typed.Address) FieldRow(
            Icons.Outlined.Place,
            wideAction = if (!saved || values.address.isEmpty()) {
                null
            } else {
                {
                    IconTextButton(
                        Icons.Outlined.Directions,
                        t("contactsTasks.directions"),
                        onClick = { links.openUri(routeHref(listOf(values.address))) },
                    )
                }
            },
        ) {
            if (readOnly) FieldButton(values.address, onClick = null) else FieldText(
                value = values.address,
                onSave = { text, _ -> edits.onAddress(text) },
                label = t("contactsTasks.address"),
                placeholder = t("contactsTasks.addAnAddress"),
                maxLength = ADDRESS_MAX_LENGTH,
                asTyped = !saved,
                saveFailures = saveFailures,
                startsFocused = typing == Typed.Address,
            )
            if (values.addressSource != null) {
                Text(
                    values.addressSource,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = 8.dp),
                )
            }
        }
        if (values.notes.isNotEmpty() || typing == Typed.Notes) FieldRow(Icons.AutoMirrored.Outlined.Notes) {
            if (readOnly) ReadNotes(values.notes, references) else FieldText(
                value = values.notes,
                onSave = edits.onNotes,
                label = t("contactsTasks.detailsField"),
                placeholder = t("contactsTasks.addDetails"),
                maxLength = TASK_DESCRIPTION_MAX,
                multiline = true,
                asTyped = !saved,
                references = references,
                saveFailures = saveFailures,
                startsFocused = typing == Typed.Notes,
            )
        }
        lastOne?.invoke()
        nextOne?.invoke()
        if (values.repeat != null && nextOne == null) {
            FieldRow(Icons.Outlined.Repeat) {
                FieldButton(
                    text = repeatSummary(values.repeat.toRepeat(countsFrom), locale),
                    onClick = { pick(Picking.Repeat) }.takeUnless { readOnly },
                )
            }
        }
        if (values.labels.isNotEmpty()) {
            FieldRow(Icons.AutoMirrored.Outlined.Label) {
                FieldButton(
                    text = values.labels.joinToString(", ", transform = TaskLabel::name),
                    onClick = { pick(Picking.Tags) }.takeUnless { readOnly },
                    label = t("contactsTasks.labels"),
                )
            }
        }
        val empty = listOfNotNull(
            RecordAction(CHECKLIST, "contactsTasks.checklist", ActionGroup.STATE).takeIf { onAddChecklist != null && !done },
            offer(Picking.Due, "contactsTasks.addDueDate").takeIf { due == null && !offersDue && !done },
            offer(Picking.Customer, "contactsTasks.addCustomer").takeIf { values.customer == null && edits.onCustomer != null },
            offer(Typed.Address, "contactsTasks.addAnAddress").takeIf { values.address.isEmpty() && typing != Typed.Address },
            offer(Typed.Notes, "contactsTasks.addDetails").takeIf { values.notes.isEmpty() && typing != Typed.Notes },
            offer(Picking.Priority, "contactsTasks.priority").takeIf { !flagged && !done },
            offer(Picking.Tags, "contactsTasks.tagAdd").takeIf { values.labels.isEmpty() },
        )
        val offersAgain = values.repeat == null && done && onAgain != null
        // Money comes first, so with something else to hold it waits behind "More".
        val showsAgain = offersAgain && (again || billing == null || empty.isEmpty())
        if (!readOnly) FlowRow(
            Modifier.padding(start = 18.dp, end = 18.dp, top = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(wrappedGap()),
        ) {
            if (onBook != null) {
                IconTextButton(Icons.Outlined.EditCalendar, t(if (bookedDay == null) "contactsTasks.bookTime" else "contactsTasks.planAddDay"), onClick = onBook)
            }
            if (offersDue) {
                IconTextButton(Icons.Outlined.CalendarToday, t("contactsTasks.addDueDate"), onClick = { pick(Picking.Due) })
            }
            if (hasCrew && !done && !peopleAreNamed && values.assigneeIds.isEmpty()) {
                IconTextButton(Icons.Outlined.Group, t("contactsTasks.assignSomeone"), onClick = { pick(Picking.People) })
            }
            if (values.repeat == null && !done) {
                IconTextButton(Icons.Outlined.Repeat, t("contactsTasks.repeat"), onClick = { pick(Picking.Repeat) })
            }
            billing?.invoke()
            if (showsAgain && onAgain != null) AgainMenu(onAgain, startsOpen = again)
            MoreDetails(
                if (offersAgain && !showsAgain) listOf(RecordAction(AGAIN, "contactsTasks.doAgain", ActionGroup.STATE)) + empty else empty,
            ) { chosen ->
                val typed = Typed.entries.firstOrNull { it.name == chosen }
                when {
                    chosen == CHECKLIST -> onAddChecklist?.invoke()
                    chosen == AGAIN -> again = true
                    typed == null -> pick(Picking.valueOf(chosen))
                    else -> {
                        haptics.tap()
                        typing = typed
                    }
                }
            }
        }
    }

    fun changeRepeat(next: RepeatDraft?) {
        picking = null
        val firstDay = if (next == null || due != null) null else firstRepeatDay(next, countsFrom)
        edits.onRepeat(next, firstDay?.let { TaskDue(it) })
    }
    val close = { picking = null }
    when (picking) {
        null -> Unit
        Picking.Due -> DueSheet(due, today, onSave = edits.onDue, onDismiss = close)
        Picking.People -> MultiMemberPickerSheet(
            members = choices.people.orEmpty(),
            meUserId = choices.meUserId,
            selected = values.assigneeIds,
            allowEmpty = true,
            onApply = {
                close()
                if (it != values.assigneeIds) edits.onAssignees(it)
            },
            onDismiss = close,
        )
        Picking.Customer -> CustomerPickerSheet(
            search = choices.searchCustomers,
            onPick = {
                close()
                edits.onCustomer?.invoke(it)
            },
            onDismiss = close,
        )
        Picking.Priority -> PrioritySheet(
            title = t("contactsTasks.priority"),
            selected = if (flagged) values.priority else TaskPriority.NORMAL,
            onPick = {
                close()
                edits.onPriority(it)
            },
            onDismiss = close,
        )
        Picking.Repeat -> RepeatChoiceSheet(
            draft = values.repeat,
            onPick = ::changeRepeat,
            onCustom = { picking = Picking.CustomRepeat },
            onStop = { changeRepeat(null) },
            onDismiss = close,
        )
        Picking.CustomRepeat -> RepeatSheet(
            initial = values.repeat ?: RepeatDraft.forLinked(values.customer != null),
            countsFrom = countsFrom,
            existing = saved && values.repeat != null,
            onSave = ::changeRepeat,
            onDismiss = close,
            textingCustomer = textingCustomer,
        )
        Picking.Tags -> LabelPickerSheet(
            loadTags = choices.loadTags,
            selected = values.labels,
            onAdd = edits.onAddLabel,
            onRemove = edits.onRemoveLabel,
            onDismiss = close,
        )
    }
}

/** The notes to read, with what they refer to. */
@Composable
private fun ReadNotes(notes: String, references: ReferenceSource?) {
    val style = MaterialTheme.typography.bodyLarge
    ReferenceText(notes, references, Modifier.padding(vertical = fieldLinePadding(style)), style)
}

private fun offer(detail: Enum<*>, label: String) = RecordAction(detail.name, label, ActionGroup.STATE)

/** Finished work that is worth doing again later: a yearly service, a check after the winter. */
@Composable
private fun AgainMenu(onAgain: (months: Int) -> Unit, startsOpen: Boolean) {
    var open by remember { mutableStateOf(startsOpen) }
    Box {
        IconTextButton(Icons.Outlined.Repeat, t("contactsTasks.doAgain"), onClick = { open = true })
        RecordMenu(
            expanded = open,
            onDismiss = { open = false },
            actions = AGAIN_AFTER.map { months ->
                if (months == 12) {
                    RecordAction("$months", "contactsTasks.everyYear", ActionGroup.STATE)
                } else {
                    RecordAction("$months", "contactsTasks.againMonths", ActionGroup.STATE, count = months)
                }
            },
            onSelect = { months, _ -> onAgain(months.toInt()) },
        )
    }
}

/** What few tasks need, out of the way until it's asked for. */
@Composable
private fun MoreDetails(offers: List<RecordAction>, onChoose: (String) -> Unit) {
    if (offers.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    Box {
        IconTextButton(Icons.Outlined.Add, t("contactsTasks.addMore"), onClick = { open = true })
        RecordMenu(expanded = open, onDismiss = { open = false }, actions = offers, onSelect = { chosen, _ -> onChoose(chosen) })
    }
}

@Composable
private fun CustomerRow(
    customer: String,
    onPick: (() -> Unit)?,
    onRemove: (() -> Unit)?,
    onOpen: (() -> Unit)?,
    onOpenConversation: (() -> Unit)?,
    onMyWay: (@Composable () -> Unit)?,
    told: (@Composable () -> Unit)?,
) {
    val press = onOpen ?: onPick
    // The button stands under the name there, and this belongs to the name.
    val isToldFirst = isLargeText()
    FieldRow(
        Icons.Outlined.Person,
        wideAction = onMyWay,
        action = {
            if (onOpenConversation != null) {
                RowIcon(Icons.AutoMirrored.Outlined.Chat, t("contactsTasks.openConversation"), onOpenConversation)
            }
            if (onRemove != null) {
                RowIcon(Icons.Outlined.Close, t("contactsTasks.removeCustomer"), onRemove)
            }
        },
    ) {
        if (press != null) {
            FieldButton(customer, onClick = press)
        } else {
            val style = MaterialTheme.typography.bodyLarge
            Text(customer, style = style, modifier = Modifier.padding(vertical = fieldLinePadding(style)))
        }
        if (isToldFirst) told?.invoke()
    }
    if (!isToldFirst && told != null) {
        Box(Modifier.padding(start = TASK_ROW_START + TASK_TOUCH, end = TASK_SIDE)) { told() }
    }
}

@Composable
internal fun RowIcon(icon: ImageVector, label: String, onClick: () -> Unit) {
    IconButton(onClick = onClick, modifier = Modifier.size(TASK_TOUCH)) {
        Icon(
            icon,
            contentDescription = label,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}

/** Everybody by name, where [you] is whoever is looking. */
internal fun peopleNames(ids: List<String>, choices: TaskChoices, you: String, teammate: String): List<String> {
    val known = taskAssigneeNames(ids, choices.profiles) { id ->
        choices.people?.firstOrNull { it.user_id == id }?.display_name?.ifBlank { null }
    }
    return ids.mapIndexed { index, id -> if (id == choices.meUserId) you else known[index] ?: teammate }
}

/** "You", "Sam and Maria" or "Sam and 3 more". */
@Composable
private fun peopleText(ids: List<String>, choices: TaskChoices): String {
    val names = peopleNames(ids, choices, you = t("contactsTasks.you"), teammate = t("contactsTasks.teammate"))
    return when (names.size) {
        1 -> names.single()
        2, 3 -> names.dropLast(1).joinToString(", ") + t("contactsTasks.andJoiner") + names.last()
        else -> t("contactsTasks.assigneesAndMoreMany", "name" to names.first(), "count" to "${names.size - 1}")
    }
}
