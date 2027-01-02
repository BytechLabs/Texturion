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

/** The switch for a workspace setting, saved the moment it is switched. */
@Composable
private fun rememberCompanySwitch(
    scope: SettingsScope,
    settingKey: String,
    saved: Boolean,
    onCompanyUpdated: (CompanyView) -> Unit,
): CardSwitch {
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
    return CardSwitch(on, SettingsRoleGate.canEditWorkspace(scope.role) && !saving, ::change)
}

/**
 * A card about one workspace setting that is on or off.
 *
 * [content] is what the switch opens, given where it stands now.
 */
@Composable
internal fun CompanySwitchCard(
    anchor: String,
    scope: SettingsScope,
    settingKey: String,
    saved: Boolean,
    onByDefault: Boolean,
    label: String,
    onCompanyUpdated: (CompanyView) -> Unit,
    supporting: String? = null,
    /** What goes out while it is on, on the card's one line until it is opened. */
    summary: String? = null,
    /** What needs somebody, given where the switch stands now. */
    notice: (@Composable (on: Boolean) -> Unit)? = null,
    content: @Composable (on: Boolean) -> Unit = {},
) {
    val toggle = rememberCompanySwitch(scope, settingKey, saved, onCompanyUpdated)
    SettingsCard(
        title = label,
        description = supporting,
        anchor = anchor,
        toggle = toggle,
        summary = summary?.takeIf { toggle.checked },
        notice = notice?.let { shown -> { shown(toggle.checked) } },
    ) {
        SettingChoiceNote(scope, settingKey, JsonPrimitive(saved), onOffLabel(onByDefault))
        content(toggle.checked)
    }
}

/** One such setting in a card that holds several. */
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
    val toggle = rememberCompanySwitch(scope, settingKey, saved, onCompanyUpdated)
    LabeledSwitchRow(
        label = label,
        supporting = supporting,
        checked = toggle.checked,
        onCheckedChange = toggle.onCheckedChange,
        enabled = toggle.enabled,
    )
    SettingChoiceNote(scope, settingKey, JsonPrimitive(saved), onOffLabel(onByDefault))
    content(toggle.checked)
}
