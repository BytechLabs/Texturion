package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Download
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.OutlinedButton
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Below this a size tells nobody anything, and the spreadsheets are not counted in it. */
private const val SIZE_WORTH_SAYING = 1_000_000L

/** The height of a button, so the card keeps its size while the zip is being made. */
private val BUTTON_HEIGHT = 48.dp

/** Taking a copy of the whole workspace, as one zip file. */
@Composable
internal fun WorkspaceExportCard(scope: SettingsScope) {
    if (!MemberRole.has(scope.role, Capability.CONTACTS_BULK)) return

    var latest by remember(scope.companyId) { mutableStateOf<LoadState<DataExport?>>(LoadState.Loading) }
    var reads by remember { mutableIntStateOf(0) }
    var starting by remember { mutableStateOf(false) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current

    LaunchedEffect(scope.companyId, reads) {
        pollExports(
            fetch = { scope.repo.dataExports(scope.companyId, "workspace").data.take(1) },
            onRows = { latest = LoadState.Ready(it.firstOrNull()) },
            onFailed = { latest = LoadState.Failed(it.userMessage(locale)) },
        )
    }

    fun start() {
        starting = true
        coroutines.launch {
            try {
                val started = scope.repo.startWorkspaceExport(scope.companyId)
                latest = LoadState.Ready(DataExport(id = started.export_id, status = "pending"))
                reads++
                haptics.confirm()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                scope.showMessage(cause.userMessage(locale))
            } finally {
                starting = false
            }
        }
    }

    SettingsCard(
        anchor = "export-data",
        title = t("settingsMore.exportDataTitle"),
        description = t("settingsMore.exportDataDescription"),
    ) {
        val row = (latest as? LoadState.Ready)?.value
        when {
            row != null && anyInFlight(listOf(row)) -> Text(
                t("settingsMore.exportDataBuilding"),
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.heightIn(min = BUTTON_HEIGHT).wrapContentHeight(),
            )
            row != null && row.files.isNotEmpty() -> {
                Downloads(row)
                LinkButton(onClick = ::start, enabled = !starting, flush = true) {
                    Text(t("settingsMore.exportDataAgain"))
                }
            }
            else -> {
                InlineError((latest as? LoadState.Failed)?.message)
                if (row?.status == "failed") InlineError(t("settingsMore.exportDataFailed"))
                OutlinedButton(onClick = ::start, enabled = !starting && latest !is LoadState.Loading) {
                    Text(t("settingsMore.exportDataAction"))
                }
            }
        }
    }
}

@Composable
private fun Downloads(row: DataExport) {
    val context = LocalContext.current
    val locale = LocalAppLocale.current
    row.files.forEachIndexed { index, file ->
        OutlinedButton(onClick = { openExternal(context, file.url) }) {
            Icon(Icons.Outlined.Download, contentDescription = null, Modifier.size(IconSize.Default))
            Spacer(Modifier.width(6.dp))
            Text(downloadLabel(file.size_bytes ?: 0, index + 1, row.files.size))
        }
    }
    ReadOnlyLine(
        t(
            "settingsMore.exportDataKept",
            "made" to TimestampFormat.calendarDate(row.completed_at, locale),
            "deleted" to TimestampFormat.calendarDate(row.expires_at, locale),
        ),
    )
}

@Composable
private fun downloadLabel(bytes: Long, number: Int, total: Int): String {
    val size = formatBytes(bytes)
    return when {
        total > 1 -> t(
            "settingsMore.exportDataDownloadPart",
            "number" to number.toString(),
            "total" to total.toString(),
            "size" to size,
        )
        bytes < SIZE_WORTH_SAYING -> t("settingsMore.exportDataDownload")
        else -> t("settingsMore.exportDataDownloadSize", "size" to size)
    }
}
