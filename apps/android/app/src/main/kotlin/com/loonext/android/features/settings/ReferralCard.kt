package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ReferralsView
import com.loonext.android.core.referral.ReferralShare
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.spokenTimeOf

/**
 * #288/#399 — the referral link, and what has come of it.
 *
 * Inside Settings, next to billing, behind the same `billing.manage` capability
 * the endpoint enforces: the reward is a month off the invoice, so it belongs to
 * whoever the invoice belongs to. The ask at the moment it has been earned lives
 * on the home screen; this is the copy of it somebody comes looking for.
 *
 * PARITY. Same words and same states as web's `referral-card.tsx` and iOS's
 * `ReferralCard.swift`.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ReferralCard(view: ReferralsView, onCopied: () -> Unit) {
    val locale = LocalAppLocale.current
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    SettingsCard(title = t(ReferralShare.TITLE_KEY), anchor = "referral") {
        Text(
            t(ReferralShare.REWARD_LINE_KEY),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(12.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryButton(onClick = { ReferralShare.share(context, view, locale) }) {
                Text(t(ReferralShare.ACTION_KEY))
            }
            view.link?.let { link ->
                SecondaryButton(
                    onClick = {
                        clipboard.setText(AnnotatedString(link))
                        onCopied()
                    },
                ) {
                    Text(t(ReferralShare.COPY_KEY))
                }
            }
        }

        if (view.rewarded_this_year > 0) {
            Spacer(Modifier.height(12.dp))
            // Two whole sentences rather than a stem plus "month"/"months":
            // French agrees its adjective as well as its noun, so the singular
            // and the plural differ by more than one letter at the end.
            Text(
                if (view.rewarded_this_year == 1) {
                    t("settingsMore.freeMonthEarned")
                } else {
                    t(
                        "settingsMore.freeMonthsEarned",
                        "count" to "${view.rewarded_this_year}",
                    )
                },
                style = MaterialTheme.typography.bodyMedium,
            )
        }

        if (view.referrals.isNotEmpty()) Spacer(Modifier.height(12.dp))
        for (row in view.referrals) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    ReferralShare.stageLabel(row.stage, locale),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    TimestampFormat.label(row.created_at, locale = locale),
                    modifier = Modifier.spokenTimeOf(row.created_at),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.height(4.dp))
        }
    }
}
