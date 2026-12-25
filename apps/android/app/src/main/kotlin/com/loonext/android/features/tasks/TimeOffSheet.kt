package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import java.time.LocalDate

/** The days somebody is away: press one, or the first and the last. */
@Composable
internal fun TimeOffSheet(
    opened: PlannerWeek,
    person: PlannerPerson,
    busy: Boolean,
    error: String?,
    loadWeek: suspend (LocalDate) -> PlannerWeek,
    onDismiss: () -> Unit,
    onSave: (from: String, to: String) -> Unit,
    onRemove: (TimeOff) -> Unit,
    /** Null for somebody who can't change people's hours. */
    onHours: (() -> Unit)?,
) {
    val locale = LocalAppLocale.current
    val more = remember { mutableStateMapOf<String, PlannerWeek>() }
    var picked by remember { mutableStateOf(emptyList<String>()) }
    fun label(from: String, to: String): String {
        val (first, last) = LocalDate.parse(from) to LocalDate.parse(to)
        return if (first == last) TimestampFormat.weekdayDate(first, false, locale) else TimestampFormat.dayRange(first, last, locale)
    }
    PlannerSheet(t("contactsTasks.planTimeOffTitle", "name" to (person.name ?: t("contactsTasks.teammate"))), onDismiss) {
        Text(
            t("contactsTasks.planTimeOffHint"),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        BookingDays(
            opened, more, loadWeek,
            people = listOf(person.id),
            dates = picked,
            isOpen = { it >= opened.today },
        ) { picked = daysPicked(picked, it) }
        if (person.time_off.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (off in person.time_off) TimeOffRow(label(off.from, off.to), enabled = !busy) { onRemove(off) }
            }
        }
        Column {
            InlineError(error)
            Button(
                onClick = { onSave(picked.first(), picked.last()) },
                enabled = !busy && picked.isNotEmpty(),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) {
                Text(
                    if (picked.isEmpty()) t("common.save")
                    else t("contactsTasks.planTimeOffSave", "days" to label(picked.first(), picked.last())),
                )
            }
            if (onHours != null) {
                SecondaryButton(onClick = onHours, enabled = !busy, compact = true) { Text(t("contactsTasks.planWeeklyHours")) }
            }
        }
    }
}

@Composable
private fun TimeOffRow(days: String, enabled: Boolean, onRemove: () -> Unit) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(Modifier.padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(days, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            IconButton(onClick = onRemove, enabled = enabled) {
                Icon(Icons.Outlined.Close, contentDescription = t("contactsTasks.planTimeOffRemove", "days" to days))
            }
        }
    }
}
