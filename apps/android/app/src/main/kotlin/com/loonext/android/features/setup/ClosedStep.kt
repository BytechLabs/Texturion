package com.loonext.android.features.setup

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ClosedWorkspace
import com.loonext.android.core.model.Invite
import com.loonext.android.core.model.MemberRole
import com.loonext.android.features.shell.RootState
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton

/** Until a closed workspace is erased, its owner can open it again here. A locked one only says so. */
@Composable
internal fun ClosedStep(
    step: RootState.NeedsWorkspace,
    onReopen: (companyId: String) -> Unit,
    onJoin: (Invite, name: String) -> Unit,
    onStartNew: () -> Unit,
    onRefresh: () -> Unit,
    onSignOut: () -> Unit,
) {
    val closed = step.me.closed_workspaces
    val locked = step.me.locked_workspaces
    val hasOpenWorkspace = step.me.memberships.isNotEmpty()
    SetupPage(
        locked.firstOrNull()?.let { t("shell.lockedTitle", "name" to it.name) }
            ?: t("shell.closedTitle", "name" to closed.first().name),
        onSignOut,
        onBack = onRefresh.takeIf { hasOpenWorkspace },
        onRefresh = onRefresh.takeUnless { hasOpenWorkspace },
    ) {
        locked.forEachIndexed { index, workspace ->
            if (index > 0) NextWorkspace(t("shell.lockedTitle", "name" to workspace.name))
            Text(
                t("shell.lockedFor"),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        closed.forEachIndexed { index, workspace ->
            if (locked.size + index > 0) NextWorkspace(t("shell.closedTitle", "name" to workspace.name))
            ClosedWorkspaceDetails(workspace)
            if (workspace.role == MemberRole.OWNER) {
                val label = if (step.opening == workspace.company_id) {
                    t("shell.reopening")
                } else {
                    t("shell.reopenWorkspace", "name" to workspace.name)
                }
                val reopen = { onReopen(workspace.company_id) }
                val canReopen = step.opening == null
                val modifier = Modifier.fillMaxWidth().padding(top = 20.dp)
                if (index == 0) {
                    Button(reopen, modifier, enabled = canReopen) { Text(label, textAlign = TextAlign.Center) }
                } else {
                    SecondaryButton(reopen, modifier, enabled = canReopen) { Text(label, textAlign = TextAlign.Center) }
                }
            }
        }
        InlineError(step.failure)
        if (!hasOpenWorkspace) {
            Spacer(Modifier.height(20.dp))
            step.invites.forEach { invite ->
                val company = invite.company_name?.ifBlank { null } ?: t("shell.aLoonextWorkspace")
                SecondaryButton(
                    onClick = { onJoin(invite, step.me.display_name) },
                    modifier = Modifier.fillMaxWidth(),
                    enabled = step.opening == null,
                ) {
                    val isJoining = step.opening == invite.id
                    Text(
                        if (isJoining) t("shell.joining") else t("shell.joinCompany", "company" to company),
                        textAlign = TextAlign.Center,
                    )
                }
            }
            if (locked.isEmpty()) {
                SecondaryButton(onStartNew, Modifier.fillMaxWidth(), enabled = step.opening == null) {
                    Text(t("shell.startNewWorkspace"))
                }
            }
        }
    }
}

@Composable
private fun NextWorkspace(title: String) {
    Text(
        title,
        style = MaterialTheme.typography.headlineMedium,
        modifier = Modifier.padding(top = 32.dp, bottom = 16.dp).semantics { heading() },
    )
}

@Composable
private fun ClosedWorkspaceDetails(workspace: ClosedWorkspace) {
    val locale = LocalAppLocale.current
    val erasedOn = TimestampFormat.calendarDate(workspace.erased_on, locale)
    val isOwner = workspace.role == MemberRole.OWNER
    Text(
        t(if (isOwner) "shell.closedForOwner" else "shell.closedForCrew", "date" to erasedOn),
        style = MaterialTheme.typography.bodyLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    if (isOwner && workspace.plan_renews_on != null) {
        Text(
            t("shell.closedPlanRenews", "date" to TimestampFormat.calendarDate(workspace.plan_renews_on, locale)),
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 10.dp),
        )
    }
}
