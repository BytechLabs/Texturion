package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.BlockedSender
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.copyPhoneNumberOnHold
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private data class BlockedNumbers(
    val senders: List<BlockedSender>,
    val nameByUserId: Map<String, String>,
)

@Composable
fun BlockedNumbersSection(scope: SettingsScope) {
    val locale = LocalAppLocale.current
    val messaging = remember(scope) { MessagingRepository(scope.graph.api) }
    var state by remember { mutableStateOf<LoadState<BlockedNumbers>>(LoadState.Loading) }
    var tries by remember { mutableIntStateOf(0) }
    LaunchedEffect(scope.companyId, tries) {
        state = LoadState.Loading
        state = try {
            coroutineScope {
                val senders = async { messaging.blockedSenders(scope.companyId) }
                val members = async { scope.repo.members(scope.companyId).data }
                LoadState.Ready(
                    BlockedNumbers(
                        senders = senders.await(),
                        nameByUserId = members.await().associate { it.user_id to it.display_name },
                    ),
                )
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }

    when (val current = state) {
        is LoadState.Loading -> SettingsSectionSkeleton(cards = 1)
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = { tries++ },
            modifier = Modifier.padding(vertical = 48.dp),
        )

        is LoadState.Ready -> {
            val (senders, nameByUserId) = current.value
            if (senders.isEmpty()) {
                EmptyState(
                    title = t("settingsMore.blockedNumbersEmpty"),
                    description = t("settingsMore.blockedNumbersEmptyBody"),
                    icon = Icons.Outlined.Block,
                )
                return
            }
            SettingsCard(
                title = t("settingsMore.sectionBlockedNumbers"),
                description = t("settingsMore.blockedNumbersIntro"),
                anchor = "blocked-list",
            ) {
                CallEffectNote(scope, "blocked")
                senders.forEachIndexed { index, sender ->
                    if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    BlockedNumberRow(scope, messaging, sender, blockedBy = nameByUserId[sender.blocked_by])
                }
            }
        }
    }
}

/** Stays after unblocking, with Block in its place, so a wrong tap can be put back. */
@Composable
private fun BlockedNumberRow(
    scope: SettingsScope,
    messaging: MessagingRepository,
    sender: BlockedSender,
    blockedBy: String?,
) {
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()
    val coroutines = rememberCoroutineScope()
    var blockId by remember(sender.id) { mutableStateOf<String?>(sender.id) }
    var busy by remember { mutableStateOf(false) }

    fun toggle() {
        busy = true
        coroutines.launch {
            try {
                val blocked = blockId
                blockId = if (blocked == null) {
                    messaging.blockSender(scope.companyId, sender.phone_e164).id
                } else {
                    messaging.unblockSender(scope.companyId, blocked)
                    null
                }
                haptics.confirm()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                scope.showMessage(cause.userMessage(locale))
            } finally {
                busy = false
            }
        }
    }

    Row(
        Modifier.fillMaxWidth().padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f).copyPhoneNumberOnHold(sender.phone_e164)) {
            val name = sender.contact_name?.ifBlank { null }
            if (name != null) Text(name, style = MaterialTheme.typography.bodyLarge)
            Text(
                formatPhone(sender.phone_e164),
                style = if (name == null) MaterialTheme.typography.bodyLarge else MaterialTheme.typography.bodyMedium,
            )
            val date = TimestampFormat.longDate(sender.created_at, locale)
            if (blockId != null && date != null) {
                Detail(
                    if (blockedBy.isNullOrBlank()) {
                        t("settingsMore.blockedNumbersOn", "date" to date)
                    } else {
                        t("settingsMore.blockedNumbersBy", "name" to blockedBy, "date" to date)
                    },
                )
            }
            sender.reason?.let { Detail(t("settingsMore.blockedNumbersReason", "reason" to it)) }
        }
        val action = t(if (blockId == null) "settingsMore.blockedNumbersBlock" else "settingsMore.blockedNumbersUnblock")
        val spoken = "$action ${formatPhone(sender.phone_e164)}"
        SecondaryButton(
            onClick = ::toggle,
            enabled = !busy,
            modifier = Modifier.semantics { contentDescription = spoken },
            compact = true,
        ) { Text(action) }
    }
}

@Composable
private fun Detail(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}
