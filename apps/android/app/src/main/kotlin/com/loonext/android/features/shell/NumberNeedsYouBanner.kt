package com.loonext.android.features.shell

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.NumberNeed
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.formatPhone

/** The line and the button for each thing a number can wait on, by the server's name for it. */
private val WORDS = mapOf(
    "registration_rejected" to ("shell.needsYouRegistrationRejected" to "shell.needsYouFix"),
    "registration_suspended" to ("shell.needsYouRegistrationSuspended" to "shell.needsYouSeeMore"),
    "registration_code" to ("shell.needsYouRegistrationCode" to "shell.needsYouEnterCode"),
    "transfer_rejected" to ("shell.needsYouTransferRejected" to "shell.needsYouFix"),
    "transfer_documents" to ("shell.needsYouTransferDocuments" to "shell.needsYouAddDocuments"),
    "transfer_campaign" to ("shell.needsYouTransferCampaign" to "shell.needsYouSeeMore"),
    "texting_failed" to ("shell.needsYouTextingFailed" to "shell.needsYouSeeMore"),
)

/** What the workspace's texting waits on. The server sends it only to somebody who can do it. */
@Composable
fun NumberNeedsYouBanner(need: NumberNeed?, onOpen: (NumberNeed) -> Unit) {
    if (need == null) return
    // A newer server may know something this version has no words for.
    val (message, action) = WORDS[need.kind] ?: return
    Surface(color = MaterialTheme.colorScheme.surfaceVariant) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
            Text(
                t(message, "number" to need.number?.let(::formatPhone).orEmpty()),
                style = MaterialTheme.typography.bodySmall,
            )
            SecondaryButton(onClick = { onOpen(need) }, compact = true) { Text(t(action)) }
        }
    }
}
