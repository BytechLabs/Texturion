package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.BookingCorrection
import com.loonext.android.core.scheduled.ScheduledSend
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.features.thread.ScheduledTextChange
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.wrappedGap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.isActive

internal fun correctionLine(notice: BookingCorrection, locale: String): String =
    notice.recipient?.let { AppStrings.translate(locale, "contactsTasks.correctionQueued", mapOf("name" to it)) }
        ?: AppStrings.translate(locale, "contactsTasks.correctionQueuedAnonymous")

/**
 * The text a customer who was told the old time will get about the new one. It
 * goes a few minutes after the change unless it's stopped here.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun BookingCorrectionSheet(
    notice: BookingCorrection,
    graph: AppGraph,
    companyId: String,
    onClose: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val repository = remember(graph) { MessagingRepository(graph.api) }
    val locale = LocalAppLocale.current
    var draft by remember(notice.id) { mutableStateOf(notice.body) }
    var saving by remember(notice.id) { mutableStateOf(false) }
    var error by remember(notice.id) { mutableStateOf<String?>(null) }
    val changed = draft != notice.body
    val label = t("contactsTasks.correctionEdit")

    fun closeAfter(change: suspend () -> Unit) {
        saving = true
        graph.finish {
            try {
                change()
                if (scope.isActive) onClose()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
                if (!scope.isActive) graph.taskNotices.tryEmit(TaskNotice(cause.userMessage(locale)))
            } finally {
                saving = false
            }
        }
    }
    AppSheet(
        onDismissRequest = onClose,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        closesOnTouch = !changed,
    ) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                notice.recipient?.let { t("contactsTasks.correctionText", "name" to it) }
                    ?: t("contactsTasks.correctionTextAnonymous"),
                style = MaterialTheme.typography.titleMedium,
            )
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it.take(ScheduledSend.BODY_MAX) },
                enabled = !saving,
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
            )
            InlineError(error)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(wrappedGap()),
            ) {
                Button(
                    enabled = !saving && draft.isNotBlank(),
                    onClick = {
                        if (changed) {
                            closeAfter { repository.changeScheduledMessage(companyId, notice.id, ScheduledTextChange(body = draft)) }
                        } else {
                            onClose()
                        }
                    },
                ) { Text(t(if (changed) "common.save" else "common.close")) }
                SecondaryButton(
                    enabled = !saving,
                    onClick = { closeAfter { repository.cancelScheduledMessage(companyId, notice.id) } },
                ) { Text(t("contactsTasks.correctionCancel")) }
            }
        }
    }
}
