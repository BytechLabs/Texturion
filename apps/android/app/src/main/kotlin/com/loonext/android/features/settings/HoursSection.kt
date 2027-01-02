package com.loonext.android.features.settings

import com.loonext.android.ui.common.BesideOrUnder
import com.loonext.android.ui.common.InlineError
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.DayHours
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.TimePickerSheet
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import java.time.LocalTime
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject

private val WEEKEND = setOf("sat", "sun")

/**
 * One weekday row's editable state.
 *
 * `internal`, not private: #307 gives a single NUMBER its own week, and a
 * second copy of this would have drifted from the workspace's the first time
 * either was touched.
 */
internal data class DayForm(
    val weekday: String,
    val enabled: Boolean,
    val open: String,
    val close: String,
)

internal fun toFormState(hours: Map<String, DayHours?>): List<DayForm> =
    WEEKDAY_KEYS.map { key ->
        val window = hours[key]
        DayForm(
            weekday = key,
            enabled = window != null,
            open = window?.open ?: "08:00",
            close = window?.close ?: "17:00",
        )
    }

/** Monday to Friday at the default times: the week offered before any hours are saved. */
internal fun usualWeek(): List<DayForm> =
    toFormState(emptyMap()).map { it.copy(enabled = it.weekday !in WEEKEND) }

/** When the business is open, the days it is closed, and who is on call (#157). */
@Composable
fun HoursSection(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    BusinessHoursCard(scope, company, onCompanyUpdated)
    ClosedDatesCard(scope, company, onCompanyUpdated)
    OnCallCard(scope, company)
}

@Composable
private fun BusinessHoursCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    val saved = remember(company.business_hours) { toFormState(company.business_hours) }
    val hoursSet = hasBusinessHours(company.business_hours)
    var days by remember(saved) { mutableStateOf(if (hoursSet) saved else usualWeek()) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val saves = rememberSaves(scope.graph)
    // #228: the save failure is written from a coroutine, outside composition.
    val locale = LocalAppLocale.current

    val dirty = days != saved
    val allValid = days.all { !it.enabled || isValidDayWindow(it.open, it.close) }
    // Reported from the coroutine the Save press starts, so it is read here.
    val savedMessage = t("settings.hoursSaved")

    fun patchDay(weekday: String, transform: (DayForm) -> DayForm) {
        days = days.map { if (it.weekday == weekday) transform(it) else it }
    }

    SettingsCard(
        anchor = "business-hours",
    ) {
        Column(Modifier.padding(vertical = 10.dp)) {
            if (!hoursSet) {
                Text(
                    if (canEdit) {
                        t("settings.hoursNotSet") + " " + t("settings.hoursUsualWeek")
                    } else {
                        t("settings.hoursNotSet")
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(bottom = 6.dp),
                )
            }
            if (hoursSet || canEdit) {
                days.forEach { day ->
                    WeekdayRow(
                        day = day,
                        enabled = canEdit && !saving,
                        onChange = { updated -> patchDay(day.weekday) { updated } },
                    )
                }
            }
            ReadOnlyLine(
                t(
                    "settings.hoursIntro",
                    "timezone" to TimestampFormat.timezoneName(company.timezone, locale),
                ),
                Modifier.padding(top = 8.dp),
            )
            if (!allValid) {
                ReadOnlyLine(t("settings.hoursInvalid"))
            }
            InlineError(error)
            if (canEdit) {
                if (dirty) {
                    Button(
                        onClick = {
                            error = null
                            saving = true
                            saves.launch {
                                try {
                                    val body = buildJsonObject {
                                        putJsonObject("business_hours") {
                                            days.forEach { day ->
                                                if (day.enabled) {
                                                    putJsonObject(day.weekday) {
                                                        put("open", day.open)
                                                        put("close", day.close)
                                                    }
                                                }
                                            }
                                        }
                                    }
                                    val updated = scope.repo.updateCompany(scope.companyId, body)
                                    onCompanyUpdated(updated)
                                    scope.showMessage(savedMessage)
                                } catch (cause: Exception) {
                                    saves.say(cause.userMessage(locale)) { error = it }
                                } finally {
                                    saving = false
                                }
                            }
                        },
                        enabled = allValid && !saving,
                        modifier = Modifier.padding(top = 10.dp),
                    ) { Text(if (saving) t("common.saving") else t("settings.hoursSaveAction")) }
                }
            } else {
                Spacer(Modifier.height(4.dp))
                ReadOnlyLine(t("settings.hoursReadOnly"))
            }
        }
    }
}

/**
 * One weekday, shared by the workspace's hours and a single line's (#307).
 *
 * The caller owns the list and decides what saving means, because the workspace
 * saves through the company route and a line saves through its own. This only
 * knows how to show a day: one line, with the two times behind the hours.
 */
@Composable
internal fun WeekdayRow(
    day: DayForm,
    enabled: Boolean,
    /** What a day off is called, which differs for a person and a business. */
    closedLabel: String = t("settings.hoursClosed"),
    onChange: (DayForm) -> Unit,
) {
    var isOpen by remember { mutableStateOf(false) }
    val name = weekdayLabel(day.weekday, LocalAppLocale.current)
    Column(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
        Row(Modifier.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
            Switch(
                checked = day.enabled,
                onCheckedChange = { onChange(day.copy(enabled = it)) },
                enabled = enabled,
                modifier = Modifier.semantics { contentDescription = name },
            )
            Spacer(Modifier.width(10.dp))
            val hours: @Composable () -> Unit = {
                if (day.enabled) {
                    DayHours(day, name, enabled, isOpen) { isOpen = !isOpen }
                } else {
                    Text(
                        closedLabel,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            BesideOrUnder(hours, Modifier.weight(1f), gap = 0.dp) { place ->
                Text(name, style = MaterialTheme.typography.bodyMedium, modifier = place)
            }
        }
        if (day.enabled && isOpen) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                TimeButton(
                    label = t("settings.hoursOpen"),
                    value = day.open,
                    enabled = enabled,
                    onChange = { onChange(day.copy(open = it)) },
                    modifier = Modifier.weight(1f),
                )
                Text(
                    t("settings.hoursTo"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 6.dp),
                )
                TimeButton(
                    label = t("settings.hoursClose"),
                    value = day.close,
                    enabled = enabled,
                    onChange = { onChange(day.copy(close = it)) },
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

/** A day's hours in one line. Pressing them opens the two times. */
@Composable
private fun DayHours(day: DayForm, name: String, enabled: Boolean, isOpen: Boolean, onToggle: () -> Unit) {
    val range = TimestampFormat.timeRange(LocalTime.parse(day.open), LocalTime.parse(day.close), LocalAppLocale.current)
    Row(
        Modifier.clip(MaterialTheme.shapes.small)
            .clickable(enabled = enabled, role = Role.Button, onClick = onToggle)
            .semantics { contentDescription = "$name, $range" }
            .heightIn(min = 48.dp).widthIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.End),
    ) {
        if (!isOpen) Text(range, style = MaterialTheme.typography.bodyMedium)
        Icon(
            if (isOpen) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}

/** One time, on a button that opens a clock. [label] says which time to a screen reader. */
@Composable
internal fun TimeButton(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    var picking by remember { mutableStateOf(false) }
    val time = LocalTime.parse(value)
    val clock = TimestampFormat.clock(time, LocalAppLocale.current)
    SecondaryButton(
        onClick = { picking = true },
        enabled = enabled,
        modifier = modifier.semantics { contentDescription = "$label $clock" },
    ) { Text(clock) }
    if (picking) {
        TimePickerSheet(
            title = label,
            initial = time,
            onDismiss = { picking = false },
            onPick = {
                picking = false
                onChange(it.toString())
            },
        )
    }
}
