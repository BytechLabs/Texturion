package com.loonext.android.features.thread

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Alarm
import androidx.compose.material.icons.outlined.AlarmOff
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.CheckBox
import androidx.compose.material.icons.outlined.CheckBoxOutlineBlank
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.MarkEmailUnread
import androidx.compose.material.icons.outlined.NotificationAdd
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.outlined.PersonAdd
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.Replay
import androidx.compose.material.icons.outlined.Report
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.SpeakerNotesOff
import androidx.compose.material.icons.outlined.Undo
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ConversationDetail
import com.loonext.android.core.model.ConversationStatus
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.isCarrierEnforcedOptOut
import com.loonext.android.core.model.isConversationFlaggedUrgent
import com.loonext.android.core.model.hasTeammates
import com.loonext.android.core.snooze.DeferralKind
import com.loonext.android.core.snooze.isSnoozed
import com.loonext.android.core.snooze.laterKind
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.ConversationActionId
import com.loonext.android.ui.common.ConversationActionsInput
import com.loonext.android.ui.common.ConversationChoiceId
import com.loonext.android.ui.common.ConversationSurface
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LouIcon
import com.loonext.android.ui.common.OptOutState
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordSubAction
import com.loonext.android.ui.common.RecordViewer
import com.loonext.android.ui.common.conversationActions
import com.loonext.android.ui.common.laterChoices
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.visible
import java.time.ZoneId

/**
 * Everything that can be done with a conversation, as the one action list its row in
 * the inbox shows too (#712), the serious ones last in a card of their own (#710). A
 * line with an arrow shows what is behind it in the sheet's own place.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ConversationSheet(
    controller: ThreadController,
    detail: ConversationDetail,
    meUserId: String,
    /** #716: null when the thread does not offer a catch-up. */
    onCatchUp: (() -> Unit)?,
    onFind: () -> Unit,
    onAssign: () -> Unit,
    onMarkUnread: () -> Unit,
    onOptOut: () -> Unit,
    onRevokeOptOut: () -> Unit,
    onBlock: () -> Unit,
    /** #691: null when the member lacks records.delete. */
    onDeleteConversation: (() -> Unit)?,
    canWrite: Boolean,
    onDismiss: () -> Unit,
) {
    val haptics = rememberHaptics()
    val kind = laterKind(controller.messages.firstOrNull { it.direction != MessageDirection.NOTE }?.direction)
    val actions = conversationActions(
        ConversationActionsInput(
            // The thread being open IS the read state: leaving it unread is the one choice.
            unread = false,
            closed = detail.status == ConversationStatus.CLOSED,
            waiting = detail.status == ConversationStatus.WAITING,
            urgent = isConversationFlaggedUrgent(detail.emergency_at, detail.closed_at),
            pinned = detail.pinned_at != null,
            hasReminder = isSnoozed(detail.snoozed_until),
            muted = detail.muted,
            followed = detail.followed,
            hears = detail.followed || detail.assigned_user_id == null || detail.assigned_user_id == meUserId,
            spam = detail.is_spam,
            blocked = controller.blockedSender != null,
            optOut = controller.threadOptedOut?.let {
                OptOutState(
                    optedOut = it,
                    carrierEnforced = isCarrierEnforcedOptOut(controller.threadOptOutSource),
                    canOptIn = detail.viewer_level == "text",
                )
            },
            viewer = RecordViewer(canWrite = canWrite, canDelete = onDeleteConversation != null),
            allowedActions = detail.allowed_actions,
            surface = ConversationSurface(
                canOpen = false,
                hasCatchUp = onCatchUp != null,
            ),
            hasTeammates = controller.members.hasTeammates,
            laterChoices = laterChoices(kind, ZoneId.systemDefault(), LocalAppLocale.current) +
                RecordSubAction(ConversationChoiceId.PICK_A_DATE, labelKey = "thread.pickADate"),
        ),
    ).visible()
    var openedId by remember { mutableStateOf<String?>(null) }
    var pickingDate by remember { mutableStateOf(false) }

    /** Something that is done at once, and is worth feeling. */
    fun now(change: ThreadController.() -> Unit) {
        haptics.tap()
        onDismiss()
        controller.change()
    }

    fun press(actionId: String, choiceId: String? = null) {
        when (actionId) {
            ConversationActionId.MARK_UNREAD -> onMarkUnread()
            ConversationActionId.CATCH_UP -> onCatchUp?.invoke()
            ConversationActionId.ASSIGN -> onAssign()
            ConversationActionId.CLOSE -> now { setStatus(ConversationStatus.CLOSED) }
            ConversationActionId.REOPEN, ConversationActionId.STOP_WAITING -> now { setStatus(ConversationStatus.OPEN) }
            ConversationActionId.NOT_URGENT -> now { notUrgent() }
            ConversationActionId.PIN -> now { toggleConversationPin() }
            ConversationActionId.UNSNOOZE -> now { unsnooze() }
            ConversationActionId.LATER -> when (choiceId) {
                null -> Unit
                ConversationChoiceId.WHEN_THEY_REPLY -> now { setStatus(ConversationStatus.WAITING) }
                ConversationChoiceId.PICK_A_DATE -> pickingDate = true
                else -> now { snooze(choiceId, kind = kind) }
            }
            ConversationActionId.UNMUTE -> now { unmute() }
            ConversationActionId.MUTE -> when (choiceId) {
                null -> Unit
                ConversationChoiceId.UNFOLLOW -> now { setFollowed(false) }
                else -> now { mute(choiceId) }
            }
            ConversationActionId.FOLLOW -> now { setFollowed(true) }
            ConversationActionId.SPAM -> now { setSpam(!detail.is_spam) }
            ConversationActionId.UNBLOCK -> now { unblockNumber() }
            ConversationActionId.BLOCK -> onBlock()
            ConversationActionId.OPT_IN -> onRevokeOptOut()
            ConversationActionId.OPT_OUT -> onOptOut()
            ConversationActionId.DELETE -> onDeleteConversation?.invoke()
        }
    }

    AppSheet(
        onDismissRequest = onDismiss,
        // The whole list at once: its last line is the one nobody would look for.
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = MaterialTheme.colorScheme.background,
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 18.dp, end = 18.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val opened = actions.firstOrNull { it.id == openedId }
            if (opened != null) {
                SheetCard {
                    SheetRow(t(opened.labelKey), Icons.AutoMirrored.Outlined.ArrowBack, weight = FontWeight.Bold) { openedId = null }
                    opened.inside.forEach { action ->
                        Between()
                        ActionRow(action) { press(action.id) }
                    }
                    opened.submenu.forEach { choice ->
                        Between()
                        SheetRow(
                            choice.label ?: t(choice.labelKey.orEmpty()),
                            end = { choice.trailing?.let { QuietEnd(it) } },
                        ) { press(opened.id, choice.id) }
                    }
                }
            } else {
                actions.groupBy { it.group == ActionGroup.DANGER }.values.forEachIndexed { index, card ->
                    SheetCard {
                        if (index == 0) SheetRow(t("thread.findInThread"), Icons.Outlined.Search, onClick = onFind)
                        card.forEachIndexed { row, action ->
                            if (index == 0 || row > 0) Between()
                            ActionRow(action) { if (action.opens) openedId = action.id else press(action.id) }
                        }
                    }
                }
            }
        }
    }

    if (pickingDate) {
        LaterDatePicker(
            kind = kind,
            onPick = { until, note -> now { snooze(until, note, kind) } },
            onDismiss = { pickingDate = false },
        )
    }
}

private fun iconOf(actionId: String): ImageVector? = when (actionId) {
    ConversationActionId.MARK_UNREAD -> Icons.Outlined.MarkEmailUnread
    ConversationActionId.CATCH_UP -> LouIcon
    ConversationActionId.ASSIGN -> Icons.Outlined.PersonAdd
    ConversationActionId.CLOSE -> Icons.Outlined.CheckCircle
    ConversationActionId.REOPEN -> Icons.Outlined.Replay
    ConversationActionId.STOP_WAITING -> Icons.Outlined.ChatBubbleOutline
    ConversationActionId.NOT_URGENT -> Icons.Outlined.WarningAmber
    ConversationActionId.PIN -> Icons.Outlined.PushPin
    ConversationActionId.LATER -> Icons.Outlined.Alarm
    ConversationActionId.UNSNOOZE -> Icons.Outlined.AlarmOff
    ConversationActionId.MUTE -> Icons.Outlined.NotificationsOff
    ConversationActionId.UNMUTE -> Icons.Outlined.Notifications
    ConversationActionId.FOLLOW -> Icons.Outlined.NotificationAdd
    ConversationActionId.SPAM -> Icons.Outlined.Report
    ConversationActionId.STOP_BLOCK_DELETE, ConversationActionId.BLOCK -> Icons.Outlined.Block
    ConversationActionId.UNBLOCK, ConversationActionId.OPT_IN -> Icons.Outlined.Undo
    ConversationActionId.OPT_OUT -> Icons.Outlined.SpeakerNotesOff
    ConversationActionId.DELETE -> Icons.Outlined.Delete
    else -> null
}

@Composable
private fun ActionRow(action: RecordAction, onClick: () -> Unit) {
    val label = t(action.labelKey)
    if (action.note) {
        // #407: a STOP the customer sent is lifted by them alone. It says so, and nothing here is pressed.
        Text(
            label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 15.dp, vertical = 13.dp),
        )
        return
    }
    val checked = action.checked
    SheetRow(
        label = label,
        icon = iconOf(action.id),
        ink = if (action.destructive) MaterialTheme.colorScheme.error else Color.Unspecified,
        modifier = if (checked == null) {
            Modifier
        } else {
            Modifier.semantics {
                toggleableState = ToggleableState(checked)
                role = Role.Checkbox
            }
        },
        end = {
            // #465: a state shows its box whether it is on or off, so it never reads as something to do.
            if (checked != null) {
                Icon(
                    if (checked) Icons.Outlined.CheckBox else Icons.Outlined.CheckBoxOutlineBlank,
                    contentDescription = null,
                    tint = if (checked) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                    modifier = Modifier.size(IconSize.Default),
                )
            } else if (action.opens || action.id == ConversationActionId.ASSIGN) {
                Icon(
                    Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(IconSize.Default),
                )
            }
        },
        onClick = onClick,
    )
}

@Composable
private fun SheetCard(content: @Composable ColumnScope.() -> Unit) {
    Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface) {
        Column(content = content)
    }
}

@Composable
private fun Between() = HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

@Composable
private fun QuietEnd(text: String) = Text(
    text,
    style = MaterialTheme.typography.labelMedium,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
)

@Composable
private fun SheetRow(
    label: String,
    icon: ImageVector? = null,
    modifier: Modifier = Modifier,
    ink: Color = Color.Unspecified,
    weight: FontWeight = FontWeight.Medium,
    end: @Composable () -> Unit = {},
    onClick: () -> Unit,
) {
    Row(
        modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .heightIn(min = 48.dp)
            .padding(horizontal = 15.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(13.dp),
    ) {
        if (icon != null) {
            Icon(
                icon,
                contentDescription = null,
                tint = if (ink == Color.Unspecified) MaterialTheme.colorScheme.onSurfaceVariant else ink,
                modifier = Modifier.size(IconSize.Default),
            )
        }
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = weight,
            color = ink,
            modifier = Modifier.weight(1f),
        )
        end()
    }
}
