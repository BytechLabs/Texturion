package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Button
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.SecondaryButton
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/**
 * A day, as a control that opens the picker this app already uses everywhere
 * else (tasks, send-later, snooze). Not a new idiom, and not a free-text field:
 * a typed date is a validation problem the platform already solved. [day] is "2026-12-25".
 */
@Composable
internal fun DayField(
    label: String,
    day: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val locale = LocalAppLocale.current
    val shown = runCatching {
        TimestampFormat.shortDate(LocalDate.parse(day), locale, includeYear = true)
    }.getOrDefault(day)
    Column(modifier) {
        ReadOnlyLine(label)
        SecondaryButton(
            onClick = onClick,
            enabled = enabled,
            modifier = Modifier.fillMaxWidth(),
        ) { Text(shown) }
    }
}

/** [day] and what is picked are "2026-12-25". Days before [earliest] cannot be picked. */
@Composable
internal fun DayPicker(
    day: String,
    onPick: (String) -> Unit,
    onDismiss: () -> Unit,
    earliest: LocalDate = LocalDate.MIN,
) {
    // The picker works in UTC millis, so the day travels through it as a day
    // rather than as an instant that could land on either side of midnight.
    val initialMillis = runCatching {
        LocalDate.parse(day).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
    }.getOrNull()
    val state = rememberDatePickerState(
        initialSelectedDateMillis = initialMillis,
        selectableDates = object : SelectableDates {
            override fun isSelectableDate(utcTimeMillis: Long): Boolean =
                !utcDay(utcTimeMillis).isBefore(earliest)
        },
    )
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            Button(
                enabled = state.selectedDateMillis != null,
                onClick = {
                    val millis = state.selectedDateMillis ?: return@Button
                    onPick(utcDay(millis).toString())
                },
            ) { Text(t("settingsMore.useThisDay")) }
        },
        dismissButton = { SecondaryButton(onClick = onDismiss) { Text(t("common.cancel")) } },
    ) { DatePicker(state = state) }
}

private fun utcDay(millis: Long): LocalDate =
    Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()
