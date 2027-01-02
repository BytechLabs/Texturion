package com.loonext.android.features.settings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberHoldings
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage

/** Removes somebody, and asks who takes over when they have open work. */
@Composable
internal fun RemoveMemberDialog(
    scope: SettingsScope,
    member: Member,
    name: String,
    /** Everybody else still on the team. */
    teammates: List<Member>,
    onDismiss: () -> Unit,
    onRemoved: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val saves = rememberSaves(scope.graph)
    val haptics = rememberHaptics()
    var holdings by remember { mutableStateOf<MemberHoldings?>(null) }
    var loading by remember { mutableStateOf(true) }
    var takesOver by remember { mutableStateOf<String?>(scope.me.user_id) }
    var removing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(member.id) {
        holdings = scope.holdingsOf(member)
        loading = false
    }

    ConfirmDialog(
        title = t("settingsMore.removeTitle", "name" to name),
        body = t("settingsMore.removeBody"),
        confirmLabel = t("settingsMore.remove"),
        destructive = true,
        pending = removing,
        confirmEnabled = !loading,
        error = error,
        onDismiss = onDismiss,
        onConfirm = {
            haptics.reject()
            removing = true
            error = null
            saves.launch {
                try {
                    scope.repo.removeMember(scope.companyId, member.id, takesOver)
                    onRemoved()
                } catch (cause: Exception) {
                    saves.say(cause.userMessage(locale)) { error = it }
                } finally {
                    removing = false
                }
            }
        },
        extraContent = {
            TakesOver(holdings, teammates, scope.me.user_id, takesOver, enabled = !removing) { takesOver = it }
        },
    )
}
