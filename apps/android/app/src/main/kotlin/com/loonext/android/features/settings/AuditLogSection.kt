package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Page
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.ListFilterButton
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.rememberCsvSave
import com.loonext.android.ui.common.userMessage
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** The log keeps a year, so older months are always empty. */
private const val MONTHS_KEPT = 12L

/** The "When" choice for the last seven days. Every other one is a month, as `2026-12`. */
internal const val AUDIT_LAST_WEEK = "7d"

/** The kinds of change the server can filter by, in the order they are offered. */
private val AUDIT_KINDS = listOf(
    "team" to "settingsMore.auditKindTeam",
    "customers" to "settingsMore.auditKindCustomers",
    "deletions" to "settingsMore.auditKindDeletions",
    "numbers" to "settingsMore.auditKindNumbers",
    "settings" to "settingsMore.auditKindSettings",
    "billing" to "settingsMore.auditKindBilling",
)

/** This month and the ones before it that can hold a change, newest first. */
internal fun auditMonths(today: LocalDate): List<YearMonth> =
    (0..MONTHS_KEPT).map { YearMonth.from(today).minusMonths(it) }

/** The `since` and `until` to ask the server for. `until` is not included in the window. */
internal fun auditWindow(period: String?, today: LocalDate, zone: ZoneId): Map<String, String> {
    fun start(day: LocalDate) = day.atStartOfDay(zone).toInstant().toString()
    if (period == null) return emptyMap()
    if (period == AUDIT_LAST_WEEK) return mapOf("since" to start(today.minusDays(6)))
    val month = YearMonth.parse(period)
    return mapOf("since" to start(month.atDay(1)), "until" to start(month.plusMonths(1).atDay(1)))
}

/** Who changed what in this workspace. The server writes each line (D190). */
@Composable
fun AuditLogSection(scope: SettingsScope) {
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    var actor by rememberSaveable { mutableStateOf<String?>(null) }
    var kind by rememberSaveable { mutableStateOf<String?>(null) }
    var period by rememberSaveable { mutableStateOf<String?>(null) }
    val filters = remember(actor, kind, period, locale) {
        mapOf("actor" to actor, "kind" to kind, "lang" to locale) +
            auditWindow(period, LocalDate.now(), ZoneId.systemDefault())
    }

    var members by remember { mutableStateOf<List<Member>>(emptyList()) }
    LaunchedEffect(scope.companyId) {
        try {
            members = scope.repo.members(scope.companyId).data
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // The list still loads, and says so itself when it cannot.
        }
    }

    // Kept per filter, so a page asked for before a filter changed never lands in the new list.
    var state by remember(filters) { mutableStateOf<LoadState<Page<AuditEntry>>>(LoadState.Loading) }
    var tries by remember { mutableIntStateOf(0) }
    LaunchedEffect(filters, tries) {
        state = LoadState.Loading
        state = try {
            LoadState.Ready(scope.repo.auditLog(scope.companyId, filters))
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }
    var loadingOlder by remember(filters) { mutableStateOf(false) }

    fun showOlder(shown: Page<AuditEntry>) {
        loadingOlder = true
        coroutines.launch {
            try {
                val older = scope.repo.auditLog(scope.companyId, filters, shown.next_cursor)
                state = LoadState.Ready(older.copy(data = shown.data + older.data))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                scope.showMessage(cause.userMessage(locale))
            } finally {
                loadingOlder = false
            }
        }
    }

    val exportedMessage = t("settingsMore.auditExported")
    val csv = rememberCsvSave(load = { scope.repo.auditLogCsv(scope.companyId, filters) }) { error ->
        scope.showMessage(error?.userMessage(locale) ?: exportedMessage)
    }

    val filterCount = listOfNotNull(actor, kind, period).size
    fun clearFilters() {
        actor = null
        kind = null
        period = null
    }

    val current = state
    val entries = (current as? LoadState.Ready)?.value?.data.orEmpty()
    // Kept while another filter loads, so the buttons do not blink away and back.
    var hasEntries by rememberSaveable { mutableStateOf(false) }
    if (entries.isNotEmpty()) hasEntries = true
    var isFiltering by remember { mutableStateOf(false) }

    AuditHeader(
        filterCount = filterCount,
        onFilter = { isFiltering = true }.takeIf { hasEntries || filterCount > 0 },
        onExport = { csv.start("audit-log.csv") }.takeIf { entries.isNotEmpty() },
        isExporting = csv.isSaving,
    )
    if (isFiltering) {
        SettingSheet(title = t("inbox.filterAction"), onDismiss = { isFiltering = false }) {
            Column(Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SelectField(
                    options = listOf(SelectOption<String?>(null, t("contactsTasks.everyone"))) +
                        members.map { SelectOption<String?>(it.user_id, it.display_name) },
                    selected = actor,
                    onSelect = { actor = it },
                    label = t("settingsMore.auditPerson"),
                    fillWidth = true,
                )
                SelectField(
                    options = listOf(SelectOption<String?>(null, t("settingsMore.auditAllChanges"))) +
                        AUDIT_KINDS.map { (value, label) -> SelectOption<String?>(value, t(label)) },
                    selected = kind,
                    onSelect = { kind = it },
                    label = t("settingsMore.auditChange"),
                    fillWidth = true,
                )
                SelectField(
                    options = listOf(
                        SelectOption<String?>(null, t("settingsMore.auditAnyTime")),
                        SelectOption<String?>(AUDIT_LAST_WEEK, t("settingsMore.auditLastWeek")),
                    ) + auditMonths(LocalDate.now()).map {
                        SelectOption<String?>(it.toString(), TimestampFormat.monthAndYear(it, locale))
                    },
                    selected = period,
                    onSelect = { period = it },
                    label = t("settingsMore.auditWhen"),
                    fillWidth = true,
                )
                if (filterCount > 0) {
                    SecondaryButton(onClick = ::clearFilters, modifier = Modifier.fillMaxWidth()) {
                        Text(t("contactsTasks.clearFilters"))
                    }
                }
            }
        }
    }

    when (current) {
        is LoadState.Loading -> SettingsSectionSkeleton(cards = 1)
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = { tries++ },
            modifier = Modifier.padding(vertical = 48.dp),
        )

        is LoadState.Ready -> {
            val page = current.value
            if (page.data.isEmpty()) {
                NoChanges(isFiltered = filterCount > 0, onClear = ::clearFilters)
                return
            }
            PaperCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
                page.data.forEachIndexed { index, entry ->
                    if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    AuditRow(entry, locale)
                }
                if (page.next_cursor != null) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    SecondaryButton(
                        onClick = { showOlder(page) },
                        enabled = !loadingOlder,
                        modifier = Modifier.align(Alignment.CenterHorizontally),
                        compact = true,
                    ) { Text(t("settingsMore.auditShowOlder")) }
                }
            }
        }
    }
}

/** What the log is, Filter, and Export in the menu. An empty log has neither of the two. */
@Composable
private fun AuditHeader(
    filterCount: Int,
    onFilter: (() -> Unit)?,
    onExport: (() -> Unit)?,
    isExporting: Boolean,
) {
    var isMenuOpen by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ReadOnlyLine(t("settingsMore.auditIntro"), Modifier.weight(1f))
        if (onFilter != null) ListFilterButton(filterCount, onClick = onFilter)
        if (onExport == null) return@Row
        Box {
            PaperIconButton(
                Icons.Outlined.MoreVert,
                t("thread.more"),
                onClick = { isMenuOpen = true },
                enabled = !isExporting,
            )
            ActionMenu(
                expanded = isMenuOpen,
                onDismiss = { isMenuOpen = false },
                actions = listOf(LineAction(t("contactsTasks.exportCsv"), onSelect = onExport)),
            )
        }
    }
}

@Composable
private fun AuditRow(entry: AuditEntry, locale: String) {
    Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
        // Selectable, because a line can name a phone number.
        SelectionContainer { Text(entry.summary, style = MaterialTheme.typography.bodyLarge) }
        Text(
            TimestampFormat.label(entry.occurred_at, TimestampFormat.Style.LONG, locale),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun NoChanges(isFiltered: Boolean, onClear: () -> Unit) {
    if (!isFiltered) {
        EmptyState(
            title = t("settingsMore.auditEmpty"),
            description = t("settingsMore.auditEmptyBody"),
            icon = Icons.Outlined.History,
        )
        return
    }
    EmptyState(
        title = t("settingsMore.auditNoMatch"),
        icon = Icons.Outlined.History,
        action = { SecondaryButton(onClick = onClear, compact = true) { Text(t("contactsTasks.clearFilters")) } },
    )
}
