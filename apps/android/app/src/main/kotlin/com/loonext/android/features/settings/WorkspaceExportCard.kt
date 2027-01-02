package com.loonext.android.features.settings

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Below this a size tells nobody anything, and the spreadsheets are not counted in it. */
private const val SIZE_WORTH_SAYING = 1_000_000L

/**
 * Taking a copy of the whole workspace, as one zip file. The row says where it stands, and
 * opens what can be done about it.
 */
@Composable
internal fun WorkspaceExportRow(scope: SettingsScope) {
    var isOpen by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var latest by remember(scope.companyId) { mutableStateOf<LoadState<DataExport?>>(LoadState.Loading) }
    var reads by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val context = LocalContext.current

    LaunchedEffect(scope.companyId, reads) {
        pollExports(
            fetch = { scope.repo.dataExports(scope.companyId, "workspace").data.take(1) },
            onRows = { latest = LoadState.Ready(it.firstOrNull()) },
            onFailed = { latest = LoadState.Failed(it.userMessage(locale)) },
        )
    }

    fun whileBusy(work: suspend () -> Unit) {
        busy = true
        error = null
        coroutines.launch {
            try {
                work()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                busy = false
            }
        }
    }

    fun start() = whileBusy {
        val started = scope.repo.startWorkspaceExport(scope.companyId)
        latest = LoadState.Ready(DataExport(id = started.export_id, status = "pending"))
        reads++
        isOpen = false
        haptics.confirm()
    }

    fun download(id: String, index: Int) = whileBusy {
        val linked = scope.repo.exportWithLinks(scope.companyId, id)
        val file = linked.files.getOrNull(index)
        if (file == null) reads++ else openExternal(context, file.url)
    }

    val row = (latest as? LoadState.Ready)?.value
    val files = row?.files.orEmpty()
    val isMaking = row != null && anyInFlight(listOf(row))
    SettingsRowAnchor("export-data") {
        ItemRow(
            t("settingsMore.exportDataTitle"),
            modifier = if (isMaking) Modifier.announcesChanges() else Modifier,
            detail = when {
                isMaking -> t("settingsMore.exportDataBuilding")
                files.isNotEmpty() -> t(
                    "settingsMore.exportDataKept",
                    "made" to TimestampFormat.calendarDate(row?.completed_at, locale),
                    "deleted" to TimestampFormat.calendarDate(row?.expires_at, locale),
                )
                row?.status == "failed" -> t("settingsMore.exportDataFailed")
                else -> (latest as? LoadState.Failed)?.message
            }?.let(::plain),
            onOpen = if (isMaking) null else ({ isOpen = true }),
        )
    }
    if (!isOpen || isMaking) return
    SettingSheet(
        title = t("settingsMore.exportDataTitle"),
        body = if (files.isEmpty()) plain(t("settingsMore.exportDataDescription")) else null,
        onDismiss = { isOpen = false },
    ) {
        ButtonFlow {
            files.forEachIndexed { index, file ->
                DownloadButton(file, number = index + 1, total = files.size, enabled = !busy) {
                    row?.let { download(it.id, index) }
                }
            }
            if (files.isEmpty()) {
                Button(onClick = ::start, enabled = !busy) { Text(t("settingsMore.exportDataAction")) }
            }
        }
        if (files.isNotEmpty()) {
            // Not one more download.
            HorizontalDivider(Modifier.padding(vertical = 12.dp))
            SecondaryButton(onClick = ::start, enabled = !busy) { Text(t("settingsMore.exportDataAgain")) }
        }
        InlineError(error)
    }
}

/** A workspace too big for one zip has a button for each part of it. */
@Composable
private fun DownloadButton(
    file: DataExportFile,
    number: Int,
    total: Int,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    if (total == 1) {
        Button(onClick = onClick, enabled = enabled) { Text(downloadLabel(file)) }
        return
    }
    SecondaryButton(onClick = onClick, enabled = enabled) {
        Text(
            t(
                "settingsMore.exportDataDownloadPart",
                "number" to "$number",
                "total" to "$total",
                "size" to formatBytes(file.size_bytes ?: 0, LocalAppLocale.current),
            ),
        )
    }
}

@Composable
private fun downloadLabel(file: DataExportFile): String {
    val bytes = file.size_bytes ?: 0
    return if (bytes < SIZE_WORTH_SAYING) {
        t("settingsMore.exportDataDownload")
    } else {
        t("settingsMore.exportDataDownloadSize", "size" to formatBytes(bytes, LocalAppLocale.current))
    }
}
