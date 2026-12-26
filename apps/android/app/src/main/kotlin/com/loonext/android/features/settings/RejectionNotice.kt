package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import com.loonext.android.ui.common.SecondaryButton
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.RejectionDomain
import com.loonext.android.core.model.needsHumanHelp
import com.loonext.android.core.model.readRejection
import com.loonext.android.core.model.resubmissionWait
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.ui.common.IconSize

/** What a carrier turned down and what to change, in plain words with a sign beside it. */
@Composable
internal fun SignedReason(domain: RejectionDomain, reason: String?) {
    val (known, said) = readRejection(domain, reason, LocalAppLocale.current)
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    WithWarningSign {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            known.map { it.what to it.fix }.ifEmpty {
                listOf(t("settingsMore.rejectionUnknownWhat") to t("settingsMore.rejectionUnknownFix"))
            }.forEach { (what, fix) ->
                Column {
                    Text(what, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                    Text(fix, style = MaterialTheme.typography.bodyMedium, color = muted)
                }
            }
            if (said != null) {
                Text(
                    t("settingsMore.carrierSaid", "reason" to said),
                    style = MaterialTheme.typography.bodyMedium,
                    color = muted,
                )
            }
        }
    }
}

@Composable
internal fun WithWarningSign(content: @Composable () -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Icon(
            Icons.Outlined.WarningAmber,
            contentDescription = null,
            tint = warningInk(),
            modifier = Modifier.size(IconSize.Default),
        )
        content()
    }
}

/** What to do about a field or a file that was turned down, right under it. */
@Composable
internal fun RefusedHelp(text: String, icon: ImageVector = Icons.Outlined.ErrorOutline) {
    val color = MaterialTheme.colorScheme.error
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(IconSize.Small))
        Text(text, style = MaterialTheme.typography.bodySmall, color = color)
    }
}

/**
 * What a rejected registration says above its form, and the one thing to do next: a jump to the
 * field that was wrong. The wait is stated, because a second one of unknown length is where people
 * give up, and the second refusal offers a person. Mirrors rejection-notice.tsx.
 */
@Composable
internal fun RejectionNotice(
    scope: SettingsScope,
    reason: String?,
    submissionCount: Int?,
    onGoToField: (String) -> Unit,
) {
    val locale = LocalAppLocale.current
    var isAskingUs by remember { mutableStateOf(false) }
    if (isAskingUs) {
        SupportMessageSheet(
            graph = scope.graph,
            companyId = scope.companyId,
            title = t("settingsMore.getHelp"),
            about = "registration_rejected",
            showMessage = scope.showMessage,
            onDismiss = { isAskingUs = false },
        )
    }

    SignedReason(RejectionDomain.REGISTRATION, reason)
    ReadOnlyLine(resubmissionWait(RejectionDomain.REGISTRATION, locale), Modifier.padding(top = 10.dp))
    val field = readRejection(RejectionDomain.REGISTRATION, reason, locale).known.firstNotNullOfOrNull { it.field }
    val offersHelp = needsHumanHelp(submissionCount)
    if (field != null || offersHelp) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
            if (field != null) {
                SecondaryButton(onClick = { onGoToField(field) }, compact = true) {
                    Text(t("settingsMore.takeMeToIt"))
                }
            }
            // Beside the form rather than in place of it: somebody who now knows what to
            // change should not wait for a reply first.
            if (offersHelp) {
                SecondaryButton(onClick = { isAskingUs = true }, compact = true) {
                    Text(t("settingsMore.getHelp"))
                }
            }
        }
    }
}
