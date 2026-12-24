package com.loonext.android.features.shell

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Invite
import com.loonext.android.push.APP_ORIGIN
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.RefreshBox
import com.loonext.android.ui.common.contentMaxWidth

/** Shown before any setup to somebody a team is waiting for. */
@Composable
internal fun InvitedStep(
    step: RootState.NeedsWorkspace,
    onJoin: (Invite, name: String) -> Unit,
    onRefresh: () -> Unit,
    onSignOut: () -> Unit,
) {
    val context = LocalContext.current
    var name by rememberSaveable { mutableStateOf(step.me.display_name) }
    SetupStep(t("shell.invitedTitle"), onRefresh) {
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
        TextButton(onClick = {
            context.startActivity(Intent(Intent.ACTION_VIEW, "$APP_ORIGIN/onboarding/name".toUri()))
        }) { Text(t("shell.setUpOwnBusiness")) }
        TextButton(onClick = onSignOut) { Text(t("shell.signOut")) }
    }
}

/** A signed-in screen before the app itself. Scrolls when the window is short, so Sign out stays reachable. */
@Composable
internal fun SetupStep(
    headline: String,
    onRefresh: () -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val viewportHeight = maxHeight
        RefreshBox(
            isRefreshing = false,
            onRefresh = onRefresh,
            modifier = Modifier.fillMaxSize(),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = viewportHeight)
                    .verticalScroll(rememberScrollState())
                    .contentMaxWidth(460.dp)
                    .padding(horizontal = 28.dp, vertical = 24.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    headline,
                    style = MaterialTheme.typography.headlineSmall,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(bottom = 8.dp).semantics { heading() },
                )
                content()
            }
        }
    }
}
