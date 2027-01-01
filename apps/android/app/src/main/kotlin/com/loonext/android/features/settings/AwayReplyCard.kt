package com.loonext.android.features.settings

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.features.compose.MergeFields
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.ui.common.SecondaryButton

internal val AWAY_REPLY_TOKENS = listOf("first_name", "business_name")

/** Whether customers are texted back while the business is closed, and with what. */
@Composable
internal fun AwayReplyCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
    onOpenHours: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val words = rememberMessageWords(AWAY_REPLY_TOKENS, company.name)
    val defaultText = awayDefaultText(company)
    val sent = company.away_message ?: defaultText

    /** With the emergency alert off, the Emergency card says so. */
    fun adviceOn(message: String) =
        if (!company.emergency_keyword_enabled) {
            null
        } else {
            awayEmergencyNotice(
                emergencyEnabled = true,
                awayMessage = message,
                keywords = company.effectiveEmergencyWords,
                locale = locale,
            )
        }

    CompanySwitchCard(
        anchor = "away-reply",
        scope = scope,
        settingKey = "away_enabled",
        saved = company.away_enabled,
        onByDefault = false,
        label = t("settings.awayEnable"),
        onCompanyUpdated = onCompanyUpdated,
        summary = MergeFields.messageInBox(sent, words),
        notice = { on ->
            // #721: with no hours set, only a closed date sends the reply.
            if (on && !hasBusinessHours(company.business_hours)) {
                ReachNote(t("settings.awayNoHours"))
                SecondaryButton(onClick = onOpenHours, modifier = Modifier.padding(top = 8.dp)) {
                    Text(t("settings.afterHoursSetHours"))
                }
            }
            val savedAdvice = adviceOn(sent)
            if (on && savedAdvice?.tone == AwayNoticeTone.Warn) EmergencyNotice(savedAdvice)
        },
    ) { on ->
        if (!on) return@CompanySwitchCard
        AutoMessageForm(
            scope = scope,
            settingKey = "away_message",
            label = t("settings.awayMessageLabel"),
            words = words,
            saved = company.away_message,
            defaultText = defaultText,
            onCompanyUpdated = onCompanyUpdated,
        ) { message ->
            // What needs changing stands above, whether the card is open or not.
            EmergencyNotice(adviceOn(message)?.takeIf { it.tone == AwayNoticeTone.Hint })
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
