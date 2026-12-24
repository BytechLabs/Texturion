package com.loonext.android.features.settings

import androidx.compose.foundation.background
import com.loonext.android.ui.common.InlineError
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.features.compose.usSendApproved
import com.loonext.android.features.compose.usTextingOff
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.DayHours
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.TimePickerSheet
import com.loonext.android.ui.common.userMessage
import java.time.LocalTime
import kotlinx.coroutines.launch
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

/**
 * Business hours & away reply (#157): the per-weekday open/close grid with
 * enable switches, and the after-hours auto-reply with merge fields and a live
 * preview that matches the wire byte-for-byte.
 */
@Composable
fun HoursSection(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    BusinessHoursCard(scope, company, onCompanyUpdated)
    ClosedDatesCard(scope, company, onCompanyUpdated)
    AwayReplyCard(scope, company, onCompanyUpdated)
    // #460: under the away reply, whose words tell a customer what to text.
    EmergencyCard(scope, company, onCompanyUpdated)
    OnCallCard(scope)
    ReminderRulesCard(scope)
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
    val coroutines = rememberCoroutineScope()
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
        title = t("settings.hoursTitle"),
        description = t(
            "settings.hoursIntro",
            "timezone" to TimestampFormat.timezoneName(company.timezone, locale),
        ),
    ) {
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
                        coroutines.launch {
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
                                error = cause.userMessage(locale)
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

/** Whether customers are texted back while the business is closed, and with what. */
@Composable
private fun AwayReplyCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val locale = LocalAppLocale.current

    SettingsCard(anchor = "away-reply", title = t("settings.awayTitle")) {
        CompanySwitchRow(
            scope = scope,
            settingKey = "away_enabled",
            saved = company.away_enabled,
            onByDefault = false,
            label = t("settings.awayEnable"),
            onCompanyUpdated = onCompanyUpdated,
        ) { on ->
            if (!on) return@CompanySwitchRow
            // #721: with no hours set, only a closed date sends the reply.
            if (!hasBusinessHours(company.business_hours)) {
                ReachNote(t("settings.awayNoHours"))
            }
            // A reply to a US number is dropped without a trace until US texting
            // is approved, so the switch has to say so.
            if (!usSendApproved(company)) {
                ReachNote(
                    if (usTextingOff(company)) {
                        t("settings.awayUsTextingOff")
                    } else {
                        t("settings.awayUsPending")
                    },
                )
            }
            AutoMessageForm(
                scope = scope,
                settingKey = "away_message",
                label = t("settings.awayMessageLabel"),
                hint = t("settings.awayHint"),
                saved = company.away_message,
                defaultText = awayDefaultText(company),
                saveLabel = t("settings.awaySaveAction"),
                savedNotice = t("settings.awaySaved"),
                onCompanyUpdated = onCompanyUpdated,
            ) { message ->
                // {first_name} gets a sample name: the away reply does carry the contact's.
                val preview = applyMergeFields(message, SAMPLE_FIRST_NAME, company.name)
                if (preview != message) {
                    PreviewBubble(label = t("settings.awayPreviewLabel"), text = preview)
                }
                // With the emergency alert off, the Emergency card says so.
                if (company.emergency_keyword_enabled) {
                    EmergencyNotice(
                        awayEmergencyNotice(
                            emergencyEnabled = true,
                            awayMessage = message,
                            keywords = company.effectiveEmergencyWords,
                            locale = locale,
                        ),
                    )
                }
            }
        }
        if (!SettingsRoleGate.canEditWorkspace(scope.role)) {
            Spacer(Modifier.height(4.dp))
            ReadOnlyLine(t("settings.awayReadOnly"))
        }
    }
}

/** The product's own away message, in the language the business works in. */
internal fun awayDefaultText(company: CompanyView): String = defaultMessage(
    company.locale,
    "settings.awayDefault",
    company.away_message,
    company.away_effective_message,
)

/** Where the away message and the emergency alert disagree. */
@Composable
internal fun EmergencyNotice(notice: AwayEmergencyNotice?) {
    if (notice == null) return
    ReachNote(
        notice.text,
        tone = when (notice.tone) {
            AwayNoticeTone.Warn -> NoteTone.Warn
            AwayNoticeTone.Hint -> NoteTone.Neutral
        },
    )
}

/** A quiet message-bubble preview: exactly what the customer receives. */
@Composable
fun PreviewBubble(label: String, text: String, modifier: Modifier = Modifier) {
    Column(modifier.padding(top = 10.dp)) {
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(4.dp))
        Text(
            text,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    MaterialTheme.colorScheme.surfaceContainerHigh,
                    RoundedCornerShape(12.dp),
                )
                .padding(12.dp),
        )
    }
}

/**
 * One weekday, shared by the workspace's hours and a single line's (#307).
 *
 * Stateless on purpose: the caller owns the list and decides what saving
 * means, because the workspace saves through the company route and a line
 * saves through its own. This only knows how to show a day.
 */
@Composable
internal fun WeekdayRow(
    day: DayForm,
    enabled: Boolean,
    onChange: (DayForm) -> Unit,
) {
    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Switch(
                checked = day.enabled,
                onCheckedChange = { onChange(day.copy(enabled = it)) },
                enabled = enabled,
            )
            Spacer(Modifier.width(10.dp))
            Text(
                weekdayLabel(day.weekday, LocalAppLocale.current),
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.weight(1f),
            )
            if (!day.enabled) {
                Text(
                    t("settings.hoursClosed"),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        if (day.enabled) {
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
