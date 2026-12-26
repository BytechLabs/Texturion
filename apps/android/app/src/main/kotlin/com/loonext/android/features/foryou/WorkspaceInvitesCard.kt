package com.loonext.android.features.foryou

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Invite
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Another business wants them too. [onJoin] accepts and opens that workspace. */
@Composable
internal fun WorkspaceInvitesCard(invites: List<Invite>, onJoin: suspend (Invite) -> Unit) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    var joining by remember { mutableStateOf<String?>(null) }
    var failure by remember { mutableStateOf<String?>(null) }

    PanelSection(t("shell.invitedTitle"), Modifier.padding(top = 14.dp)) {
        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            invites.forEach { invite ->
                val company = invite.company_name?.ifBlank { null } ?: t("shell.aLoonextWorkspace")
                SecondaryButton(
                    onClick = {
                        joining = invite.id
                        failure = null
                        scope.launch {
                            try {
                                onJoin(invite)
                            } catch (cause: CancellationException) {
                                throw cause
                            } catch (cause: Exception) {
                                failure = cause.userMessage(locale)
                            } finally {
                                joining = null
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                    enabled = joining == null,
                ) {
                    Text(
                        if (joining == invite.id) t("shell.joining") else t("shell.joinCompany", "company" to company),
                        textAlign = TextAlign.Center,
                    )
                }
            }
            InlineError(failure)
        }
    }
}
