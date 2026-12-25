package com.loonext.android.features.settings

import androidx.compose.runtime.Composable
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView

/** Whether a caller nobody answered gets a text, and what it says. */
@Composable
internal fun MissedCallTextCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    SettingsCard(anchor = "missed-call-text-back", title = t("settings.textBackTitle")) {
        CompanySwitchRow(
            scope = scope,
            settingKey = "mctb_enabled",
            saved = company.mctb_enabled,
            onByDefault = false,
            label = t("settings.textBackSwitch"),
            supporting = t("settings.textBackSwitchHelp"),
            onCompanyUpdated = onCompanyUpdated,
        ) { on ->
            if (onlyHostedNumbers(company)) ReachNote(t("settings.callingHostedOnly"))
            if (!on) return@CompanySwitchRow
            AutoMessageForm(
                scope = scope,
                settingKey = "mctb_message",
                label = t("settings.textBackMessageLabel"),
                hint = t("settings.textBackHint"),
                saved = company.mctb_message,
                defaultText = defaultMessage(
                    company.locale,
                    "settings.textBackDefault",
                    company.mctb_message,
                    company.mctb_effective_message,
                ),
                onCompanyUpdated = onCompanyUpdated,
            ) { message ->
                // Sent with no contact name, because most of these callers are new.
                val preview = applyMergeFields(message, null, company.name)
                if (preview != message) {
                    PreviewBubble(label = t("settings.textBackPreviewLabel"), text = preview)
                }
            }
        }
    }
}
