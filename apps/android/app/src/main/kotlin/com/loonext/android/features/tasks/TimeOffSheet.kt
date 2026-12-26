package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.FieldLabel
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import java.time.LocalDate

/** The days somebody is away: press one, or the first and the last. [startWith] is whose are open first. */
@Composable
internal fun TimeOffSheet(
    opened: PlannerWeek,
    /** Whose days off can be changed here: everybody's, or only one's own. */
    people: List<PlannerPerson>,
    startWith: String,
    busy: Boolean,
    error: String?,
    loadWeek: suspend (LocalDate) -> PlannerWeek,
    onDismiss: () -> Unit,
    onSave: (person: PlannerPerson, from: String, to: String) -> Unit,
    onRemove: (PlannerPerson, TimeOff) -> Unit,
    /** Null for somebody who can't change people's hours. */
    onHours: ((PlannerPerson) -> Unit)?,
) {
    val locale = LocalAppLocale.current
    val more = remember { mutableStateMapOf<String, PlannerWeek>() }
    var picked by remember { mutableStateOf(emptyList<String>()) }
    var chosen by remember { mutableStateOf(startWith) }
    val person = people.firstOrNull { it.id == chosen } ?: people.firstOrNull() ?: return
    val coming = person.time_off.filter { it.to >= opened.today }
    val teammate = t("contactsTasks.teammate")
    fun label(from: String, to: String): String {
        val (first, last) = LocalDate.parse(from) to LocalDate.parse(to)
        return if (first == last) TimestampFormat.weekdayDate(first, false, locale) else TimestampFormat.dayRange(first, last, locale)
    }
    PlannerSheet(
        t("contactsTasks.planTimeOff"),
        onDismiss,
        footer = {
            InlineError(error)
            Button(
                onClick = { onSave(person, picked.first(), picked.last()) },
                enabled = !busy && picked.isNotEmpty(),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) {
                Text(
                    if (picked.isEmpty()) t("common.save")
                    else t("contactsTasks.planTimeOffSave", "days" to label(picked.first(), picked.last())),
                )
            }
            if (onHours != null) {
                SecondaryButton(onClick = { onHours(person) }, enabled = !busy, compact = true) { Text(t("contactsTasks.planWeeklyHours")) }
            }
        },
    ) {
        if (people.size > 1) {
            Column {
                FieldLabel(t("contactsTasks.planWho"))
                SelectField(
                    options = people.map { SelectOption(it.id, it.name ?: teammate) },
                    selected = person.id,
                    onSelect = { chosen = it; picked = emptyList() },
                    label = t("contactsTasks.planWho"),
                    fillWidth = true,
                )
            }
        }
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
        if (coming.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (off in coming) TimeOffRow(label(off.from, off.to), enabled = !busy) { onRemove(person, off) }
            }
        }
    }
}

@Composable
private fun TimeOffRow(days: String, enabled: Boolean, onRemove: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(MaterialTheme.shapes.medium).awayStripes().padding(start = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        AwayWords(days)
        IconButton(onClick = onRemove, enabled = enabled) {
            Icon(Icons.Outlined.DeleteOutline, contentDescription = t("contactsTasks.planTimeOffRemove", "days" to days))
        }
    }
}
