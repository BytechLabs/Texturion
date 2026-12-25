package com.loonext.android.features.settings

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.RowDivider

/** The questions people write in with most, the same as SUPPORT_TOPICS in packages/shared. */
internal val SUPPORT_TOPICS: List<Pair<String, String>> = listOf(
    "settings.helpFaqUsSendQ" to "settings.helpFaqUsSendA",
    "settings.helpFaqPendingQ" to "settings.helpFaqPendingA",
    "settings.helpFaqStoppedQ" to "settings.helpFaqStoppedA",
    "settings.helpFaqNotGotQ" to "settings.helpFaqNotGotA",
    "settings.helpFaqPortQ" to "settings.portTransferWindow",
)

/** Help: write to us, and the questions people write in with most. */
@Composable
fun HelpSection(scope: SettingsScope) {
    var message by rememberSaveable { mutableStateOf("") }
    SettingsCard(anchor = "help-message", title = t("settings.helpMessageTitle")) {
        SupportMessageForm(
            graph = scope.graph,
            companyId = scope.companyId,
            message = message,
            onMessageChange = { message = it },
            onSent = scope.showMessage,
        )
    }

    SettingsCard(anchor = "help-faq", title = t("settings.helpFaqTitle")) {
        SUPPORT_TOPICS.forEachIndexed { index, (question, answer) ->
            if (index > 0) RowDivider()
            Question(t(question), t(answer))
        }
    }
}

@Composable
private fun Question(question: String, answer: String) {
    var isOpen by rememberSaveable { mutableStateOf(false) }
    val turn by animateFloatAsState(if (isOpen) 180f else 0f)
    Row(
        Modifier
            .fillMaxWidth()
            .clickable { isOpen = !isOpen }
            .semantics {
                if (isOpen) collapse { isOpen = false; true } else expand { isOpen = true; true }
            }
            .heightIn(min = 48.dp)
            .padding(vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(question, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        Icon(
            Icons.Outlined.ExpandMore,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.rotate(turn),
        )
    }
    AnimatedVisibility(isOpen) {
        Column(Modifier.padding(bottom = 12.dp)) { ReadOnlyLine(answer) }
    }
}
