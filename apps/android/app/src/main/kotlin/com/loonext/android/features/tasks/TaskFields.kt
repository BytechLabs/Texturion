package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Chat
import androidx.compose.material.icons.automirrored.outlined.Label
import androidx.compose.material.icons.automirrored.outlined.Notes
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Directions
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.Group
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material.icons.outlined.Repeat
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
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.TaskLabel
import com.loonext.android.core.model.TaskProfile
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.rememberHaptics
import java.time.LocalDate
import java.time.ZonedDateTime

private const val ADDRESS_MAX_LENGTH = 200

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
    /** Null when the text or call a task came from decides its customer. */
    val onCustomer: ((Contact?) -> Unit)?,
    val onAddress: (String) -> Unit,
    val onNotes: (String) -> Unit,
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
)

private enum class Picking { Due, People, Customer, Priority, Repeat, CustomRepeat, Tags }

/**
 * The New task form and the task's own screen both draw this. What every task is
 * asked for is always here, and the rest is a small button until it's used.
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
    done: Boolean = false,
    /** Left out once there is a checklist, and before the task exists. */
    onAddChecklist: (() -> Unit)? = null,
    /** When somebody is going, or the way to book it. */
    booking: (@Composable () -> Unit)? = null,
    /** The day somebody is going. It already says when, so a missing due date isn't asked for. */
    bookedDay: LocalDate? = null,
    dueMarks: (@Composable () -> Unit)? = null,
    onOpenCustomer: (() -> Unit)? = null,
    onOpenConversation: (() -> Unit)? = null,
    /** Whether the customer is reminded, under their name. */
    reminder: (@Composable () -> Unit)? = null,
    references: ReferenceSource? = null,
    /** Who each visit of a repeat can be texted to, empty when their name isn't known. */
    textingCustomer: String? = null,
    saveFailures: Int = 0,
) {
    val locale = LocalAppLocale.current
    val links = LocalUriHandler.current
    val focusManager = LocalFocusManager.current
    val haptics = rememberHaptics()
    var picking by remember { mutableStateOf<Picking?>(null) }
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

    Column(modifier.fillMaxWidth()) {
        booking?.invoke()
        if (due != null || bookedDay == null) {
            FieldRow(Icons.Outlined.CalendarToday, action = dueMarks) {
                FieldButton(
                    text = due?.let { t("contactsTasks.dueWhen", "when" to formatWhen(it.toWhen(now.zone), now, locale)) }
                        ?: t("contactsTasks.addDueDate"),
                    onClick = { pick(Picking.Due) },
                    empty = due == null,
                    color = if (!done && due?.isPast(now.toLocalDateTime()) == true) warningInk() else MaterialTheme.colorScheme.onSurface,
                )
            }
        }
        if (choices.people == null || choices.people.size > 1 || values.assigneeIds.size > 1) {
            FieldRow(Icons.Outlined.Group) {
                FieldButton(
                    text = if (values.assigneeIds.isEmpty()) {
                        t("contactsTasks.assignSomeone")
                    } else {
                        peopleText(values.assigneeIds, choices)
                    },
                    onClick = { pick(Picking.People) },
                    empty = values.assigneeIds.isEmpty(),
                    label = t("contactsTasks.assignee").takeIf { values.assigneeIds.isNotEmpty() },
                )
            }
        }
        CustomerRow(
            customer = values.customer,
            onPick = edits.onCustomer?.let { { pick(Picking.Customer) } },
            onRemove = edits.onCustomer?.let { change -> { change(null) } },
            onOpen = onOpenCustomer,
            onOpenConversation = onOpenConversation,
        )
        reminder?.invoke()
        FieldRow(
            Icons.Outlined.Place,
            wideAction = if (values.address.isEmpty()) {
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
            FieldText(
                value = values.address,
                onSave = edits.onAddress,
                label = t("contactsTasks.address"),
                placeholder = t("contactsTasks.addAnAddress"),
                maxLength = ADDRESS_MAX_LENGTH,
                asTyped = !saved,
                saveFailures = saveFailures,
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
        FieldRow(Icons.AutoMirrored.Outlined.Notes) {
            FieldText(
                value = values.notes,
                onSave = edits.onNotes,
                label = t("contactsTasks.notesField"),
                placeholder = t("contactsTasks.addNotes"),
                maxLength = TASK_DESCRIPTION_MAX,
                multiline = true,
                asTyped = !saved,
                references = references,
                saveFailures = saveFailures,
            )
        }
        if (flagged) {
            FieldRow(Icons.Outlined.Flag) {
                FieldButton(
                    text = t(TaskPriority.labelKey(values.priority)),
                    onClick = { pick(Picking.Priority) },
                    label = t("contactsTasks.priority"),
                    color = if (values.priority == TaskPriority.URGENT) MaterialTheme.colorScheme.error else warningInk(),
                )
            }
        }
        if (values.repeat != null) {
            FieldRow(Icons.Outlined.Repeat) {
                FieldButton(
                    text = repeatSummary(values.repeat.toRepeat(countsFrom), locale),
                    onClick = { pick(Picking.Repeat) },
                )
            }
        }
        if (values.labels.isNotEmpty()) {
            FieldRow(Icons.AutoMirrored.Outlined.Label) {
                FieldButton(
                    text = values.labels.joinToString(", ", transform = TaskLabel::name),
                    onClick = { pick(Picking.Tags) },
                    label = t("contactsTasks.labels"),
                )
            }
        }
        FlowRow(
            Modifier.padding(start = 18.dp, end = 18.dp, top = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (onAddChecklist != null) {
                IconTextButton(Icons.Outlined.Checklist, t("contactsTasks.checklist"), onClick = onAddChecklist)
            }
            if (due == null && bookedDay != null) {
                IconTextButton(Icons.Outlined.CalendarToday, t("contactsTasks.dueDate"), onClick = { pick(Picking.Due) })
            }
            if (!flagged) {
                IconTextButton(Icons.Outlined.Flag, t("contactsTasks.priority"), onClick = { pick(Picking.Priority) })
            }
            if (values.repeat == null) {
                IconTextButton(Icons.Outlined.Repeat, t("contactsTasks.repeat"), onClick = { pick(Picking.Repeat) })
            }
            if (values.labels.isEmpty()) {
                IconTextButton(Icons.AutoMirrored.Outlined.Label, t("contactsTasks.tagAdd"), onClick = { pick(Picking.Tags) })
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

@Composable
private fun CustomerRow(
    customer: String?,
    onPick: (() -> Unit)?,
    onRemove: (() -> Unit)?,
    onOpen: (() -> Unit)?,
    onOpenConversation: (() -> Unit)?,
) {
    if (customer == null && onPick == null) return
    val press = if (customer == null) onPick else onOpen ?: onPick
    FieldRow(
        Icons.Outlined.Person,
        action = {
            if (customer != null && onOpenConversation != null) {
                RowIcon(Icons.AutoMirrored.Outlined.Chat, t("contactsTasks.openConversation"), onOpenConversation)
            }
            if (customer != null && onRemove != null) {
                RowIcon(Icons.Outlined.Close, t("contactsTasks.removeCustomer"), onRemove)
            }
        },
    ) {
        if (press != null) {
            FieldButton(customer ?: t("contactsTasks.addCustomer"), onClick = press, empty = customer == null)
        } else {
            val style = MaterialTheme.typography.bodyLarge
            Text(customer.orEmpty(), style = style, modifier = Modifier.padding(vertical = fieldLinePadding(style)))
        }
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

/** "You", "Sam and Maria" or "Sam and 3 more". */
@Composable
private fun peopleText(ids: List<String>, choices: TaskChoices): String {
    val teammate = t("contactsTasks.teammate")
    val you = t("contactsTasks.you")
    val known = taskAssigneeNames(ids, choices.profiles) { id ->
        choices.people?.firstOrNull { it.user_id == id }?.display_name?.ifBlank { null }
    }
    val names = ids.mapIndexed { index, id -> if (id == choices.meUserId) you else known[index] ?: teammate }
    return when (names.size) {
        1 -> names.single()
        2, 3 -> names.dropLast(1).joinToString(", ") + t("contactsTasks.andJoiner") + names.last()
        else -> t("contactsTasks.assigneesAndMoreMany", "name" to names.first(), "count" to "${names.size - 1}")
    }
}
