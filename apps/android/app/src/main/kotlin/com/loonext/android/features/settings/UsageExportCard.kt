package com.loonext.android.features.settings

import com.loonext.android.core.model.allows
import com.loonext.android.ui.common.IconSize
import androidx.compose.foundation.layout.Arrangement
import com.loonext.android.ui.common.InlineError
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.MemberRole
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import com.loonext.android.core.time.TimestampFormat
import java.util.Locale
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// ---------------------------------------------------------------------------
// The shared rule, hand-ported.
// ---------------------------------------------------------------------------

/** The period the card opens on: two `yyyy-mm-dd` days, as the shared rule states them. */
data class UsageExportPeriod(val from: String, val to: String)

/**
 * Hand-port of `lastCompleteMonth` in `packages/shared/src/usage-export.ts`,
 * held to it by `ParityVectorsTest`.
 *
 * TAKES YEAR AND MONTH, NOT A DATE, and that is the portable part. The web
 * original subtracted 86_400_000ms from local midnight — a rule expressed in
 * milliseconds, which every port has to re-derive rather than translate. With
 * integers in and strings out there is nothing about a time zone crossing the
 * boundary, so the three clients can only agree.
 *
 * COMPLETE, not the current one: a bookkeeper reconciles a month that has
 * finished, and defaulting to a period still accruing produces a file that is
 * out of date before it finishes building.
 *
 * [YearMonth.lengthOfMonth] carries the full Gregorian leap rule, including the
 * century cases the shared vectors pin (2100 is not a leap year, 2000 is) — so
 * this port does not restate the rule, it asks the same question of the
 * platform calendar.
 */
fun lastCompleteMonth(year: Int, month: Int): UsageExportPeriod {
    // December rolls back to the previous year. Written out rather than reached
    // by modulo, because these two lines are what a reader checks first.
    val prevYear = if (month == 1) year - 1 else year
    val prevMonth = if (month == 1) 12 else month - 1
    val lastDay = YearMonth.of(prevYear, prevMonth).lengthOfMonth()
    // Locale.ROOT, not the reader's: `%02d` under a locale with its own digits
    // renders Arabic-Indic numerals, and the API is being handed a date rather
    // than a sentence.
    return UsageExportPeriod(
        from = String.format(Locale.ROOT, "%04d-%02d-01", prevYear, prevMonth),
        to = String.format(Locale.ROOT, "%04d-%02d-%02d", prevYear, prevMonth, lastDay),
    )
}

/** The words of `packages/shared/src/usage-export.ts`; `UsageExportCardTest` holds the two together. */
const val EXPORT_USAGE_ACTION_KEY = "settingsMore.exportUsageAction"
const val EXPORT_USAGE_NOTE_KEY = "settingsMore.exportUsageNote"

/**
 * A picked day, as the instant the API is asking for.
 *
 * A date control gives a DAY; `POST /v1/exports/usage` takes an ISO-8601
 * instant. Which instant is the whole question: `from` is the start of its day
 * and `to` is the END of its day, so a period typed "the 1st to the 30th"
 * includes the 30th — which is what anybody means by it, and what a month is.
 * Web resolves it exactly here (`T00:00:00` / `T23:59:59.999`), and matching it
 * is not a detail: the same period asked for from two clients has to export the
 * same data.
 *
 * The day is read in [zone] — the reader's own, as on web — and sent as UTC.
 */
internal fun usageExportFromInstant(day: String, zone: ZoneId): String =
    LocalDate.parse(day).atStartOfDay(zone).toInstant().isoUtc()

internal fun usageExportToInstant(day: String, zone: ZoneId): String =
    LocalDate.parse(day)
        .atTime(23, 59, 59, 999_000_000)
        .atZone(zone)
        .toInstant()
        .isoUtc()

private fun Instant.isoUtc(): String =
    DateTimeFormatter.ISO_INSTANT.format(this.atZone(ZoneOffset.UTC).toInstant())

private const val FAST_POLL_MILLIS = 3_000L
private const val SLOW_POLL_MILLIS = 15_000L

/** A minute of [FAST_POLL_MILLIS]: most exports are ready by then. */
private const val FAST_POLLS = 20

/** The statuses that mean the server is still working. */
private val IN_FLIGHT = setOf("pending", "running")

/** Is the server still building any of these? The whole stopping rule, in one place. */
internal fun anyInFlight(rows: List<DataExport>): Boolean =
    rows.any { it.status in IN_FLIGHT }

private fun pauseAfter(polls: Int): Long = if (polls < FAST_POLLS) FAST_POLL_MILLIS else SLOW_POLL_MILLIS

/**
 * Read the list, and keep reading ONLY while something is being built.
 *
 * Lifted out of the composable so the stopping rule can be tested at speed —
 * the pause is a parameter here and a few seconds in the card. What is
 * being guarded is not the number, it is the three ways out: nothing in flight,
 * a failed read, and cancellation. A loop that keeps asking forever is a cost
 * with no reader, on a phone, on somebody's battery and data.
 *
 * A failed read ENDS it rather than retrying. A server that just refused is not
 * more likely to agree in fifteen seconds, and a screen left open overnight
 * would turn one failure into thousands.
 */
internal suspend fun pollExports(
    pauseMillis: (polls: Int) -> Long = ::pauseAfter,
    fetch: suspend () -> List<DataExport>,
    onRows: (List<DataExport>) -> Unit,
    onFailed: (Throwable) -> Unit,
) {
    var polls = 0
    while (true) {
        val rows = try {
            fetch()
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            onFailed(cause)
            return
        }
        onRows(rows)
        if (!anyInFlight(rows)) return
        delay(pauseMillis(polls++))
    }
}

// ---------------------------------------------------------------------------
// The row and its sheet.
// ---------------------------------------------------------------------------

/**
 * #595: this workspace's metered usage for a period, as a file for whoever does the books.
 * `billing.manage` and not `contacts.bulk`: the file holds no customer data, and the bookkeeper
 * only has the first (#315).
 */
@Composable
fun UsageExportRow(scope: SettingsScope) {
    if (!MemberRole.has(scope.role, Capability.BILLING_MANAGE)) return
    var isOpen by rememberSaveable { mutableStateOf(false) }
    ItemRow(title = t(EXPORT_USAGE_ACTION_KEY), onOpen = { isOpen = true })
    if (isOpen) {
        SettingSheet(
            title = t(EXPORT_USAGE_ACTION_KEY),
            body = plain(t(EXPORT_USAGE_NOTE_KEY)),
            onDismiss = { isOpen = false },
        ) { UsageExportForm(scope) }
    }
}

/** Opens on the last complete month, so there is never an empty period to fill in. */
@Composable
private fun UsageExportForm(scope: SettingsScope) {
    val context = LocalContext.current
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current

    val initial = remember {
        val today = LocalDate.now()
        lastCompleteMonth(today.year, today.monthValue)
    }
    var from by rememberSaveable { mutableStateOf(initial.from) }
    var to by rememberSaveable { mutableStateOf(initial.to) }
    var isStarting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var picking by remember { mutableStateOf<PickTarget?>(null) }

    var exports by remember { mutableStateOf<List<DataExport>>(emptyList()) }
    var listError by remember { mutableStateOf<String?>(null) }
    var refreshKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(scope.companyId, refreshKey) {
        pollExports(
            fetch = { scope.repo.dataExports(scope.companyId, "usage_summary").data },
            onRows = {
                exports = it
                listError = null
            },
            onFailed = { listError = it.userMessage(locale) },
        )
    }

    fun start() {
        error = null
        isStarting = true
        coroutines.launch {
            try {
                val zone = ZoneId.systemDefault()
                val started = scope.repo.startUsageExport(
                    companyId = scope.companyId,
                    from = usageExportFromInstant(from, zone),
                    to = usageExportToInstant(to, zone),
                )
                haptics.confirm()
                if (started.already_building) {
                    scope.showMessage(AppStrings.translate(locale, "settingsMore.exportAlreadyBuilding"))
                }
                // Reads the list again and watches what was started.
                refreshKey++
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                isStarting = false
            }
        }
    }

    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        DayField(
            label = t("settingsMore.exportFrom"),
            day = from,
            modifier = Modifier.weight(1f),
            onClick = { picking = PickTarget.FROM },
        )
        DayField(
            label = t("settingsMore.exportTo"),
            day = to,
            modifier = Modifier.weight(1f),
            onClick = { picking = PickTarget.TO },
        )
    }
    InlineError(error)
    Spacer(Modifier.height(16.dp))
    Button(onClick = ::start, enabled = !isStarting) {
        Text(if (isStarting) t("settingsMore.starting") else t(EXPORT_USAGE_ACTION_KEY))
    }

    InlineError(listError)
    if (exports.isNotEmpty()) {
        Spacer(Modifier.height(12.dp))
        for (row in exports) {
            HorizontalDivider()
            ExportRow(row) { url -> openExternal(context, url) }
        }
    }

    picking?.let { target ->
        DayPicker(
            day = if (target == PickTarget.FROM) from else to,
            onDismiss = { picking = null },
            onPick = {
                if (target == PickTarget.FROM) from = it else to = it
                picking = null
            },
        )
    }
}

private enum class PickTarget { FROM, TO }

/**
 * One asked-for file.
 *
 * `GET /v1/exports` already returns only the kinds the caller may collect
 * (#581), so there is no role logic here — a second opinion about who may see
 * what is a second place for it to be wrong.
 */
@Composable
private fun ExportRow(row: DataExport, onDownload: (String) -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                requestedLabel(row) ?: t("settingsMore.export"),
                style = MaterialTheme.typography.bodyMedium,
            )
            ReadOnlyLine(statusLine(row, LocalAppLocale.current))
        }
        // A download appears only when there is something to download. A ready
        // export whose files have expired lists none, and the server says so by
        // sending an empty list rather than a link that 404s.
        val file = row.files.firstOrNull()
        if (file != null && row.allowed_actions.allows("download")) {
            SecondaryButton(onClick = { onDownload(file.url) }, compact = true) {
                Icon(
                    Icons.Outlined.Download,
                    contentDescription = null,
                    modifier = Modifier.size(IconSize.Default),
                )
                Spacer(Modifier.width(6.dp))
                Text(t("settingsMore.download"))
            }
        }
    }
}

/**
 * What the server is doing with this row, in the reader's words rather than the
 * column's.
 *
 * The locale is a defaulted PARAMETER rather than a composition read, because
 * this is a plain function with a test that calls it directly; the default is
 * English, which is exactly what every caller got before there was a choice.
 */
internal fun statusLine(row: DataExport, locale: String? = null): String {
    fun say(key: String) = AppStrings.translate(locale, key)
    return when (row.status) {
        "pending" -> say("settingsMore.exportQueued")
        "running" -> say("settingsMore.exportRunning")
        // The server's own sentence first: it knows what went wrong and this app
        // does not.
        "failed" -> row.error ?: say("settingsMore.exportFailed")
        "ready" ->
            if (row.files.isEmpty()) {
                say("settingsMore.exportExpired")
            } else {
                say("settingsMore.exportReady")
            }

        else -> row.status
    }
}

private fun requestedLabel(row: DataExport): String? {
    return TimestampFormat.label(row.requested_at, TimestampFormat.Style.LONG).ifEmpty { null }
}
