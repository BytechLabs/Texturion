package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.HoursException
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.OutlinedButton
import com.loonext.android.ui.common.userMessage
import java.time.LocalDate
import java.time.ZoneId
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val NOTE_MAX_LENGTH = 200

private enum class ClosureDay { FIRST, LAST }

/**
 * #402 — the dates the weekly schedule cannot know about.
 *
 * Christmas Day falls on a Thursday. The schedule says Thursday 08:00-17:00,
 * so the product believed the shop was open and a homeowner with a burst pipe
 * got silence. An auto-reply matters MORE on a holiday than on an ordinary
 * evening: at 9pm on a Tuesday the customer knows why nobody replied, but on
 * Christmas Day silence is ambiguous, and they resolve that by calling
 * somebody else.
 *
 * Sits directly under the weekly hours it overrides — these dates only mean
 * anything as an exception to that schedule, and an owner looking for "we're
 * shut on Boxing Day" looks where they set their hours.
 *
 * Same copy as web and iOS, deliberately: a rule worded three ways is three
 * rules.
 */
@Composable
fun ClosedDatesCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    val coroutines = rememberCoroutineScope()
    // #228: the save failure is written from a coroutine, outside composition.
    val locale = LocalAppLocale.current
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var adding by remember { mutableStateOf(false) }

    val saved = company.business_hours_exceptions
    val today = todayIn(company.timezone)
    // A closure that is over stays saved for the record, and off the list.
    val upcoming = saved.filter { it.to >= today.toString() }.sortedBy { it.from }

    val removedMessage = t("settings.closedDatesRemoved")
    val addedMessage = t("settings.closedDatesAdded")

    fun commit(next: List<HoursException>, message: String, onSaved: () -> Unit = {}) {
        error = null
        saving = true
        coroutines.launch {
            try {
                val body = buildJsonObject {
                    put(
                        "business_hours_exceptions",
                        buildJsonArray {
                            next.forEach { entry ->
                                addJsonObject {
                                    put("from", entry.from)
                                    put("to", entry.to)
                                    // Closed all day. The weekly schedule
                                    // already handles the shape of a short day.
                                    put("hours", JsonNull)
                                    entry.note?.let { put("note", it) }
                                }
                            }
                        },
                    )
                }
                onCompanyUpdated(scope.repo.updateCompany(scope.companyId, body))
                scope.showMessage(message)
                onSaved()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    SettingsCard(
        anchor = "closed-dates",
        title = t("settings.closedDatesTitle"),
        description = t("settings.closedDatesIntro"),
    ) {
        for (entry in upcoming) {
            Row(
                Modifier.fillMaxWidth().padding(vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(
                        closureLabel(entry, today, locale),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    entry.note?.takeIf { it.isNotBlank() }?.let {
                        Text(
                            it,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                if (canEdit) {
                    LinkButton(
                        enabled = !saving,
                        onClick = { commit(saved.filter { it !== entry }, removedMessage) },
                    ) { Text(t("settings.closedDatesRemove")) }
                }
            }
        }

        when {
            adding -> ClosureForm(
                today = today,
                saving = saving,
                onSave = { commit(saved + it, addedMessage) { adding = false } },
                onCancel = {
                    error = null
                    adding = false
                },
            )

            canEdit -> OutlinedButton(
                onClick = { adding = true },
                enabled = !saving,
            ) { Text(t("settings.closedDatesAdd")) }

            upcoming.isEmpty() -> ReadOnlyLine(t("settings.closedDatesEmpty"))
        }
        InlineError(error)
    }
}

/** One closure. It starts as today only, and the last day follows the first. */
@Composable
private fun ClosureForm(
    today: LocalDate,
    saving: Boolean,
    onSave: (HoursException) -> Unit,
    onCancel: () -> Unit,
) {
    val locale = LocalAppLocale.current
    var first by remember { mutableStateOf(today) }
    var last by remember { mutableStateOf(today) }
    var note by remember { mutableStateOf("") }
    var picking by remember { mutableStateOf<ClosureDay?>(null) }

    Row(
        Modifier.fillMaxWidth().padding(top = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        DayField(
            label = t("settings.closedDatesFirstDay"),
            day = closureDay(first, today, locale),
            enabled = !saving,
            modifier = Modifier.weight(1f),
            onClick = { picking = ClosureDay.FIRST },
        )
        DayField(
            label = t("settings.closedDatesLastDay"),
            day = closureDay(last, today, locale),
            enabled = !saving,
            modifier = Modifier.weight(1f),
            onClick = { picking = ClosureDay.LAST },
        )
    }
    OutlinedTextField(
        value = note,
        onValueChange = { if (it.length <= NOTE_MAX_LENGTH) note = it },
        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
        singleLine = true,
        enabled = !saving,
        label = { Text(t("settings.closedDatesNoteLabel")) },
        placeholder = { Text(t("settings.closedDatesNotePlaceholder")) },
        supportingText = { Text(t("settings.closedDatesNoteHint")) },
    )
    Row(
        Modifier.padding(top = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Button(
            enabled = !saving,
            onClick = {
                onSave(
                    HoursException(
                        from = first.toString(),
                        to = last.toString(),
                        note = note.trim().ifEmpty { null },
                    ),
                )
            },
        ) { Text(if (saving) t("common.saving") else t("settings.closedDatesAdd")) }
        TextButton(onClick = onCancel, enabled = !saving) { Text(t("common.cancel")) }
    }

    when (picking) {
        null -> Unit
        ClosureDay.FIRST -> DayPicker(
            day = first.toString(),
            earliest = today,
            onDismiss = { picking = null },
            onPick = {
                val day = LocalDate.parse(it)
                last = lastDayAfter(day, first, last)
                first = day
                picking = null
            },
        )

        ClosureDay.LAST -> DayPicker(
            day = last.toString(),
            earliest = first,
            onDismiss = { picking = null },
            onPick = {
                last = LocalDate.parse(it)
                picking = null
            },
        )
    }
}

/** The last day once the first one moves: a one-day closure stays one day. */
internal fun lastDayAfter(newFirst: LocalDate, first: LocalDate, last: LocalDate): LocalDate =
    if (last == first || last.isBefore(newFirst)) newFirst else last

/** "Fri Dec 25", or "Fri Dec 25 to Mon Dec 28". The year shows only when it is not this one. */
internal fun closureLabel(entry: HoursException, today: LocalDate, locale: String?): String {
    fun day(value: String) =
        runCatching { closureDay(LocalDate.parse(value), today, locale) }.getOrDefault(value)
    if (entry.from == entry.to) return day(entry.from)
    return AppStrings.translate(
        locale,
        "settings.closedDatesRange",
        mapOf("from" to day(entry.from), "to" to day(entry.to)),
    )
}

private fun closureDay(date: LocalDate, today: LocalDate, locale: String?): String =
    TimestampFormat.weekdayDate(date, includeYear = date.year != today.year, locale = locale)

private fun todayIn(timezone: String): LocalDate =
    runCatching { LocalDate.now(ZoneId.of(timezone)) }.getOrElse { LocalDate.now() }
