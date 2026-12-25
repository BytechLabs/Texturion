package com.loonext.android.features.thread

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.AddTask
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.CheckBox
import androidx.compose.material.icons.outlined.CheckBoxOutlineBlank
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.MarkEmailRead
import androidx.compose.material.icons.outlined.MarkEmailUnread
import androidx.compose.material.icons.outlined.NotificationAdd
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.outlined.PersonAdd
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.Report
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Undo
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ConversationAllowed
import com.loonext.android.core.model.ConversationDetail
import com.loonext.android.core.model.ConversationStatus
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.allows
import com.loonext.android.core.model.isCarrierEnforcedOptOut
import com.loonext.android.core.snooze.isSnoozed
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.ConversationActionId
import com.loonext.android.ui.common.ConversationActionsInput
import com.loonext.android.ui.common.ConversationSurface
import com.loonext.android.ui.common.Haptics
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LouIcon
import com.loonext.android.ui.common.OptOutState
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordViewer
import com.loonext.android.ui.common.SectionLabel
import com.loonext.android.ui.common.conversationActions
import com.loonext.android.ui.common.rememberHaptics
import kotlinx.coroutines.flow.first

/**
 * Everything that can be done with a conversation: its status, when it comes
 * back, and the rest as rows. What is known about the customer is under their
 * name, and what they need is on the line below it.
 */
@Composable
internal fun ConversationSheet(
    controller: ThreadController,
    detail: ConversationDetail,
    members: List<Member>,
    /** #716: null when the thread does not offer a catch-up. */
    onCatchUp: (() -> Unit)?,
    onFind: () -> Unit,
    onAssign: () -> Unit,
    onNewTask: () -> Unit,
    onMarkUnread: () -> Unit,
    onOptOut: () -> Unit,
    onRevokeOptOut: () -> Unit,
    onBlock: () -> Unit,
    /** #691: null when the member lacks records.delete. */
    onDeleteConversation: (() -> Unit)?,
    canWrite: Boolean,
    onDismiss: () -> Unit,
) {
    val contact = controller.contact
    val actions = conversationActions(
        ConversationActionsInput(
            // The thread being open IS the read state: leaving it unread is the one choice.
            unread = false,
            closed = detail.status == ConversationStatus.CLOSED,
            pinned = detail.pinned_at != null,
            deferred = detail.snoozed_until?.let { isSnoozed(it) } == true,
            muted = detail.muted,
            followed = detail.followed,
            spam = detail.is_spam,
            blocked = controller.blockedSender != null,
            optOut = controller.threadOptedOut?.let {
                OptOutState(
                    optedOut = it,
                    carrierEnforced = isCarrierEnforcedOptOut(controller.threadOptOutSource),
                )
            },
            viewer = RecordViewer(canWrite = canWrite, canDelete = onDeleteConversation != null),
            allowedActions = detail.allowed_actions,
            hasMembers = members.isNotEmpty(),
            surface = ConversationSurface(
                canOpen = false,
                hasGallery = false,
                hasCatchUp = onCatchUp != null,
                hasNewTask = true,
            ),
        ),
    )
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    AppSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.background,
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 18.dp, end = 18.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // #712: the sheet draws the conversation's one action list, in its order.
            // Close and reopen are the status pills; snooze, unsnooze and follow-up are
            // the deferral card; everything else is a row.
            val assignee = members
                .firstOrNull { it.user_id == detail.assigned_user_id }
                ?.display_name?.ifBlank { null }
            val blocks = conversationSheetBlocks(actions)
            blocks.forEach { block ->
                when (block) {
                    SheetBlock.Status -> StatusPills(detail, controller, haptics, locale, onDismiss)
                    // #293: deferral is a CHOICE (which "later"), not a toggle, so
                    // it keeps its own card rather than folding four presets into
                    // the one-tap rows.
                    SheetBlock.Deferral ->
                        SnoozeSection(detail = detail, controller = controller, onDismiss = onDismiss)
                    is SheetBlock.Rows -> Surface(
                        shape = MaterialTheme.shapes.large,
                        color = MaterialTheme.colorScheme.surface,
                    ) {
                        Column {
                            val first = block === blocks.first { it is SheetBlock.Rows }
                            if (first) SheetActionRow(Icons.Outlined.Search, t("thread.findInThread"), onClick = onFind)
                            block.actions.forEachIndexed { index, action ->
                                if (first || index > 0) {
                                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                }
                                ConversationSheetRow(
                                    action = action,
                                    assignee = assignee,
                                    controller = controller,
                                    detail = detail,
                                    haptics = haptics,
                                    onCatchUp = onCatchUp,
                                    onNewTask = onNewTask,
                                    onAssign = onAssign,
                                    onMarkUnread = onMarkUnread,
                                    onOptOut = onOptOut,
                                    onRevokeOptOut = onRevokeOptOut,
                                    onBlock = onBlock,
                                    onDeleteConversation = onDeleteConversation,
                                    onDismiss = onDismiss,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StatusPills(
    detail: ConversationDetail,
    controller: ThreadController,
    haptics: Haptics,
    locale: String,
    onDismiss: () -> Unit,
) {
    Column {
        SectionLabel(t("thread.statusHeading"), modifier = Modifier.padding(start = 6.dp, bottom = 7.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            listOf(
                ConversationStatus.NEW,
                ConversationStatus.OPEN,
                ConversationStatus.WAITING,
                ConversationStatus.CLOSED,
            ).filter { status ->
                // #722: a move the server would refuse is not offered.
                status == detail.status ||
                    detail.allowed_actions.allows(ConversationAllowed.statusMove(detail.status, status))
            }.forEach { status ->
                val selected = detail.status == status
                Surface(
                    onClick = {
                        if (!selected) {
                            haptics.tap()
                            controller.setStatus(status)
                        }
                        onDismiss()
                    },
                    shape = CircleShape,
                    color = if (selected) {
                        MaterialTheme.colorScheme.primary
                    } else {
                        MaterialTheme.colorScheme.surface
                    },
                    contentColor = if (selected) {
                        MaterialTheme.colorScheme.onPrimary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                ) {
                    Text(
                        statusLabel(status, locale),
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                        ),
                        modifier = Modifier.padding(
                            horizontal = 13.dp,
                            vertical = 8.dp,
                        ),
                    )
                }
            }
        }
    }
}

@Composable
private fun ConversationSheetRow(
    action: RecordAction,
    assignee: String?,
    controller: ThreadController,
    detail: ConversationDetail,
    haptics: Haptics,
    onCatchUp: (() -> Unit)?,
    onNewTask: () -> Unit,
    onAssign: () -> Unit,
    onMarkUnread: () -> Unit,
    onOptOut: () -> Unit,
    onRevokeOptOut: () -> Unit,
    onBlock: () -> Unit,
    onDeleteConversation: (() -> Unit)?,
    onDismiss: () -> Unit,
) {
    val label = t(action.labelKey)
    when (action.id) {
        ConversationActionId.MARK_READ, ConversationActionId.MARK_UNREAD -> SheetActionRow(
            icon = if (action.id == ConversationActionId.MARK_READ) {
                Icons.Outlined.MarkEmailRead
            } else {
                Icons.Outlined.MarkEmailUnread
            },
            label = label,
            onClick = onMarkUnread,
        )
        ConversationActionId.ASSIGN -> SheetActionRow(
            icon = Icons.Outlined.PersonAdd,
            label = assignee?.let { t("thread.assignedTo", "name" to it) } ?: label,
            onClick = onAssign,
        )
        // #465: pinned and spam are STATES, drawn and named as such.
        ConversationActionId.PIN -> SheetToggleRow(
            icon = Icons.Outlined.PushPin,
            label = label,
            checked = action.checked == true,
            onToggle = {
                haptics.tap()
                controller.toggleConversationPin()
                onDismiss()
            },
        )
        ConversationActionId.CATCH_UP -> SheetActionRow(
            icon = LouIcon,
            label = label,
            onClick = { onCatchUp?.invoke() },
        )
        ConversationActionId.NEW_TASK -> SheetActionRow(
            icon = Icons.Outlined.AddTask,
            label = label,
            onClick = onNewTask,
        )
        // #694: mute and follow are this member's own.
        ConversationActionId.MUTE, ConversationActionId.UNMUTE ->
            MuteRows(controller, detail, haptics, onDismiss)
        ConversationActionId.FOLLOW -> SheetToggleRow(
            icon = Icons.Outlined.NotificationAdd,
            label = label,
            checked = action.checked == true,
            onToggle = {
                haptics.tap()
                controller.setFollowed(!detail.followed)
                onDismiss()
            },
        )
        ConversationActionId.SPAM -> SheetToggleRow(
            icon = Icons.Outlined.Report,
            label = label,
            checked = action.checked == true,
            onToggle = {
                haptics.tap()
                controller.setSpam(!detail.is_spam)
                onDismiss()
            },
        )
        // #696: a block sends this number's future texts and calls straight to
        // spam. Unblocking needs no confirmation: it only lets the next one through.
        ConversationActionId.UNBLOCK -> SheetActionRow(
            icon = Icons.Outlined.Undo,
            label = label,
            onClick = {
                onDismiss()
                controller.unblockNumber()
            },
        )
        ConversationActionId.BLOCK -> SheetActionRow(
            icon = Icons.Outlined.Block,
            label = label,
            onClick = onBlock,
        )
        ConversationActionId.DELETE -> SheetActionRow(
            icon = Icons.Outlined.Delete,
            label = label,
            destructive = true,
            onClick = { onDeleteConversation?.invoke() },
        )
        // #407: a STOP the customer sent is a CARRIER block, and only they can lift
        // it. So the row becomes a note, which the customer acts on, not an undo we
        // cannot honour.
        ConversationActionId.CARRIER_STOP -> SheetNote(label)
        ConversationActionId.OPT_IN -> SheetActionRow(
            icon = Icons.Outlined.Undo,
            label = label,
            onClick = onRevokeOptOut,
        )
        ConversationActionId.OPT_OUT -> SheetActionRow(
            icon = Icons.Outlined.Block,
            label = label,
            onClick = onOptOut,
        )
    }
}

/**
 * A row that says something rather than doing something (#407).
 *
 * Deliberately NOT a disabled SheetActionRow: a greyed-out row still reads as
 * an action somebody could earn, and the whole point here is that this one is
 * not ours to take at all. Same metrics as its tappable sibling so the sheet
 * keeps its rhythm; muted, smaller and wrapping so it never reads as pressable.
 */
@Composable
private fun SheetNote(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 15.dp, vertical = 13.dp),
    )
}

@Composable
private fun SheetActionRow(
    icon: ImageVector,
    label: String,
    destructive: Boolean = false,
    /** #710: a line under the label saying what the row does. */
    supporting: String? = null,
    onClick: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 15.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // #465: these rows were text-only, so assign, pin and spam all read as
        // one undifferentiated list. The icon is the fastest way to find the
        // row you came for, and the message sheet has always had one.
        Icon(
            icon,
            contentDescription = null,
            tint = if (destructive) {
                MaterialTheme.colorScheme.error
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            modifier = Modifier.size(IconSize.Default),
        )
        Spacer(Modifier.width(13.dp))
        Column(Modifier.weight(1f)) {
            Text(
                label,
                style = MaterialTheme.typography.bodyMedium.copy(
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.Medium,
                ),
                color = if (destructive) MaterialTheme.colorScheme.error else Color.Unspecified,
            )
            if (supporting != null) {
                Text(
                    supporting,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun MuteRows(
    controller: ThreadController,
    detail: ConversationDetail,
    haptics: Haptics,
    onDismiss: () -> Unit,
) {
    var choosing by remember { mutableStateOf(false) }
    if (detail.muted) {
        SheetActionRow(
            icon = Icons.Outlined.Notifications,
            label = t("thread.unmute"),
            onClick = {
                haptics.tap()
                onDismiss()
                controller.unmute()
            },
        )
    } else {
        SheetActionRow(
            icon = Icons.Outlined.NotificationsOff,
            label = t("thread.muteMenu"),
            // #710: Mute reads like Snooze; say what it keeps and what it drops.
            supporting = t("thread.muteHint"),
            onClick = { choosing = !choosing },
        )
        if (choosing) {
            listOf(
                "1h" to "thread.mute1h",
                "8h" to "thread.mute8h",
                "1w" to "thread.mute1w",
                "forever" to "thread.muteForever",
            ).forEach { (duration, labelKey) ->
                SheetActionRow(
                    icon = Icons.Outlined.Schedule,
                    label = t(labelKey),
                    onClick = {
                        haptics.tap()
                        onDismiss()
                        controller.mute(duration)
                    },
                )
            }
        }
    }
}

@Composable
private fun SheetToggleRow(
    icon: ImageVector,
    label: String,
    checked: Boolean,
    onToggle: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .semantics { toggleableState = ToggleableState(checked) }
            .clickable(onClick = onToggle)
            .padding(horizontal = 15.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            icon,
            contentDescription = null,
            tint = if (checked) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            modifier = Modifier.size(IconSize.Default),
        )
        Spacer(Modifier.width(13.dp))
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium.copy(
                fontSize = 13.5.sp,
                fontWeight = FontWeight.Medium,
            ),
            modifier = Modifier.weight(1f),
        )
        // #465: the box is drawn in BOTH states. A mark that appears only when
        // on leaves an unchecked row identical to the action rows above it,
        // which is the whole complaint.
        Icon(
            if (checked) Icons.Outlined.CheckBox else Icons.Outlined.CheckBoxOutlineBlank,
            contentDescription = null,
            tint = if (checked) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.outline
            },
            modifier = Modifier.size(IconSize.Default),
        )
    }
}
