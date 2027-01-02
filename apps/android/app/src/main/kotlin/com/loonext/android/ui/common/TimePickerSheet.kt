package com.loonext.android.ui.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.i18n.t
import java.time.LocalTime

/** A clock that reads as the app writes its times: "5 PM", or "17 h" in French. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun rememberClockState(initial: LocalTime): TimePickerState = rememberTimePickerState(
    initialHour = initial.hour,
    initialMinute = initial.minute,
    is24Hour = LocalAppLocale.current == MessageLocale.FR_CA,
)

/** One time of day with no date, picked on the clock face. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TimePickerSheet(
    title: String,
    initial: LocalTime,
    onDismiss: () -> Unit,
    onPick: (LocalTime) -> Unit,
) {
    val time = rememberClockState(initial)
    AppSheet(onDismissRequest = onDismiss) {
        Column(
            Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, bottom = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // On a short phone the clock scrolls, and Save stays.
            Column(
                Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                TimePicker(state = time)
            }
            Button(onClick = { onPick(LocalTime.of(time.hour, time.minute)) }) {
                Text(t("common.save"))
            }
        }
    }
}
