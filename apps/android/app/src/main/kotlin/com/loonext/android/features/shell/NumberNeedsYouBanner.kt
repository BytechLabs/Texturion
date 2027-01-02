package com.loonext.android.features.shell

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.NumberNeed
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.ui.common.BesideOrUnderIfNeeded
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.isLargeText
import com.loonext.android.ui.theme.BrandColor
import com.loonext.android.ui.theme.isDarkTheme

/** The line and the button for each thing a number can wait on, by the server's name for it. */
private val WORDS = mapOf(
    "registration_rejected" to ("shell.needsYouRegistrationRejected" to "shell.needsYouFix"),
    "registration_suspended" to ("shell.needsYouRegistrationSuspended" to "shell.needsYouSeeMore"),
    "registration_code" to ("shell.needsYouRegistrationCode" to "shell.needsYouEnterCode"),
    "transfer_rejected" to ("shell.needsYouTransferRejected" to "shell.needsYouFix"),
    "transfer_documents" to ("shell.needsYouTransferDocuments" to "shell.needsYouAddDocuments"),
    "transfer_campaign" to ("shell.needsYouTextingFailed" to "shell.needsYouSeeMore"),
    "texting_failed" to ("shell.needsYouTextingFailed" to "shell.needsYouSeeMore"),
    PAYMENT_FAILED to ("shell.needsYouPaymentFailed" to "shell.needsYouUpdateCard"),
)

/** Ours rather than the server's, which names only what a number waits on. */
internal const val PAYMENT_FAILED = "payment_failed"

/**
 * The one most pressing thing. An unpaid bill stops every text and takes a minute to fix, so it
 * goes first for whoever can pay it; then what a number waits on.
 * Null while the first registration is unfinished, which has a line of its own.
 */
fun whatNeedsYou(company: CompanyView?, role: String?): NumberNeed? {
    if (company == null || company.registration?.completion_step != null) return null
    val isUnpaid = company.subscription_status == SubscriptionStatus.PAST_DUE ||
        company.subscription_status == SubscriptionStatus.UNPAID
    return if (isUnpaid && MemberRole.has(role, Capability.BILLING_MANAGE)) {
        NumberNeed(PAYMENT_FAILED)
    } else {
        company.needs_you
    }
}

/** What the workspace waits on, for somebody who can do it. */
@Composable
fun NumberNeedsYouBanner(need: NumberNeed?, onOpen: (NumberNeed) -> Unit) {
    if (need == null) return
    // A newer server may know something this version has no words for.
    val (message, action) = WORDS[need.kind] ?: return
    Surface(color = if (isDarkTheme()) BrandColor.DarkAmberBg else BrandColor.AmberBg) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                Icons.Outlined.WarningAmber,
                contentDescription = null,
                tint = warningInk(),
                modifier = Modifier.size(IconSize.Default),
            )
            BesideOrUnderIfNeeded(
                trail = { SecondaryButton(onClick = { onOpen(need) }, compact = true) { Text(t(action)) } },
                modifier = Modifier.weight(1f).padding(vertical = if (isLargeText()) 8.dp else 0.dp),
            ) { place ->
                Text(
                    t(message, "number" to need.number?.let(::formatPhone).orEmpty()),
                    style = MaterialTheme.typography.bodySmall,
                    modifier = place,
                )
            }
        }
    }
}
