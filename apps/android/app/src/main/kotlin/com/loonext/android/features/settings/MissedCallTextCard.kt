package com.loonext.android.features.settings

import androidx.compose.runtime.Composable
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView

/** Sent with no contact name, because most of these callers are new. */
internal val MISSED_CALL_TOKENS = listOf("business_name")

/** Whether a caller nobody answered gets a text, and what it says. */
@Composable
internal fun MissedCallTextCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    CompanySwitchCard(
        anchor = "missed-call-text-back",
        scope = scope,
        settingKey = "mctb_enabled",
        saved = company.mctb_enabled,
        onByDefault = false,
        label = t("settings.textBackSwitch"),
        supporting = t("settings.textBackSwitchHelp"),
        onCompanyUpdated = onCompanyUpdated,
    ) { on ->
        if (onlyHostedNumbers(company)) ReachNote(t("settings.callingHostedOnly"))
        if (!on) return@CompanySwitchCard
        AutoMessageForm(
            scope = scope,
            settingKey = "mctb_message",
            label = t("settings.textBackMessageLabel"),
            words = rememberMessageWords(MISSED_CALL_TOKENS, company.name),
            saved = company.mctb_message,
            defaultText = defaultMessage(
                company.locale,
                "settings.textBackDefault",
                company.mctb_message,
                company.mctb_effective_message,
            ),
            onCompanyUpdated = onCompanyUpdated,
        )
    }
}
