package com.loonext.android.features.tasks

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material.icons.outlined.Repeat
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TriStateCheckbox
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TaskLabel
import com.loonext.android.core.model.TaskRepeat
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.settings.DayPicker
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.ChoiceChip
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.RecordSign
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.wrappedGap
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale

/**
 * #693: the pieces that draw priority, tags and repeats, shared by the list
 * row, the detail and the New task form.
 */

private const val CUSTOM_REPEAT = "custom"
private const val STOP_REPEAT = "stop"

/** A tag's colour as a fill, or null when it has none or it will not parse. */
internal fun tagFill(hex: String?): Color? = hex?.let {
    runCatching { Color(android.graphics.Color.parseColor(it)) }.getOrNull()
}

/** Urgent looks the same on a task as on a conversation. */
internal fun priorityIcon(priority: String?): ImageVector =
    if (priority == TaskPriority.URGENT) Icons.Outlined.WarningAmber else Icons.Outlined.Flag

@Composable
internal fun priorityInk(priority: String?): Color =
    if (priority == TaskPriority.URGENT) MaterialTheme.colorScheme.error else warningInk()

/** The sign and word for a high or urgent task; nothing at all for the rest, so the common case stays quiet. */
@Composable
internal fun PriorityMark(priority: String?, tone: Color = priorityInk(priority)) {
    if (!TaskPriority.isFlagged(priority)) return
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Icon(
            priorityIcon(priority),
            contentDescription = null,
            tint = tone,
            modifier = Modifier.size(IconSize.Small),
        )
        Text(
            t(TaskPriority.labelKey(priority)),
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
            color = tone,
            maxLines = 1,
        )
    }
}

/** The repeat glyph, for a task that is still repeating. */
@Composable
internal fun RepeatMark(repeat: TaskRepeat?) {
    if (!showsRepeatIcon(repeat)) return
    val label = t("contactsTasks.repeats")
    Icon(
        Icons.Outlined.Repeat,
        contentDescription = label,
        tint = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.size(IconSize.Small),
    )
}

/** Small tag chips, capped at [max] with a "+N" for the rest. */
@Composable
internal fun LabelChips(labels: List<TaskLabel>, modifier: Modifier = Modifier, max: Int = 2) {
    if (labels.isEmpty()) return
    FlowRow(
        modifier,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        labels.take(max).forEach { label -> LabelChip(label.name, tagFill(label.color)) }
        val extra = labels.size - max
        if (extra > 0) {
            Text(
                t("contactsTasks.labelMore", "count" to "$extra"),
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
internal fun LabelChip(name: String, fill: Color?, modifier: Modifier = Modifier) {
    Row(
        modifier
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .padding(horizontal = 7.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (fill != null) {
            Box(Modifier.size(6.dp).background(fill, CircleShape))
        }
        Text(
            name,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** The small marks on a list row, one after another, each only when it has something to say. */
@Composable
internal fun TaskMarks(task: Task) {
    PriorityMark(task.priority)
    RepeatMark(task.repeat)
    LabelChips(task.labels)
    VisitMarks(task.calendar_hold, confirmed = task.confirmed_at != null)
}

/** What is known about the visit: held in a calendar until booked, or confirmed by the customer. */
@Composable
internal fun VisitMarks(calendarHold: Boolean, confirmed: Boolean, inWords: Boolean = false) {
    if (calendarHold) {
        Text(t("contactsTasks.calendarHold"), style = MaterialTheme.typography.labelSmall)
    }
    if (confirmed && inWords) {
        RecordSign(Icons.Outlined.EventAvailable, t("contactsTasks.confirmed"))
    } else if (confirmed) {
        Icon(
            Icons.Outlined.EventAvailable,
            contentDescription = t("contactsTasks.confirmed"),
            modifier = Modifier.size(IconSize.Small),
            tint = MaterialTheme.colorScheme.primary,
        )
    }
}

internal data class SheetOption(val id: String, val label: String, val fill: Color? = null)

/**
 * A titled list of 48dp rows in a sheet. [selected] rows carry a check; a
 * caller that wants single choice dismisses from [onPick], one that wants many
 * leaves the sheet up.
 */
@Composable
internal fun OptionSheet(
    title: String,
    options: List<SheetOption>,
    selected: Set<String>,
    onPick: (String) -> Unit,
    onDismiss: () -> Unit,
    emptyText: String? = null,
    footer: (@Composable () -> Unit)? = null,
) {
    val haptics = rememberHaptics()
    AppSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
            Text(
                title,
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
            )
            if (options.isEmpty() && emptyText != null) {
                Text(
                    emptyText,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                )
            }
            options.forEach { option ->
                val chosen = option.id in selected
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .clickable(role = Role.Button) {
                            haptics.tap()
                            onPick(option.id)
                        }
                        .padding(horizontal = 20.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (option.fill != null) {
                        Box(Modifier.size(10.dp).background(option.fill, CircleShape))
                    }
                    Text(
                        option.label,
                        style = MaterialTheme.typography.bodyLarge,
                        fontWeight = if (chosen) FontWeight.SemiBold else FontWeight.Normal,
                        modifier = Modifier.weight(1f),
                    )
                    if (chosen) {
                        Icon(
                            Icons.Outlined.Check,
                            contentDescription = t("thread.selected"),
                            tint = MaterialTheme.colorScheme.secondary,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                }
            }
            footer?.invoke()
            Spacer(Modifier.size(20.dp))
        }
    }
}

/** Priority choice as a sheet (detail row, bulk menu). */
@Composable
internal fun PrioritySheet(
    title: String,
    selected: String?,
    onPick: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val options = TaskPriority.CHOICES.map { SheetOption(it, t(TaskPriority.labelKey(it))) }
    OptionSheet(
        title = title,
        options = options,
        selected = setOfNotNull(selected),
        onPick = onPick,
        onDismiss = onDismiss,
    )
}

/**
 * Pick many labels, and invent one by typing its name. An id of "" marks a
 * label that does not exist yet; the caller creates it when it saves.
 */
@Composable
internal fun LabelPickerSheet(
    loadTags: suspend () -> List<Tag>,
    selected: List<TaskLabel>,
    onAdd: (TaskLabel) -> Unit,
    onRemove: (TaskLabel) -> Unit,
    onDismiss: () -> Unit,
) {
    var tags by remember { mutableStateOf<List<Tag>?>(null) }
    var input by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { tags = runCatching { loadTags() }.getOrDefault(emptyList()) }
    val haptics = rememberHaptics()
    val inputName = t("contactsTasks.addOrCreateLabel")

    fun isSelected(label: TaskLabel) =
        selected.any { if (label.id.isEmpty()) it.id.isEmpty() && it.name.equals(label.name, true) else it.id == label.id }

    val known = tags.orEmpty().map { TaskLabel(it.id, it.name, it.color) }
    val all = known + selected.filter { picked -> known.none { it.id == picked.id } }
    val typed = input.trim()
    val match = all.firstOrNull { it.name.equals(typed, ignoreCase = true) }

    OptionSheet(
        title = t("contactsTasks.labels"),
        options = all.map { SheetOption(it.id.ifEmpty { "new:" + it.name }, it.name, tagFill(it.color)) },
        selected = all.filter { isSelected(it) }.map { it.id.ifEmpty { "new:" + it.name } }.toSet(),
        onPick = { id ->
            all.firstOrNull { it.id.ifEmpty { "new:" + it.name } == id }?.let { label ->
                if (isSelected(label)) onRemove(label) else onAdd(label)
            }
        },
        onDismiss = onDismiss,
        emptyText = if (tags == null) t("contactsTasks.loading") else t("contactsTasks.noLabelsYet"),
        footer = {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                BasicTextField(
                    value = input,
                    onValueChange = { input = it.take(40) },
                    singleLine = true,
                    textStyle = MaterialTheme.typography.bodyMedium.copy(
                        color = MaterialTheme.colorScheme.onSurface,
                    ),
                    cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                    decorationBox = { inner ->
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .background(MaterialTheme.colorScheme.surface, CircleShape)
                                .padding(horizontal = 16.dp),
                            contentAlignment = Alignment.CenterStart,
                        ) {
                            if (input.isEmpty()) {
                                Text(
                                    inputName,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            inner()
                        }
                    },
                    modifier = Modifier.weight(1f).semantics { contentDescription = inputName },
                )
                SecondaryButton(
                    enabled = typed.isNotEmpty(),
                    onClick = {
                        haptics.tap()
                        val existing = match
                        if (existing == null) onAdd(TaskLabel(id = "", name = typed))
                        else if (!isSelected(existing)) onAdd(existing)
                        input = ""
                    },
                    compact = true,
                ) { Text(t(if (match == null) "contactsTasks.createLabel" else "contactsTasks.addLabel")) }
            }
        },
    )
}

@Composable
private fun Stepper(value: Int, onChange: (Int) -> Unit, max: Int) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { onChange(value - 1) }, enabled = value > 1) {
            Icon(Icons.Outlined.Remove, contentDescription = t("contactsTasks.repeatFewer"), modifier = Modifier.size(IconSize.Default))
        }
        Text(
            "$value",
            style = MaterialTheme.typography.titleMedium,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(min = 28.dp),
        )
        IconButton(onClick = { onChange(value + 1) }, enabled = value < max) {
            Icon(Icons.Outlined.Add, contentDescription = t("contactsTasks.repeatMore"), modifier = Modifier.size(IconSize.Default))
        }
    }
}

/** The usual repeats in one press, the form for the rest, and a way to stop. */
@Composable
internal fun RepeatChoiceSheet(
    draft: RepeatDraft?,
    onPick: (RepeatDraft) -> Unit,
    onCustom: () -> Unit,
    onStop: () -> Unit,
    onDismiss: () -> Unit,
) {
    val current = draft?.let { set -> UsualRepeat.entries.firstOrNull { it.matches(set) } }
    val options = buildList {
        UsualRepeat.entries.forEach { add(SheetOption(it.name, t(it.labelKey))) }
        add(SheetOption(CUSTOM_REPEAT, t("contactsTasks.repeatCustom")))
        if (draft != null) add(SheetOption(STOP_REPEAT, t("contactsTasks.repeatStop")))
    }
    OptionSheet(
        title = t("contactsTasks.repeat"),
        options = options,
        selected = when {
            draft == null -> emptySet()
            else -> setOf(current?.name ?: CUSTOM_REPEAT)
        },
        onPick = { id ->
            when (id) {
                CUSTOM_REPEAT -> onCustom()
                STOP_REPEAT -> onStop()
                else -> onPick(UsualRepeat.valueOf(id).draft.copy(remindCustomer = draft?.remindCustomer))
            }
        },
        onDismiss = onDismiss,
    )
}

/** Everything a repeat can say. [countsFrom] is the due day, or today without one. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun RepeatSheet(
    initial: RepeatDraft,
    countsFrom: LocalDate,
    /** The task already repeats, so it can be paused. */
    existing: Boolean,
    onSave: (RepeatDraft) -> Unit,
    onDismiss: () -> Unit,
    /** Who each visit can be texted to, empty when their name isn't known. */
    textingCustomer: String? = null,
) {
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()
    var draft by remember { mutableStateOf(initial) }
    var pickingEnd by remember { mutableStateOf(false) }
    val schedule = draft.kind == RepeatKind.SCHEDULE
    val problem = draft.problem
    // With none picked it repeats on the day it starts, so that day shows as picked.
    val weekdays = draft.weekdays.ifEmpty { setOf(countsFrom.dayOfWeek.value) }

    AppSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 20.dp, end = 20.dp, bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(t("contactsTasks.repeat"), style = MaterialTheme.typography.titleLarge, modifier = Modifier.asHeading())

            SegmentedControl(
                segments = listOf(
                    Segment(RepeatKind.SCHEDULE, t("contactsTasks.repeatKindSchedule")),
                    Segment(RepeatKind.AFTER_DONE, t("contactsTasks.repeatKindAfterDone")),
                ),
                selected = draft.kind,
                onSelect = { kind ->
                    val unit = if (draft.unit in RepeatUnit.allowed(kind)) draft.unit else RepeatUnit.MONTH
                    draft = draft.copy(kind = kind, unit = unit)
                },
                fill = true,
                labelLines = 2,
            )

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalArrangement = Arrangement.spacedBy(wrappedGap()),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Text(t("contactsTasks.repeatEveryLabel"), style = MaterialTheme.typography.bodyLarge)
                Stepper(
                    value = draft.every,
                    onChange = { draft = draft.copy(every = it) },
                    max = 99,
                )
                SelectField(
                    options = RepeatUnit.allowed(draft.kind).map { SelectOption(it, repeatUnitWord(it, draft.every, locale)) },
                    selected = draft.unit,
                    onSelect = { draft = draft.copy(unit = it) },
                    label = t("contactsTasks.repeatEveryLabel"),
                )
            }

            if (schedule && draft.unit == RepeatUnit.WEEK) {
                val days = t("contactsTasks.repeatDays")
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(wrappedGap()),
                    modifier = Modifier.semantics { contentDescription = days },
                ) {
                    DayOfWeek.entries.forEach { day ->
                        val on = day.value in weekdays
                        ChoiceChip(
                            label = day.getDisplayName(TextStyle.SHORT, Locale.forLanguageTag(locale ?: "en")),
                            chosen = on,
                            onClick = {
                                haptics.tap()
                                val next = if (on) weekdays - day.value else weekdays + day.value
                                if (next.isNotEmpty()) draft = draft.copy(weekdays = next)
                            },
                        )
                    }
                }
            }
            if (schedule && draft.unit == RepeatUnit.MONTH) {
                SegmentedControl(
                    segments = listOf(
                        Segment(MonthlyMode.Date, t("contactsTasks.repeatOnDay", "date" to "${countsFrom.dayOfMonth}")),
                        Segment(
                            MonthlyMode.Nth,
                            t(
                                "contactsTasks.repeatOnNth",
                                "nth" to ordinalWord(nthOfMonth(countsFrom), locale),
                                "day" to weekdayName(countsFrom.dayOfWeek.value, locale),
                            ),
                        ),
                    ),
                    selected = draft.monthly,
                    onSelect = { draft = draft.copy(monthly = it) },
                    fill = true,
                    labelLines = 2,
                )
            }

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(wrappedGap()),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Text(t("contactsTasks.repeatEnds"), style = MaterialTheme.typography.bodyLarge)
                SelectField(
                    options = listOf(
                        SelectOption(RepeatEnd.NEVER, t("contactsTasks.repeatEndsNever")),
                        SelectOption(RepeatEnd.ON, t("contactsTasks.repeatEndsOn")),
                        SelectOption(RepeatEnd.AFTER, t("contactsTasks.repeatEndsAfter")),
                    ),
                    selected = draft.endKind,
                    onSelect = {
                        draft = draft.copy(endKind = it)
                        pickingEnd = it == RepeatEnd.ON && draft.endOn == null
                    },
                    label = t("contactsTasks.repeatEnds"),
                )
                if (draft.endKind == RepeatEnd.ON) {
                    SecondaryButton(onClick = { pickingEnd = true }, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text(
                            draft.endOn?.let { TimestampFormat.shortDate(it, locale, includeYear = true) }
                                ?: t("contactsTasks.repeatPickEndDate"),
                        )
                    }
                }
                if (draft.endKind == RepeatEnd.AFTER) {
                    Stepper(
                        value = draft.endAfter,
                        onChange = { draft = draft.copy(endAfter = it) },
                        max = 999,
                    )
                    Text(t("contactsTasks.repeatTimesLabel"), style = MaterialTheme.typography.bodyLarge)
                }
            }

            if (schedule && textingCustomer != null) {
                SwitchRow(
                    label = if (textingCustomer.isEmpty()) {
                        t("contactsTasks.repeatTextEveryVisit")
                    } else {
                        t("contactsTasks.repeatTextCustomer", "name" to textingCustomer)
                    },
                    checked = draft.remindCustomer == true,
                    onChange = { draft = draft.copy(remindCustomer = it) },
                )
            }
            if (existing) {
                SwitchRow(t("contactsTasks.repeatPause"), draft.paused) { draft = draft.copy(paused = it) }
            }

            InlineError(problem?.let { t(it) })
            Button(
                onClick = {
                    haptics.confirm()
                    onSave(draft)
                },
                enabled = problem == null,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text(t("contactsTasks.repeatApply")) }
        }
    }

    if (pickingEnd) {
        DayPicker(
            day = (draft.endOn ?: countsFrom).toString(),
            earliest = countsFrom,
            onPick = {
                draft = draft.copy(endOn = LocalDate.parse(it))
                pickingEnd = false
            },
            onDismiss = { pickingEnd = false },
        )
    }
}

/** The whole row turns the switch. */
@Composable
internal fun SwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    val haptics = rememberHaptics()
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .toggleable(checked, role = Role.Switch) {
                haptics.tap()
                onChange(it)
            },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = null)
    }
}

/** The ask before an edit or delete on a repeating task: this one, or this and later ones. */
@Composable
internal fun ScopeDialog(
    title: String,
    thisLabel: String,
    futureLabel: String,
    onPick: (TaskScope) -> Unit,
    onDismiss: () -> Unit,
    question: String? = null,
) {
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = question?.let { { Text(it) } },
        confirmButton = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val wide = Modifier.fillMaxWidth()
                Button(onClick = { onPick(TaskScope.This) }, modifier = wide) { Text(thisLabel) }
                SecondaryButton(onClick = { onPick(TaskScope.Future) }, modifier = wide) { Text(futureLabel) }
                SecondaryButton(onClick = onDismiss, modifier = wide) { Text(t("common.cancel")) }
            }
        },
    )
}

/** The only thing asked before a task goes to the Trash, because "delete" can mean two things here. */
@Composable
internal fun DeleteScopeDialog(onPick: (TaskScope) -> Unit, onDismiss: () -> Unit) = ScopeDialog(
    title = t("contactsTasks.deleteScopeTitle"),
    thisLabel = t("contactsTasks.deleteScopeThis"),
    futureLabel = t("contactsTasks.deleteScopeFuture"),
    onPick = onPick,
    onDismiss = onDismiss,
)

/** #713: one checklist for adding and removing a label across a selection. */
@Composable
internal fun BulkLabelSheet(
    title: String,
    loadTags: suspend () -> List<Tag>,
    /** Null when the selected rows are not all loaded. */
    selectedLabelIds: List<List<String>>?,
    onAdd: (Tag) -> Unit,
    onRemove: (Tag) -> Unit,
    onDismiss: () -> Unit,
) {
    var tags by remember { mutableStateOf<List<Tag>?>(null) }
    LaunchedEffect(Unit) { tags = runCatching { loadTags() }.getOrDefault(emptyList()) }
    val haptics = rememberHaptics()
    AppSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
            Text(
                title,
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
            )
            val list = tags
            if (list.isNullOrEmpty()) {
                Text(
                    if (list == null) t("contactsTasks.loading") else t("contactsTasks.noLabelsYet"),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                )
            }
            list.orEmpty().forEach { tag ->
                val state = tagSelectionState(selectedLabelIds, tag.id)
                val fill = tagFill(tag.color)
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .clickable(role = Role.Checkbox) {
                            haptics.tap()
                            if (tagToggleAction(state) == "remove") onRemove(tag) else onAdd(tag)
                        }
                        .padding(horizontal = 12.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    // The row is the click target; the box only shows state.
                    TriStateCheckbox(
                        state = when (state) {
                            TagSelectionState.All -> ToggleableState.On
                            TagSelectionState.None -> ToggleableState.Off
                            else -> ToggleableState.Indeterminate
                        },
                        onClick = null,
                    )
                    if (fill != null) {
                        Box(Modifier.size(10.dp).background(fill, CircleShape))
                    }
                    Text(
                        tag.name,
                        style = MaterialTheme.typography.bodyLarge,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            Spacer(Modifier.size(20.dp))
        }
    }
}
