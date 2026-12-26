package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.DropdownMenu
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.SecondaryButton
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
                Row(verticalAlignment = Alignment.CenterVertically) {
                    DownloadButton(row.files)
                    MakeAgainMenu(isEnabled = !starting, onMakeAgain = ::start)
                }
                ReadOnlyLine(
                    t(
                        "settingsMore.exportDataKept",
                        "made" to TimestampFormat.calendarDate(row.completed_at, locale),
                        "deleted" to TimestampFormat.calendarDate(row.expires_at, locale),
                    ),
                )
            }
            else -> {
                InlineError((latest as? LoadState.Failed)?.message)
                if (row?.status == "failed") InlineError(t("settingsMore.exportDataFailed"))
                SecondaryButton(onClick = ::start, enabled = !starting && latest !is LoadState.Loading) {
                    Text(t("settingsMore.exportDataAction"))
                }
            }
        }
    }
}

/** One button. A workspace too big for one zip opens a menu of its parts. */
@Composable
private fun DownloadButton(files: List<DataExportFile>) {
    val context = LocalContext.current
    var isOpen by remember { mutableStateOf(false) }
    Box {
        SecondaryButton(
            onClick = { if (files.size == 1) openExternal(context, files.single().url) else isOpen = true },
        ) {
            Icon(Icons.Outlined.Download, contentDescription = null, Modifier.size(IconSize.Default))
            Spacer(Modifier.width(6.dp))
            Text(if (files.size == 1) downloadLabel(files.single()) else t("settingsMore.exportDataDownload"))
        }
        DropdownMenu(expanded = isOpen, onDismissRequest = { isOpen = false }) {
            files.forEachIndexed { index, file ->
                DropdownMenuItem(
                    text = {
                        Text(
                            t(
                                "settingsMore.exportDataDownloadPart",
                                "number" to "${index + 1}",
                                "total" to "${files.size}",
                                "size" to formatBytes(file.size_bytes ?: 0),
                            ),
                        )
                    },
                    onClick = {
                        isOpen = false
                        openExternal(context, file.url)
                    },
                )
            }
        }
    }
}

@Composable
private fun MakeAgainMenu(isEnabled: Boolean, onMakeAgain: () -> Unit) {
    var isOpen by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { isOpen = true }, enabled = isEnabled) {
            Icon(Icons.Outlined.MoreVert, contentDescription = t("recordMenu.moreActions"))
        }
        RecordMenu(
            expanded = isOpen,
            onDismiss = { isOpen = false },
            actions = listOf(RecordAction("again", "settingsMore.exportDataAgain", ActionGroup.STATE)),
            onSelect = { _, _ -> onMakeAgain() },
        )
    }
}

@Composable
private fun downloadLabel(file: DataExportFile): String {
    val bytes = file.size_bytes ?: 0
    return if (bytes < SIZE_WORTH_SAYING) {
        t("settingsMore.exportDataDownload")
    } else {
        t("settingsMore.exportDataDownloadSize", "size" to formatBytes(bytes))
    }
}
