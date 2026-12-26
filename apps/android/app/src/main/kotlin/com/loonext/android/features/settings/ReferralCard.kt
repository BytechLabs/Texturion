package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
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
@Composable
fun ReferralCard(view: ReferralsView) {
    val locale = LocalAppLocale.current
    val context = LocalContext.current
    SettingsCard(title = t(ReferralShare.TITLE_KEY), anchor = "referral") {
        Text(
            t(ReferralShare.REWARD_LINE_KEY),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(12.dp))
        SecondaryButton(onClick = { ReferralShare.share(context, view, locale) }) {
            Text(t(ReferralShare.ACTION_KEY))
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
