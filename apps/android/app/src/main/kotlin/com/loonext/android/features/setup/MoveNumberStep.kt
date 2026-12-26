package com.loonext.android.features.setup

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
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
import com.loonext.android.features.settings.LabeledSwitchRow
import com.loonext.android.features.settings.PortForm
import com.loonext.android.features.settings.PortFormFields
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.userMessage
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** The other carrier's account details, which it checks before letting the number go. */
@Composable
internal fun MoveNumberStep(
    repo: SettingsRepository,
    moving: MovingNumber,
    company: CompanyView,
    authorizedPerson: String,
    onBack: () -> Unit,
    onDone: () -> Unit,
    onSignOut: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val scope = rememberCoroutineScope()
    val idempotencyKey = remember { UUID.randomUUID().toString() }
    var form by remember { mutableStateOf(PortForm(entityName = company.name, authPersonName = authorizedPerson)) }
    var wantsTemporaryNumber by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val isWireless = moving.check.is_wireless

    fun save() {
        saving = true
        error = null
        scope.launch {
            try {
                repo.createPort(company.id, idempotencyKey, form.createBody(moving.e164, isWireless, wantsTemporaryNumber))
                onDone()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    SetupPage(t("setup.moveTitle", "number" to formatPhone(moving.e164)), onSignOut, onBack) {
        PortFormFields(
            form = form,
            onForm = { form = it },
            asksForPin = isWireless,
            country = moving.check.country ?: company.country,
            enabled = !saving,
        )
        if (!moving.check.messaging_capable) Note(t("settingsMore.mayNotText"))
        LabeledSwitchRow(
            label = t("settingsMore.wantBridge"),
            supporting = t("settingsMore.wantBridgeSupporting"),
            checked = wantsTemporaryNumber,
            onCheckedChange = { wantsTemporaryNumber = it },
            enabled = !saving,
            modifier = Modifier.padding(top = 8.dp),
        )
        InlineError(error)
        Button(
            onClick = ::save,
            modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
            enabled = !saving && form.isComplete(isWireless),
        ) { Text(t(if (saving) "setup.saving" else "setup.continue")) }
        Note(t("setup.moveNote"))
    }
}
