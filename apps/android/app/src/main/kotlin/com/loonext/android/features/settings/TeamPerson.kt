package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Member
import com.loonext.android.core.roles.SelfDowngrade
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch

/** The one window that is open over the team. */
private sealed interface PersonWindow {
    data object Person : PersonWindow

    data object Removing : PersonWindow

    /** #538: a lesser role somebody asked to give themselves, which they can't take back. */
    data class GivingUp(val role: String) : PersonWindow
}

/** One person on the team. Pressing them opens their role, their numbers and removing them. */
@Composable
internal fun MemberRow(scope: SettingsScope, member: Member, teammates: List<Member>, onChanged: () -> Unit) {
    val isSelf = member.user_id == scope.me.user_id
    val name = member.display_name.ifBlank { t("settingsMore.teammate") }
    var window by remember { mutableStateOf<PersonWindow?>(null) }
    var busy by remember { mutableStateOf(false) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current

    // The owner has every number, and the role moves only by handing the workspace over.
    val canChange = SettingsRoleGate.canChangeRoleOf(scope.role, member)
    ItemRow(
        if (isSelf) t("settingsMore.nameYou", "name" to name) else name,
        detail = plain(roleLabel(member.role)),
        leading = { InitialsAvatar(name, size = 36.dp) },
        onOpen = if (canChange) ({ window = PersonWindow.Person }) else null,
    )

    fun say(key: String, vararg vars: Pair<String, String>) =
        scope.showMessage(AppStrings.translate(locale, key, mapOf(*vars)))

    fun changeRole(role: String, acknowledged: Boolean = false) {
        busy = true
        coroutines.launch {
            try {
                scope.repo.setMemberRole(scope.companyId, member.id, role, confirmLosingAccess = acknowledged)
                haptics.confirm()
                say("settingsMore.roleChanged", "name" to name, "role" to roleLabelIn(locale, role).lowercase())
                onChanged()
            } catch (cause: Exception) {
                scope.showMessage(cause.userMessage(locale))
            } finally {
                busy = false
            }
        }
    }

    when (val open = window) {
        null -> Unit

        PersonWindow.Person -> SettingSheet(title = name, onDismiss = { window = null }) {
            RoleField(member.role, enabled = !busy) { role ->
                if (isSelf && SelfDowngrade.isDowngrade(member.role, role)) {
                    window = PersonWindow.GivingUp(role)
                } else {
                    changeRole(role)
                }
            }
            MemberNumbers(scope, member)
            if (SettingsRoleGate.canRemove(scope.role, member, scope.me.user_id)) {
                Spacer(Modifier.height(20.dp))
                SecondaryButton(onClick = { window = PersonWindow.Removing }, color = MaterialTheme.colorScheme.error) {
                    Text(t("settingsMore.removeFromTeam"))
                }
            }
        }

        PersonWindow.Removing -> RemoveMemberDialog(
            scope = scope,
            member = member,
            name = name,
            teammates = teammates,
            onDismiss = { window = null },
            onRemoved = {
                window = null
                say("settingsMore.memberRemoved", "name" to name)
                onChanged()
            },
        )

        is PersonWindow.GivingUp -> ConfirmDialog(
            title = t("settingsMore.giveUpAccessTitle"),
            // From the shared rule, so the phone, the laptop and the server agree about what a role costs.
            body = SelfDowngrade.warning(member.role, open.role) ?: "",
            confirmLabel = t("settingsMore.makeMeRole", "role" to roleLabel(open.role).lowercase()),
            dismissLabel = t("settingsMore.keepMyAccess"),
            onDismiss = { window = PersonWindow.Person },
            onConfirm = {
                window = null
                changeRole(open.role, acknowledged = true)
            },
        )
    }
}
