package com.loonext.android.features.settings

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.ui.common.userMessage
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * An automatic message with its own save button, shown once the words differ.
 *
 * [content] is anything to say about the message as it is being typed.
 */
@Composable
internal fun AutoMessageForm(
    scope: SettingsScope,
    settingKey: String,
    label: String,
    hint: String,
    /** The owner's own words, or null while the default goes out. */
    saved: String?,
    defaultText: String,
    saveLabel: String,
    savedNotice: String,
    onCompanyUpdated: (CompanyView) -> Unit,
    content: @Composable (message: String) -> Unit = {},
) {
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    val savedText = saved ?: defaultText
    var draft by remember(savedText) { mutableStateOf(savedText) }
    var saving by remember { mutableStateOf(false) }
    val custom = customMessage(draft, defaultText)

    fun save() {
        saving = true
        coroutines.launch {
            try {
                val patch = buildJsonObject { put(settingKey, custom) }
                onCompanyUpdated(scope.repo.updateCompany(scope.companyId, patch))
                scope.showMessage(savedNotice)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                scope.showMessage(cause.userMessage(locale))
            } finally {
                saving = false
            }
        }
    }

    Text(
        label,
        style = MaterialTheme.typography.labelLarge,
        modifier = Modifier.padding(top = 12.dp),
    )
    AutoMessageField(
        value = draft,
        defaultText = defaultText,
        maxLength = 1000,
        enabled = canEdit && !saving,
        onChange = { draft = it },
        hint = hint,
    )
    content(custom ?: defaultText)
    if (canEdit && custom != customMessage(savedText, defaultText)) {
        Button(
            onClick = ::save,
            enabled = !saving,
            modifier = Modifier.padding(top = 10.dp),
        ) { Text(if (saving) t("common.saving") else saveLabel) }
    }
}
