package com.loonext.android.features.contacts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
import com.loonext.android.features.settings.DayField
import com.loonext.android.features.settings.DayPicker
import com.loonext.android.features.settings.openExternal
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.userMessage
import java.time.LocalDate
import java.time.ZoneOffset
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private enum class HistoryDay { FROM, TO }

/**
 * One customer's texts, photos and calls as one page, for a dispute or an insurance claim.
 * An export by anybody else is reported to the owner, so the dialog says so first.
 */
@Composable
internal fun ExportHistoryDialog(
    mutations: ContactMutations,
    companyId: String,
    contactId: String,
    isOwner: Boolean,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val locale = LocalAppLocale.current
    var hasDates by remember { mutableStateOf(false) }
    var from by remember { mutableStateOf(LocalDate.now().minusDays(30)) }
    var to by remember { mutableStateOf(LocalDate.now()) }
    var picking by remember { mutableStateOf<HistoryDay?>(null) }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun export() {
        pending = true
        error = null
        scope.launch {
            try {
                val link = mutations.historyLink(
                    companyId, contactId, locale,
                    from = from.takeIf { hasDates },
                    to = to.takeIf { hasDates },
                )
                openExternal(context, link.url)
                onDismiss()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                pending = false
            }
        }
    }

    when (picking) {
        HistoryDay.FROM -> DayPicker(
            day = from.toString(),
            onPick = {
                from = LocalDate.parse(it)
                to = maxOf(from, to)
                picking = null
            },
            onDismiss = { picking = null },
        )
        HistoryDay.TO -> DayPicker(
            day = to.toString(),
            onPick = {
                to = LocalDate.parse(it)
                picking = null
            },
            onDismiss = { picking = null },
            earliest = from,
        )
        null -> ConfirmDialog(
            title = t("recordMenu.exportHistory"),
            body = t(if (isOwner) "contactsTasks.exportHistoryNote" else "contactsTasks.exportHistoryNoteOwnerTold"),
            confirmLabel = t("contactsTasks.exportHistoryConfirm"),
            onConfirm = ::export,
            onDismiss = onDismiss,
            pending = pending,
            error = error,
            extraContent = {
                Spacer(Modifier.height(16.dp))
                SegmentedControl(
                    segments = listOf(
                        Segment(false, t("contactsTasks.exportAll")),
                        Segment(true, t("contactsTasks.exportDates")),
                    ),
                    selected = hasDates,
                    onSelect = { hasDates = it },
                    fill = true,
                )
                if (hasDates) {
                    Spacer(Modifier.height(16.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        DayField(
                            label = t("settingsMore.exportFrom"),
                            day = dayText(from, locale),
                            onClick = { picking = HistoryDay.FROM },
                            modifier = Modifier.weight(1f),
                        )
                        DayField(
                            label = t("settingsMore.exportTo"),
                            day = dayText(to, locale),
                            onClick = { picking = HistoryDay.TO },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            },
        )
    }
}

private fun dayText(day: LocalDate, locale: String): String =
    TimestampFormat.calendarDate("${day}T00:00:00Z", locale, ZoneOffset.UTC)
