package com.loonext.android.features.settings

import android.icu.text.ListFormatter
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberHoldings
import com.loonext.android.core.model.MemberRole
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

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
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    var holdings by remember { mutableStateOf<MemberHoldings?>(null) }
    var loading by remember { mutableStateOf(true) }
    var takesOver by remember { mutableStateOf<String?>(scope.me.user_id) }
    var removing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(member.id) {
        // Not knowing what they hold doesn't stop the removal: the work still goes to [takesOver].
        try {
            holdings = scope.repo.memberHoldings(scope.companyId, member.id)
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
        }
        loading = false
    }

    val fallbackName = t("settingsMore.teammate")
    fun nameOf(mate: Member) = mate.display_name.ifBlank { fallbackName }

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
            coroutines.launch {
                try {
                    scope.repo.removeMember(scope.companyId, member.id, takesOver)
                    onRemoved()
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    removing = false
                }
            }
        },
        extraContent = content@{
            val work = openWork(holdings)
            if (work.isEmpty()) return@content
            val question = t(
                "settingsMore.takesOver",
                "work" to ListFormatter.getInstance(Locale.forLanguageTag(locale)).format(work),
            )
            Spacer(Modifier.height(16.dp))
            Text(question, style = MaterialTheme.typography.labelLarge)
            Spacer(Modifier.height(6.dp))
            SelectField(
                options = teammates.filter { MemberRole.has(it.role, Capability.CONVERSATIONS_NOTE) }.map { mate ->
                    val isMe = mate.user_id == scope.me.user_id
                    SelectOption<String?>(
                        mate.user_id,
                        if (isMe) t("settingsMore.nameYou", "name" to nameOf(mate)) else nameOf(mate),
                    )
                } + SelectOption<String?>(null, t("settingsMore.nobodyYet")),
                selected = takesOver,
                onSelect = { takesOver = it },
                label = question,
                enabled = !removing,
                fillWidth = true,
            )
            val owner = teammates.firstOrNull { it.role == MemberRole.OWNER }
            if (takesOver == null && owner != null && (holdings?.bookings ?: 0) > 0) {
                Spacer(Modifier.height(6.dp))
                Text(
                    t("settingsMore.bookingsToOwner", "name" to nameOf(owner)),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
    )
}

@Composable
private fun openWork(holdings: MemberHoldings?): List<String> = listOfNotNull(
    holdings?.conversations?.takeIf { it > 0 }?.let { count ->
        t(if (count == 1) "domain.contactConversationOne" else "domain.contactConversationMany", "count" to count.toString())
    },
    holdings?.tasks?.takeIf { it > 0 }?.let { count ->
        t(if (count == 1) "settingsMore.taskOne" else "settingsMore.taskMany", "count" to count.toString())
    },
)
