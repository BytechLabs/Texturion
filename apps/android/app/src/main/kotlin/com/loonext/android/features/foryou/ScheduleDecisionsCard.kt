package com.loonext.android.features.foryou

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material3.Button
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ScheduleDecision
import com.loonext.android.core.model.ScheduleDecisionRequest
import com.loonext.android.core.model.ScheduleDecisionSnapshot
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.zoneNameId
import com.loonext.android.core.time.zoneOf
import com.loonext.android.core.time.workspaceNow
import com.loonext.android.features.tasks.formatWhen
import com.loonext.android.features.tasks.parseInstant
import com.loonext.android.features.tasks.taskClock
import com.loonext.android.features.tasks.visitWhen
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberMonthState
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Tasks whose calendar event somebody changed, answered one at a time. */
@Composable
internal fun ScheduleDecisionsCard(
    rows: List<ScheduleDecision>,
    onResolve: suspend (ScheduleDecision, ScheduleDecisionRequest) -> Unit,
    onOpenTask: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val now = workspaceNow()
    var pendingId by remember { mutableStateOf<String?>(null) }
    var failedId by remember { mutableStateOf<String?>(null) }
    var moving by remember { mutableStateOf<ScheduleDecision?>(null) }
    // The next one stays shut after an answer, so a second press can't answer that too.
    var openId by rememberSaveable { mutableStateOf(rows.singleOrNull()?.id) }

    fun resolve(row: ScheduleDecision, request: ScheduleDecisionRequest) {
        pendingId = row.id
        failedId = null
        scope.launch {
            try {
                onResolve(row, request)
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                failedId = row.id
            } finally {
                pendingId = null
            }
        }
    }

    PanelSection(t("calendarFeed.attentionTitle"), figure = rows.size.toString(), alert = t("calendarFeed.remindersStopped")) {
        Text(
            t("calendarFeed.remindersWait"),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp),
        )
        rows.forEachIndexed { index, row ->
            if (index > 0) RowDivider()
            ChangedTask(
                row,
                now = now,
                enabled = pendingId == null,
                failed = failedId == row.id,
                isOpen = openId == row.id,
                onToggle = { openId = row.id.takeIf { openId != it } },
                onOpenTask = { onOpenTask(row.task.id) },
                onMoved = { moving = row },
                onAnswer = { resolve(row, ScheduleDecisionRequest(it)) },
            )
        }
    }

    moving?.let { row ->
        row.zone?.let { zone ->
            MovedSchedulePicker(row.task.due_at, zone, onDismiss = { moving = null }) { instant ->
                moving = null
                resolve(row, ScheduleDecisionRequest("moved", instant.toString()))
            }
        }
    }
}

/** A task and what its calendar did. Pressed, it opens the answers, or the task when there are none. */
@Composable
private fun ChangedTask(
    row: ScheduleDecision,
    now: ZonedDateTime,
    enabled: Boolean,
    failed: Boolean,
    isOpen: Boolean,
    onToggle: () -> Unit,
    onOpenTask: () -> Unit,
    onMoved: () -> Unit,
    onAnswer: (String) -> Unit,
) {
    val provider = t(if (row.connection.provider == "google") "calendarFeed.googleProvider" else "calendarFeed.microsoftProvider")
    // Low on the page the answers open out of sight.
    var wasPressed by remember { mutableStateOf(false) }
    val place = remember { BringIntoViewRequester() }
    LaunchedEffect(isOpen) {
        if (!isOpen || !wasPressed) return@LaunchedEffect
        withFrameNanos { }
        place.bringIntoView()
    }
    val toggle = {
        wasPressed = true
        onToggle()
    }
    val press = if (row.takesAnswer) {
        Modifier
            .clickable(role = Role.Button, onClick = toggle)
            .semantics { if (isOpen) collapse { toggle(); true } else expand { toggle(); true } }
    } else {
        Modifier.clickable(onClick = onOpenTask)
    }
    Column(Modifier.fillMaxWidth().bringIntoViewRequester(place)) {
        Row(
            Modifier.fillMaxWidth().then(press).padding(start = 16.dp, end = 12.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(row.task.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                val time = row.ours?.let { timeRange(it, now, LocalAppLocale.current) }
                Text(
                    t(scheduleReason(row, time), "provider" to provider, "time" to time.orEmpty()),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Icon(
                when {
                    !row.takesAnswer -> Icons.AutoMirrored.Outlined.KeyboardArrowRight
                    isOpen -> Icons.Outlined.KeyboardArrowUp
                    else -> Icons.Outlined.KeyboardArrowDown
                },
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
        // The small buttons bring their own room, for a finger.
        if (isOpen && row.takesAnswer) {
            Column(
                Modifier.padding(start = 16.dp, end = 16.dp, bottom = 6.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Answers(row, provider, now, enabled, onOpenTask, onMoved, onAnswer)
                if (failed) {
                    Text(t("calendarFeed.resolutionFailed"), color = MaterialTheme.colorScheme.error)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Answers(
    row: ScheduleDecision,
    provider: String,
    now: ZonedDateTime,
    enabled: Boolean,
    onOpenTask: () -> Unit,
    onMoved: () -> Unit,
    onAnswer: (String) -> Unit,
) {
    val openTask = @Composable { SecondaryButton(compact = true, onClick = onOpenTask) { Text(t("thread.openTask")) } }
    val versions = if (row.provider_condition == "conflict") row.ours?.let { ours -> row.theirs?.let { ours to it } } else null
    if (row.state == "conflict" && versions != null) {
        val (ours, theirs) = versions
        val isRetitled = ours.title != theirs.title
        if (row.differences.description) {
            Text(
                t("calendarFeed.conflictNotes"),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        TimeChoice(ours, isRetitled, t("calendarFeed.inLoonext"), now, enabled) { onAnswer("use_app") }
        TimeChoice(theirs, isRetitled, t("calendarFeed.inProvider", "provider" to provider), now, enabled) { onAnswer("use_calendar") }
        openTask()
        return
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
        if (row.state == "conflict") {
            SecondaryButton(enabled = enabled, compact = true, onClick = { onAnswer("use_app") }) {
                Text(t("calendarFeed.putBack", "provider" to provider))
            }
        } else {
            SecondaryButton(enabled = enabled && row.zone != null, compact = true, onClick = onMoved) {
                Text(t("calendarFeed.movedJob"))
            }
            SecondaryButton(enabled = enabled, compact = true, onClick = { onAnswer("cancelled") }) {
                Text(t("calendarFeed.cancelJob"))
            }
        }
        openTask()
    }
}

/** One of the two times a task has now. Pressing it keeps that one. */
@Composable
private fun TimeChoice(
    version: ScheduleDecisionSnapshot,
    isRetitled: Boolean,
    where: String,
    now: ZonedDateTime,
    enabled: Boolean,
    onPick: () -> Unit,
) {
    SecondaryButton(
        onClick = onPick,
        enabled = enabled,
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
    ) {
        Column(Modifier.weight(1f)) {
            timeRange(version, now, LocalAppLocale.current)?.let { Text(it.replaceFirstChar(Char::titlecase)) }
            if (isRetitled) Text(version.title)
            Text(where, style = MaterialTheme.typography.bodySmall)
        }
    }
}

/** "Fri 9 AM to 11 AM", on the clock that calendar keeps. */
private fun timeRange(version: ScheduleDecisionSnapshot, now: ZonedDateTime, locale: String?): String? {
    val zone = zoneOf(version.time_zone) ?: return null
    val there = now.withZoneSameInstant(zone)
    val start = visitWhen(version.start, there) ?: return null
    val end = visitWhen(version.end, there) ?: return null
    return AppStrings.translate(
        locale,
        "calendarFeed.timeRange",
        mapOf(
            // The end says it when the clock isn't this phone's.
            "start" to formatWhen(start, there, locale, phone = zone),
            "end" to (end.at?.takeIf { end.day == start.day }?.let { taskClock(it, locale) } ?: formatWhen(end, there, locale)),
        ),
    )
}

/** Whether there is anything to answer here. An event we can't follow is put right in the calendar. */
private val ScheduleDecision.takesAnswer: Boolean
    get() = when (state) {
        "conflict" -> "resolve_conflict" in allowed_actions
        "event_removed" -> "resolve_event_removed" in allowed_actions
        else -> false
    }

private val ScheduleDecision.zone: ZoneId?
    get() = zoneOf(ours?.time_zone ?: theirs?.time_zone ?: connection.time_zone)

private fun scheduleReason(row: ScheduleDecision, time: String?): String = when (row.state) {
    "conflict" -> when (row.provider_condition) {
        "event_removed" -> "calendarFeed.conflictGone"
        "refused" -> "calendarFeed.conflictUnusable"
        else -> "calendarFeed.conflictAsk"
    }
    "event_removed" -> if (time == null) "calendarFeed.removed" else "calendarFeed.removedFrom"
    else -> when (row.refusal?.code) {
        "all_day" -> "calendarFeed.refusedAllDay"
        "invalid_time" -> "calendarFeed.refusedTime"
        "invalid_title" -> "calendarFeed.refusedTitle"
        "unknown_time_zone" -> "calendarFeed.refusedZone"
        "description_too_long" -> "calendarFeed.refusedNotes"
        "outside_sync_window" -> "calendarFeed.refusedDate"
        "unsafe_meeting" -> "calendarFeed.refusedMeeting"
        "recurrence" -> "calendarFeed.refusedRepeats"
        else -> "calendarFeed.refusedUnknown"
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MovedSchedulePicker(due: String?, zone: ZoneId, onDismiss: () -> Unit, onPick: (Instant) -> Unit) {
    val starting = remember(due, zone) { parseInstant(due)?.atZone(zone) ?: ZonedDateTime.now(zone) }
    var pickedDate by remember { mutableStateOf<LocalDate?>(null) }
    val chosen = pickedDate
    if (chosen == null) {
        val dates = rememberMonthState(initialSelectedDateMillis = starting.toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
        DatePickerDialog(
            onDismissRequest = onDismiss,
            confirmButton = {
                Button(enabled = dates.selectedDateMillis != null, onClick = {
                    pickedDate = dates.selectedDateMillis?.let { Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate() }
                }) { Text(t("contactsTasks.next")) }
            },
            dismissButton = { SecondaryButton(onClick = onDismiss) { Text(t("common.cancel")) } },
        ) { DatePicker(state = dates) }
    } else {
        val time = rememberTimePickerState(initialHour = starting.hour, initialMinute = starting.minute)
        val local = LocalDateTime.of(chosen, LocalTime.of(time.hour, time.minute))
        val offsets = zone.rules.getValidOffsets(local)
        ConfirmDialog(
            title = t("calendarFeed.newDateLabel"),
            body = if (zone.rules.getOffset(starting.toInstant()) == ZoneId.systemDefault().rules.getOffset(starting.toInstant())) {
                null
            } else {
                t("calendarFeed.newDateTimeZone", "zone" to TimestampFormat.timezoneName(zone.id, LocalAppLocale.current))
            },
            confirmLabel = t("calendarFeed.saveMovedDate"),
            confirmEnabled = offsets.size == 1,
            onDismiss = onDismiss,
            onConfirm = { offsets.singleOrNull()?.let { onPick(local.toInstant(it)) } },
            extraContent = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    TimePicker(state = time)
                    if (offsets.size != 1) {
                        Text(t(if (offsets.isEmpty()) "calendarFeed.movedDateNonexistent" else "calendarFeed.movedDateAmbiguous"))
                    }
                }
            },
        )
    }
}
