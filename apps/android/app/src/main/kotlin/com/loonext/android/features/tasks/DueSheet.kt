package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.EventBusy
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.Button
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.TimePickerSheet
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.wrappedGap
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneOffset

private val USUAL_START: LocalTime = LocalTime.of(9, 0)

/** Picks when a task is due. A day and then a time is one change, saved once when the sheet closes. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun DueSheet(
    due: TaskDue?,
    today: LocalDate,
    onSave: (TaskDue?) -> Unit,
    onDismiss: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val zone = LocalWorkspaceZone.current
    val haptics = rememberHaptics()
    val calendar = rememberDatePickerState(
        initialSelectedDateMillis = due?.day?.toUtcMillis(),
        initialDisplayedMonthMillis = (due?.day ?: today).toUtcMillis(),
    )
    var time by remember { mutableStateOf(due?.time) }
    var pickingTime by remember { mutableStateOf(false) }

    fun close(next: TaskDue?) {
        onDismiss()
        if (next != due) onSave(next)
    }
    fun draft() = calendar.selectedDateMillis?.let { TaskDue(utcDay(it), time) }

    AppSheet(
        onDismissRequest = { close(draft()) },
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 16.dp)) {
            Text(
                t("contactsTasks.dueDate"),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp).asHeading(),
            )
            FlowRow(
                Modifier.padding(horizontal = 20.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                quickDueDays(today).forEach { (choice, day) ->
                    SecondaryButton(
                        onClick = {
                            haptics.tap()
                            close(dueOnDay(day, time, LocalDateTime.now(zone)))
                        },
                        contentPadding = PaddingValues(horizontal = 14.dp),
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) { Text(t(choice.labelKey)) }
                }
            }
            DatePicker(
                state = calendar,
                title = null,
                headline = null,
                showModeToggle = false,
                colors = DatePickerDefaults.colors(containerColor = Color.Transparent),
            )
            FlowRow(
                Modifier.padding(horizontal = 20.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(wrappedGap()),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                val chosen = time
                val clock = chosen?.let { TimestampFormat.clock(it, locale) }
                val label = t("contactsTasks.dueTime")
                IconTextButton(
                    Icons.Outlined.Schedule,
                    clock ?: t("contactsTasks.addTime"),
                    onClick = { pickingTime = true },
                    modifier = if (clock == null) Modifier else Modifier.semantics { contentDescription = "$label: $clock" },
                )
                if (chosen != null) {
                    IconButton(onClick = { time = null }) {
                        Icon(
                            Icons.Outlined.Close,
                            contentDescription = t("contactsTasks.removeTime"),
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                }
                if (due != null) {
                    IconTextButton(Icons.Outlined.EventBusy, t("contactsTasks.removeDate"), onClick = { close(null) })
                }
            }
            ZoneLine(Modifier.padding(start = 20.dp, end = 20.dp, top = 4.dp))
            Button(
                onClick = { close(draft()) },
                modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 8.dp).heightIn(min = 48.dp),
            ) { Text(t("contactsTasks.done")) }
        }
    }

    if (pickingTime) {
        TimePickerSheet(
            title = t("contactsTasks.dueTime"),
            initial = time ?: USUAL_START,
            onDismiss = { pickingTime = false },
            onPick = {
                time = it
                if (calendar.selectedDateMillis == null) calendar.selectedDateMillis = today.toUtcMillis()
                pickingTime = false
            },
        )
    }
}

// The calendar works in UTC, so a day goes through it as a day and never lands on the one beside it.
private fun LocalDate.toUtcMillis(): Long = atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()

private fun utcDay(millis: Long): LocalDate = Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()
