package com.loonext.android.features.settings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.CompanyView
import com.loonext.android.ui.common.userMessage
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * A workspace setting that is on or off, saved the moment it is switched.
 *
 * [content] is what the switch opens, given where it stands now.
 */
@Composable
internal fun CompanySwitchRow(
    scope: SettingsScope,
    settingKey: String,
    saved: Boolean,
    onByDefault: Boolean,
    label: String,
    onCompanyUpdated: (CompanyView) -> Unit,
    supporting: String? = null,
    content: @Composable (on: Boolean) -> Unit,
) {
    val locale = LocalAppLocale.current
    var on by remember(saved) { mutableStateOf(saved) }
    var saving by remember { mutableStateOf(false) }

    fun change(next: Boolean) {
        on = next
        saving = true
        // Outlives the screen, so pressing Back right after the switch keeps the change.
        scope.graph.appScope.launch(Dispatchers.Main.immediate) {
            try {
                val patch = buildJsonObject { put(settingKey, next) }
                onCompanyUpdated(scope.repo.updateCompany(scope.companyId, patch))
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                on = !next
                scope.showMessage(cause.userMessage(locale))
            } finally {
                saving = false
            }
        }
    }

    LabeledSwitchRow(
        label = label,
        supporting = supporting,
        checked = on,
        onCheckedChange = ::change,
        enabled = SettingsRoleGate.canEditWorkspace(scope.role) && !saving,
    )
    SettingChoiceNote(scope, settingKey, JsonPrimitive(saved), onOffLabel(onByDefault))
    content(on)
}
