package com.loonext.android.features.setup

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Invite
import com.loonext.android.features.shell.RootState
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.OutlinedButton

/** Shown before any setup to somebody a team is waiting for. */
@Composable
internal fun InvitedStep(
    step: RootState.NeedsWorkspace,
    onJoin: (Invite, name: String) -> Unit,
    onSetUpOwn: () -> Unit,
    onRefresh: () -> Unit,
    onSignOut: () -> Unit,
) {
    var name by rememberSaveable { mutableStateOf(step.me.display_name) }
    SetupPage(t("shell.invitedTitle"), onSignOut, onRefresh = onRefresh) {
        if (step.me.display_name.isBlank()) {
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text(t("auth.yourName")) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
                modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp),
            )
        }
        step.invites.forEachIndexed { index, invite ->
            val company = invite.company_name?.ifBlank { null } ?: t("shell.aLoonextWorkspace")
            val label = if (step.joining == invite.id) t("shell.joining") else t("shell.joinCompany", "company" to company)
            val canJoin = step.joining == null && name.isNotBlank()
            val join = { onJoin(invite, name.trim()) }
            if (index == 0) {
                Button(join, Modifier.fillMaxWidth(), enabled = canJoin) { Text(label, textAlign = TextAlign.Center) }
            } else {
                OutlinedButton(join, Modifier.fillMaxWidth(), enabled = canJoin) { Text(label, textAlign = TextAlign.Center) }
            }
        }
        InlineError(step.joinFailure)
        LinkButton(onClick = onSetUpOwn, flush = true) { Text(t("shell.setUpOwnBusiness")) }
    }
}
