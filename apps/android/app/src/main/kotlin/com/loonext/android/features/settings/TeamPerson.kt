package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberHoldings
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.roles.SelfDowngrade
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage

/** The one window that is open over the team. */
private sealed interface PersonWindow {
    data object Person : PersonWindow

    data object Removing : PersonWindow

    /** A role that asks something first: their own way back (#538), or who takes over their work (D348). */
    data class NewRole(val role: String) : PersonWindow
}

/** One person on the team. Pressing them opens their role, their numbers and removing them. */
@Composable
internal fun MemberRow(scope: SettingsScope, member: Member, teammates: List<Member>, onChanged: () -> Unit) {
    val isSelf = member.user_id == scope.me.user_id
    val name = member.display_name.ifBlank { t("settingsMore.teammate") }
    var window by remember { mutableStateOf<PersonWindow?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var holdings by remember { mutableStateOf<MemberHoldings?>(null) }
    var loading by remember { mutableStateOf(true) }
    // Whoever changes the role, as when removing somebody. Nobody takes over from themselves.
    var takesOver by remember { mutableStateOf(scope.me.user_id.takeIf { !isSelf }) }
    val saves = rememberSaves(scope.graph)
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

    fun stopsAnswering(role: String) =
        MemberRole.has(member.role, Capability.CONVERSATIONS_SEND) && !MemberRole.has(role, Capability.CONVERSATIONS_SEND)
    fun givesUp(role: String) = isSelf && SelfDowngrade.isDowngrade(member.role, role)

    fun changeRole(role: String) {
        busy = true
        error = null
        saves.launch {
            try {
                scope.repo.setMemberRole(
                    scope.companyId, member.id, role,
                    confirmLosingAccess = givesUp(role),
                    handOver = if (stopsAnswering(role)) HandOver(takesOver) else null,
                )
                haptics.confirm()
                if (window is PersonWindow.NewRole) window = null
                say("settingsMore.roleChanged", "name" to name, "role" to roleLabelIn(locale, role).lowercase())
                onChanged()
            } catch (cause: Exception) {
                val message = cause.userMessage(locale)
                if (window is PersonWindow.NewRole) error = message else scope.showMessage(message)
            } finally {
                busy = false
            }
        }
    }

    val isOpen = window != null
    LaunchedEffect(member.id, isOpen) {
        if (!isOpen) return@LaunchedEffect
        holdings = scope.holdingsOf(member)
        loading = false
    }

    when (val open = window) {
        null -> Unit

        PersonWindow.Person -> SettingSheet(title = name, onDismiss = { window = null }) {
            RoleField(member.role, enabled = !busy) { role ->
                if (givesUp(role) || stopsAnswering(role) && (loading || holdings.any)) {
                    error = null
                    window = PersonWindow.NewRole(role)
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

        is PersonWindow.NewRole -> {
            val own = givesUp(open.role)
            val asksWho = stopsAnswering(open.role)
            val role = roleLabel(open.role)
            ConfirmDialog(
                title = if (own) t("settingsMore.giveUpAccessTitle")
                else t("settingsMore.changeRoleTitle", "name" to name, "role" to role),
                // From the shared rule, so the phone, the laptop and the server agree about what a role costs.
                body = if (own) SelfDowngrade.warning(member.role, open.role) else null,
                confirmLabel = if (own) t("settingsMore.changeToRole", "role" to role) else t("settingsMore.changeRole"),
                dismissLabel = if (own) t("settingsMore.keepMyAccess") else t("common.cancel"),
                pending = busy,
                confirmEnabled = !(asksWho && loading),
                error = error,
                onDismiss = { window = PersonWindow.Person },
                onConfirm = { changeRole(open.role) },
                extraContent = {
                    if (asksWho) {
                        TakesOver(holdings, teammates, scope.me.user_id, takesOver, enabled = !busy) { takesOver = it }
                    }
                },
            )
        }
    }
}
