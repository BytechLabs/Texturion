package com.loonext.android.features.thread

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.outlined.Alarm
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.HourglassEmpty
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.Report
import androidx.compose.material.icons.outlined.SpeakerNotesOff
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ConversationStatus
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.URGENT_BADGE_LABEL
import com.loonext.android.core.model.isConversationFlaggedUrgent
import com.loonext.android.core.snooze.SnoozeLead
import com.loonext.android.core.snooze.isSnoozed
import com.loonext.android.core.snooze.snoozeReturnLabel
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.tasks.NewTaskCustomer
import com.loonext.android.features.tasks.NewTaskSheet
import com.loonext.android.features.tasks.NewTaskStart
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.relativeTime
import com.loonext.android.ui.common.rememberHaptics
import kotlinx.serialization.json.put

/** Something out of the ordinary about a conversation, said by its own sign and one word. */
private class HeaderSign(val icon: ImageVector, val label: String, val alert: Boolean = false)

/**
 * Who this conversation is with (D241): the name, Call beside the menu, and
 * under the name only what is out of the ordinary, such as that it is closed,
 * put off until Thursday or somebody else's. Assigning it, closing it and the
 * rest are in the menu, drawn from the conversation's one action list (#712).
 *
 * Mirrors apps/web/src/components/thread/thread-header.tsx.
 */
@Composable
internal fun ThreadHeader(
    graph: AppGraph,
    companyId: String,
    controller: ThreadController,
    contactName: String,
    members: List<Member>,
    meUserId: String,
    canDelete: Boolean,
    /** `conversations.note`: status, assignment, pin, spam and block. */
    canWrite: Boolean,
    /** #716: null when the thread does not offer a catch-up. */
    onCatchUp: (() -> Unit)?,
    onBack: () -> Unit,
    /** Leaves the conversation, whatever is open over it. */
    onLeave: () -> Unit,
    /** Absent for somebody who can't call this customer (#106). */
    onCall: (() -> Unit)?,
    calling: Boolean,
    onOpenDetails: () -> Unit,
    onFind: () -> Unit,
) {
    val detail = controller.conversation ?: return
    val haptics = rememberHaptics()
    var menuOpen by remember { mutableStateOf(false) }
    var newTaskOpen by remember { mutableStateOf(false) }
    var assigneeSheetOpen by remember { mutableStateOf(false) }
    var confirmOptOut by remember { mutableStateOf(false) }
    var confirmBlock by remember { mutableStateOf(false) }
    var confirmRevoke by remember { mutableStateOf(false) }
    var confirmDeleteConversation by remember { mutableStateOf(false) }

    Row(
        Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surface)
            .heightIn(min = 60.dp)
            .padding(horizontal = 4.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) {
            Icon(
                Icons.AutoMirrored.Filled.ArrowBack,
                contentDescription = t("common.back"),
                modifier = Modifier.size(IconSize.Large),
            )
        }
        Column(Modifier.weight(1f)) {
            Row(
                Modifier
                    .clip(MaterialTheme.shapes.small)
                    .clickable(role = Role.Button, onClickLabel = t("thread.customerDetails"), onClick = onOpenDetails)
                    // With nothing under it, the whole height of the bar is the name's.
                    .heightIn(min = 32.dp)
                    .padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    contactName,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false).semantics { heading() },
                )
                Icon(
                    Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(IconSize.Large),
                )
            }
            UnderTheName(
                controller = controller,
                members = members,
                meUserId = meUserId,
                onAddName = onOpenDetails.takeIf { detail.contact.name == null },
            )
        }
        onCall?.let { CallCircle(contactName, calling, enabled = controller.threadOptedOut != true, it) }
        IconButton(onClick = { menuOpen = true }) {
            Icon(
                Icons.Filled.MoreHoriz,
                contentDescription = t("thread.more"),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Large),
            )
        }
    }

    if (newTaskOpen) {
        NewTaskSheet(
            graph = graph,
            companyId = companyId,
            start = NewTaskStart(
                customer = NewTaskCustomer(
                    name = controller.contact?.name?.trim().takeUnless { it.isNullOrEmpty() }
                        ?: controller.contact?.phone_e164?.let(::formatPhone),
                    conversationId = detail.id,
                ),
            ),
            onDismiss = { newTaskOpen = false },
        )
    }

    if (menuOpen) {
        ConversationSheet(
            controller = controller,
            detail = detail,
            members = members,
            onCatchUp = onCatchUp?.let { ask ->
                {
                    menuOpen = false
                    ask()
                }
            },
            onNewTask = {
                menuOpen = false
                newTaskOpen = true
            },
            // Leaving a thread unread means leaving it: opening it again reads it.
            onMarkUnread = {
                menuOpen = false
                controller.markUnread()
                onLeave()
            },
            canWrite = canWrite,
            onAssign = {
                menuOpen = false
                assigneeSheetOpen = true
            },
            onFind = {
                menuOpen = false
                onFind()
            },
            onOptOut = {
                menuOpen = false
                confirmOptOut = true
            },
            onRevokeOptOut = {
                menuOpen = false
                confirmRevoke = true
            },
            onBlock = {
                menuOpen = false
                confirmBlock = true
            },
            onDeleteConversation = if (canDelete) {
                {
                    menuOpen = false
                    confirmDeleteConversation = true
                }
            } else {
                null
            },
            onDismiss = { menuOpen = false },
        )
    }

    if (assigneeSheetOpen) {
        AssigneePickerSheet(
            members = members,
            meUserId = meUserId,
            selectedUserId = detail.assigned_user_id,
            onPick = { userId ->
                assigneeSheetOpen = false
                if (userId != detail.assigned_user_id) {
                    haptics.confirm()
                    controller.setAssignee(userId)
                }
            },
            onDismiss = { assigneeSheetOpen = false },
        )
    }

    if (confirmOptOut) {
        ConfirmDialog(
            title = t("thread.optOutTitle"),
            body = t("thread.optOutBody"),
            confirmLabel = t("thread.optOut"),
            onConfirm = {
                haptics.reject()
                confirmOptOut = false
                controller.setThreadOptOut(enabled = true)
            },
            onDismiss = {
                confirmOptOut = false
            },
        )
    }
    if (confirmBlock) {
        ConfirmDialog(
            title = t("thread.blockTitle"),
            body = t("thread.blockBody"),
            confirmLabel = t("thread.blockConfirm"),
            onConfirm = {
                haptics.reject()
                confirmBlock = false
                controller.blockNumber()
            },
            onDismiss = {
                confirmBlock = false
            },
        )
    }
    if (confirmDeleteConversation) {
        ConfirmDialog(
            title = t("thread.deleteConversationTitle"),
            body = t("thread.deleteConversationBody", "name" to contactName),
            confirmLabel = t("thread.deleteConfirm"),
            onConfirm = {
                haptics.reject()
                confirmDeleteConversation = false
                controller.deleteConversation()
            },
            onDismiss = {
                confirmDeleteConversation = false
            },
            destructive = true,
        )
    }
    if (confirmRevoke) {
        RemoveOptOutDialog(controller, onDismiss = { confirmRevoke = false })
    }
}

/** Only what is out of the ordinary, and whose it is. An open one of nobody's says nothing. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun UnderTheName(
    controller: ThreadController,
    members: List<Member>,
    meUserId: String,
    onAddName: (() -> Unit)?,
) {
    val detail = controller.conversation ?: return
    val locale = LocalAppLocale.current
    val signs = buildList {
        // #565: an alert, on the screen its notification opens.
        if (isConversationFlaggedUrgent(detail.emergency_at, detail.closed_at)) {
            add(HeaderSign(Icons.Outlined.WarningAmber, URGENT_BADGE_LABEL, alert = true))
        }
        if (controller.blockedSender != null) add(HeaderSign(Icons.Outlined.Block, t("thread.blockedBadge")))
        if (controller.threadOptedOut == true) add(HeaderSign(Icons.Outlined.SpeakerNotesOff, t("thread.optedOut")))
        if (detail.is_spam) add(HeaderSign(Icons.Outlined.Report, t("thread.spam")))
        if (detail.status == ConversationStatus.CLOSED) {
            add(HeaderSign(Icons.Outlined.CheckCircle, statusLabel(detail.status, locale)))
        }
        if (detail.status == ConversationStatus.WAITING) {
            add(HeaderSign(Icons.Outlined.HourglassEmpty, statusLabel(detail.status, locale)))
        }
        if (detail.muted) {
            val until = detail.muted_until?.let { relativeTime(it, style = TimestampFormat.Style.CLOCK) }
            val muted = until?.let { t("thread.mutedUntil", "when" to it) } ?: t("thread.mutedIndefinitely")
            add(HeaderSign(Icons.Outlined.NotificationsOff, muted))
        }
        detail.snoozed_until?.takeIf { isSnoozed(it) }?.let { until ->
            val lead = SnoozeLead.of(detail.snooze_kind)
            add(
                HeaderSign(
                    if (lead == SnoozeLead.CHASE) Icons.Outlined.NotificationsActive else Icons.Outlined.Alarm,
                    snoozeReturnLabel(until, lead, locale),
                ),
            )
        }
    }
    val whose = detail.assigned_user_id?.let { owner ->
        if (owner == meUserId) {
            t("thread.assignedToYou")
        } else {
            t("thread.assignedTo", "name" to (members.firstOrNull { it.user_id == owner }?.display_name?.ifBlank { null } ?: t("thread.teammate")))
        }
    }
    if (signs.isEmpty() && whose == null && onAddName == null) return
    FlowRow(
        Modifier.padding(start = 4.dp, end = 4.dp, bottom = 2.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        onAddName?.let { SecondaryButton(onClick = it, compact = true) { Text(t("thread.addName")) } }
        signs.forEach { sign ->
            val ink = if (sign.alert) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(sign.icon, contentDescription = null, tint = ink, modifier = Modifier.size(IconSize.Small))
                Text(sign.label, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold, color = ink)
            }
        }
        whose?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun CallCircle(contactName: String, calling: Boolean, enabled: Boolean, onCall: () -> Unit) {
    FilledTonalIconButton(onClick = onCall, enabled = enabled && !calling) {
        // Icon to in-flight loader, morphed instead of a hard swap.
        AnimatedContent(
            targetState = calling,
            transitionSpec = {
                (scaleIn(initialScale = 0.6f) + fadeIn()) togetherWith (scaleOut(targetScale = 0.6f) + fadeOut())
            },
            label = "call-state",
        ) { inFlight ->
            if (inFlight) {
                LoadingIndicator(Modifier.size(20.dp))
            } else {
                Icon(
                    Icons.Outlined.Phone,
                    contentDescription = t("thread.callContact", "name" to contactName),
                    modifier = Modifier.size(IconSize.Large),
                )
            }
        }
    }
}
