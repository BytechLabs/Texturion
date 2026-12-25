package com.loonext.android.features.settings

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.ui.common.SecondaryButton

/** Whether customers are texted back while the business is closed, and with what. */
@Composable
internal fun AwayReplyCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
    onOpenHours: () -> Unit,
) {
    val locale = LocalAppLocale.current

    SettingsCard(anchor = "away-reply", title = t("settings.awayTitle")) {
        CompanySwitchRow(
            scope = scope,
            settingKey = "away_enabled",
            saved = company.away_enabled,
            onByDefault = false,
            label = t("settings.awayEnable"),
            onCompanyUpdated = onCompanyUpdated,
        ) { on ->
            if (!on) return@CompanySwitchRow
            // #721: with no hours set, only a closed date sends the reply.
            if (!hasBusinessHours(company.business_hours)) {
                ReachNote(t("settings.awayNoHours"))
                SecondaryButton(onClick = onOpenHours, modifier = Modifier.padding(top = 8.dp)) {
                    Text(t("settings.afterHoursSetHours"))
                }
            }
            AutoMessageForm(
                scope = scope,
                settingKey = "away_message",
                label = t("settings.awayMessageLabel"),
                hint = t("settings.awayHint"),
                saved = company.away_message,
                defaultText = awayDefaultText(company),
                onCompanyUpdated = onCompanyUpdated,
            ) { message ->
                // {first_name} gets a sample name: the away reply does carry the contact's.
                val preview = applyMergeFields(message, SAMPLE_FIRST_NAME, company.name)
                if (preview != message) {
                    PreviewBubble(label = t("settings.awayPreviewLabel"), text = preview)
                }
                // With the emergency alert off, the Emergency card says so.
                if (company.emergency_keyword_enabled) {
                    EmergencyNotice(
                        awayEmergencyNotice(
                            emergencyEnabled = true,
                            awayMessage = message,
                            keywords = company.effectiveEmergencyWords,
                            locale = locale,
                        ),
                    )
                }
            }
        }
    }
}

/** The product's own away message, in the language the business works in. */
internal fun awayDefaultText(company: CompanyView): String = defaultMessage(
    company.locale,
    "settings.awayDefault",
    company.away_message,
    company.away_effective_message,
)

/** Where the away message and the emergency alert disagree. */
@Composable
internal fun EmergencyNotice(notice: AwayEmergencyNotice?) {
    if (notice == null) return
    ReachNote(
        notice.text,
        tone = when (notice.tone) {
            AwayNoticeTone.Warn -> NoteTone.Warn
            AwayNoticeTone.Hint -> NoteTone.Neutral
        },
    )
}
