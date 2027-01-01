package com.loonext.android.features.foryou

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.MemberRole
import com.loonext.android.features.settings.PreviewBubble
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.SecondaryButton

/**
 * D316: the reply to an emergency was on without anybody choosing it, and went off. An owner or
 * admin hears that here, with the words customers no longer get, until one of them answers.
 * The website's `emergency-reply-off.tsx`.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EmergencyReplyOffCard(
    company: CompanyView?,
    role: String?,
    saving: Boolean,
    onAnswer: (on: Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (company?.emergency_reply_went_off != true || !MemberRole.has(role, Capability.SETTINGS_MANAGE)) return

    PaperCard(modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp)) {
            Text(
                t("inbox.emergencyReplyOffTitle"),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                t("inbox.emergencyReplyOffBody"),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            PreviewBubble(label = null, text = company.emergency_effective_message)
            Spacer(Modifier.height(12.dp))
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Button(onClick = { onAnswer(true) }, enabled = !saving) { Text(t("misc.turnOn")) }
                SecondaryButton(onClick = { onAnswer(false) }, enabled = !saving) {
                    Text(t("inbox.emergencyReplyLeaveOff"))
                }
            }
        }
    }
}
