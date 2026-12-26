package com.loonext.android.features.settings

import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Block
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.BlockedSender
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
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
    var target by remember { mutableStateOf<BlockedSender?>(null) }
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
                    if (index > 0) RowDivider()
                    ItemRow(
                        title = nameOf(sender),
                        copyValue = sender.phone_e164,
                        detail = plain(formatPhone(sender.phone_e164)).takeIf { it.visible != nameOf(sender) },
                        onOpen = { target = sender },
                    )
                }
            }
            target?.let { sender ->
                UnblockDialog(
                    scope = scope,
                    messaging = messaging,
                    sender = sender,
                    blockedBy = nameByUserId[sender.blocked_by],
                    onUnblocked = {
                        target = null
                        state = LoadState.Ready(current.value.copy(senders = senders - sender))
                    },
                    onDismiss = { target = null },
                )
            }
        }
    }
}

private fun nameOf(sender: BlockedSender) =
    sender.contact_name?.ifBlank { null } ?: formatPhone(sender.phone_e164)

/** Who blocked it, when and why, with Unblock. */
@Composable
private fun UnblockDialog(
    scope: SettingsScope,
    messaging: MessagingRepository,
    sender: BlockedSender,
    blockedBy: String?,
    onUnblocked: () -> Unit,
    onDismiss: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()
    val coroutines = rememberCoroutineScope()
    val unblocked = t("thread.numberUnblocked")
    var isBusy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    val number = formatPhone(sender.phone_e164)
    val blocked = TimestampFormat.longDate(sender.created_at, locale)?.let { date ->
        if (blockedBy.isNullOrBlank()) {
            t("settingsMore.blockedNumbersOn", "date" to date)
        } else {
            t("settingsMore.blockedNumbersBy", "name" to blockedBy, "date" to date)
        }
    }
    ConfirmDialog(
        title = nameOf(sender),
        body = listOfNotNull(
            number.takeIf { it != nameOf(sender) },
            blocked,
            sender.reason?.let { t("settingsMore.blockedNumbersReason", "reason" to it) },
        ).joinToString("\n"),
        confirmLabel = t("settingsMore.blockedNumbersUnblock"),
        pending = isBusy,
        error = error,
        onConfirm = {
            isBusy = true
            error = null
            coroutines.launch {
                try {
                    messaging.unblockSender(scope.companyId, sender.id)
                    haptics.confirm()
                    scope.showMessage(unblocked)
                    onUnblocked()
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    isBusy = false
                }
            }
        },
        onDismiss = onDismiss,
    )
}
