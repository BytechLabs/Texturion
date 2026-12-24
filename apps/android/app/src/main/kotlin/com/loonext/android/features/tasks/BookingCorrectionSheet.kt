package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.BookingCorrection
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.scheduled.ScheduledSend
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch

internal fun correctionLine(notice: BookingCorrection, locale: String): String =
    notice.recipient?.let { AppStrings.translate(locale, "contactsTasks.correctionQueued", mapOf("name" to it)) }
        ?: AppStrings.translate(locale, "contactsTasks.correctionQueuedAnonymous")

/** A customer who was told the old time is about to be told the new one. The text can be changed or stopped. */
@Composable
internal fun BookingCorrectionSheet(
    notice: BookingCorrection,
    api: ApiClient,
    companyId: String,
    onClose: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val repository = remember(api) { MessagingRepository(api) }
    val locale = LocalAppLocale.current
    var draft by remember(notice.id) { mutableStateOf<String?>(null) }
    var saving by remember(notice.id) { mutableStateOf(false) }
    var error by remember(notice.id) { mutableStateOf<String?>(null) }

    fun submit(cancel: Boolean) {
        saving = true
        scope.launch {
            try {
                if (cancel) repository.cancelScheduledMessage(companyId, notice.id)
                else repository.rescheduleMessage(companyId, notice.id, body = draft)
                onClose()
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }
    AppSheet(onDismissRequest = onClose) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 12.dp)) {
            Text(correctionLine(notice, locale))
            val body = draft
            if (body != null) {
                OutlinedTextField(
                    value = body,
                    onValueChange = { draft = it.take(ScheduledSend.BODY_MAX) },
                    label = { Text(t("contactsTasks.correctionEdit")) },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryButton(compact = true, enabled = !saving && draft?.isBlank() != true, onClick = {
                    if (draft == null) draft = notice.body else submit(cancel = false)
                }) { Text(t(if (draft == null) "contactsTasks.correctionEdit" else "common.save")) }
                SecondaryButton(compact = true, enabled = !saving, onClick = { submit(cancel = true) }) {
                    Text(t("contactsTasks.correctionCancel"))
                }
                SecondaryButton(compact = true, onClick = onClose) { Text(t("common.close")) }
            }
        }
    }
}
