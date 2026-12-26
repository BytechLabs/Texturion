package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch


/** What the server takes (SUPPORT_MESSAGE_MAX in packages/shared). */
private const val SUPPORT_MESSAGE_MAX = 4000

/**
 * Writes to us (D215). [about] names the notice the form was opened from, such as `usage_cap`,
 * and such a report may be sent without a word.
 */
@Composable
fun SupportMessageForm(
    graph: AppGraph,
    companyId: String,
    message: String,
    onMessageChange: (String) -> Unit,
    /** Takes the sentence that says where our reply goes. */
    onSent: (String) -> Unit,
    about: String? = null,
) {
    val locale = LocalAppLocale.current
    val label = t("settings.helpMessageTitle")
    var isSending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        OutlinedTextField(
            value = message,
            onValueChange = { onMessageChange(it.take(SUPPORT_MESSAGE_MAX)) },
            placeholder = { Text(t(if (about == null) "settings.helpMessageHint" else "settings.helpReportHint")) },
            enabled = !isSending,
            minLines = 4,
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
        )
        InlineError(error)
        Button(
            onClick = {
                isSending = true
                error = null
                // Leaving the page does not stop a message that is on its way.
                graph.appScope.launch(Dispatchers.Main.immediate) {
                    try {
                        val email = SettingsRepository(graph.api).sendSupportMessage(companyId, message.trim(), about)
                        onMessageChange("")
                        onSent(AppStrings.translate(locale, "settings.helpSent", mapOf("email" to email)))
                    } catch (cause: Exception) {
                        error = cause.userMessage(locale)
                    } finally {
                        isSending = false
                    }
                }
            },
            enabled = !isSending && (about != null || message.isNotBlank()),
        ) { Text(t(if (isSending) "settings.helpSending" else "settings.helpSend")) }
        ReadOnlyLine("${t("settings.helpReplyPromise")} ${t("settings.helpAttached")}")
    }
}

/** The same form over the page somebody was stuck on. */
@Composable
fun SupportMessageSheet(
    graph: AppGraph,
    companyId: String,
    title: String,
    about: String,
    showMessage: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var message by rememberSaveable { mutableStateOf("") }
    AppSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = MaterialTheme.colorScheme.background,
        closesOnTouch = message.isEmpty(),
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 20.dp, end = 20.dp, bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleLarge)
            SupportMessageForm(
                graph = graph,
                companyId = companyId,
                message = message,
                onMessageChange = { message = it },
                onSent = {
                    onDismiss()
                    showMessage(it)
                },
                about = about,
            )
        }
    }
}
