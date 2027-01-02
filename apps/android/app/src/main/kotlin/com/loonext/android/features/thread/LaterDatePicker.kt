package com.loonext.android.features.thread

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import com.loonext.android.core.i18n.t
import com.loonext.android.core.snooze.SnoozeTiming
import com.loonext.android.core.snooze.laterPresets
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberMonthState
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * "Pick a date…" under "Remind me later" (#293). It opens on the day of the first time
 * that was offered, never on an empty calendar, and comes back in the morning of the
 * day somebody picks. The reason is asked for only here, where they are already taking
 * their time: a ready made time stays one press.
 */
@Composable
internal fun LaterDatePicker(
    kind: String,
    onPick: (untilIso: String, note: String?) -> Unit,
    onDismiss: () -> Unit,
    zone: ZoneId = ZoneId.systemDefault(),
) {
    var note by remember { mutableStateOf("") }
    val first = laterPresets(kind, zone = zone).firstOrNull()?.at ?: (System.currentTimeMillis() + 3_600_000L)
    // The picker works in UTC midnights, so the day goes through the device's zone and back.
    val state = rememberMonthState(
        initialSelectedDateMillis = Instant.ofEpochMilli(first).atZone(zone).toLocalDate()
            .atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
    )
    DatePickerDialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = note.isBlank()),
        confirmButton = {
            Button(onClick = {
                val back = state.selectedDateMillis?.let { millis ->
                    Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()
                        .atTime(LocalTime.of(SnoozeTiming.MORNING_HOUR, 0)).atZone(zone).toInstant()
                }
                // A morning that has gone is refused by the server, so it is not sent.
                if (back != null && back.toEpochMilli() > System.currentTimeMillis()) {
                    onPick(back.toString(), note.trim().ifBlank { null })
                } else {
                    onDismiss()
                }
            }) { Text(t("thread.remindMe")) }
        },
        dismissButton = {
            SecondaryButton(onClick = onDismiss) { Text(t("common.cancel")) }
        },
    ) {
        DatePicker(state = state)
        OutlinedTextField(
            value = note,
            // The column's own limit.
            onValueChange = { if (it.length <= SnoozeTiming.NOTE_MAX) note = it },
            label = { Text(t("thread.whyOptional")) },
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp, vertical = 8.dp),
        )
    }
}
