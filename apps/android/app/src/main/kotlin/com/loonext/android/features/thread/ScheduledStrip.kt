package com.loonext.android.features.thread

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.SpeakerNotesOff
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.DestinationClock
import com.loonext.android.core.model.ScheduledMessage
import com.loonext.android.core.model.allows
import com.loonext.android.core.scheduled.ScheduledSend
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.TwoClocks
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.core.time.zoneOf
import com.loonext.android.features.compose.QuietHoursScheduleDialog
import com.loonext.android.features.compose.ScheduleOutcome
import com.loonext.android.features.compose.SendLaterPicker
import com.loonext.android.features.compose.attachmentLabel
import com.loonext.android.features.compose.clockOf
import com.loonext.android.features.compose.mmsKindOf
import com.loonext.android.features.compose.sendAtLabel
import com.loonext.android.features.compose.sharedMmsKind
import com.loonext.android.features.tasks.TaskWhen
import com.loonext.android.features.tasks.formatWhen
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.UnsentTextIcon
import com.loonext.android.ui.common.rememberHaptics
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlinx.coroutines.launch

/** What to change about a waiting text. [sendNow] goes by the server's clock. */
data class ScheduledTextChange(
    val body: String? = null,
    val at: Instant? = null,
    val sendNow: Boolean = false,
    val quietHoursConfirmed: Boolean = false,
)

/** Below this many, all of them show. */
private const val FOLDS_FROM = 3

/**
 * #233: what this conversation is about to say, under what it has said. An outlined
 * text on our side, with a clock and when it goes out, so it can't be taken for one
 * that went. Pressing it changes or stops it.
 *
 * A held one says why in the words the server chose, in amber, with the way out under
 * it (docs/DECISIONS.md: a text never disappears in silence). One that only waits for
 * somebody to send it (D317) is no trouble: grey, in dashes, with both answers under it.
 */
@Composable
fun ScheduledStrip(
    rows: List<ScheduledMessage>,
    clock: DestinationClock?,
    /** Sends one that nobody had sent yet. */
    onSend: suspend (String) -> Unit,
    onUpdate: suspend (String, ScheduledTextChange) -> ScheduleOutcome,
    onCancel: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (rows.isEmpty()) return
    var all by remember { mutableStateOf(false) }
    val next = rows.firstOrNull { it.status != "held" }
    // One that is stuck is never folded away.
    val shown = if (all || rows.size < FOLDS_FROM) rows else rows.filter { it === next || it.status == "held" }

    Column(
        modifier.fillMaxWidth().padding(start = 16.dp + OTHER_SIDE, end = 16.dp, top = 4.dp),
        horizontalAlignment = Alignment.End,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        shown.forEach { row ->
            key(row.id) {
                ScheduledText(row, clock, onSend = { onSend(row.id) }, onUpdate = { onUpdate(row.id, it) }, onCancel = { onCancel(row.id) })
            }
        }
        if (shown.size < rows.size) {
            SecondaryButton(onClick = { all = true }, compact = true) {
                Text(t("quotes.showAll", "count" to rows.size.toString()))
            }
        }
    }
}

@Composable
private fun ScheduledText(
    row: ScheduledMessage,
    clock: DestinationClock?,
    onSend: suspend () -> Unit,
    onUpdate: suspend (ScheduledTextChange) -> ScheduleOutcome,
    onCancel: () -> Unit,
) {
    val haptics = rememberHaptics()
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val scheme = MaterialTheme.colorScheme
    val held = row.status == "held"
    val unasked = held && row.needs_yes
    val isOptedOut = row.isOptedOut()
    val canEdit = row.allowed_actions.allows("edit")
    val mediaLabel = scheduledMediaLabel(row, locale)
    var menu by remember { mutableStateOf(false) }
    var draft by remember { mutableStateOf<String?>(null) }
    var pickingTime by remember { mutableStateOf(false) }
    // What was asked for, and the hour it is there, until somebody confirms it.
    var late by remember { mutableStateOf<Pair<ScheduledTextChange, Int?>?>(null) }
    var saving by remember { mutableStateOf(false) }

    fun busyWith(work: suspend () -> Unit) {
        if (saving) return
        saving = true
        scope.launch {
            try {
                work()
            } finally {
                saving = false
            }
        }
    }

    fun save(change: ScheduledTextChange) = busyWith {
        when (val outcome = onUpdate(change)) {
            ScheduleOutcome.Scheduled -> draft = null
            is ScheduleOutcome.NeedsQuietHoursConfirm -> late = change to outcome.localHour
            ScheduleOutcome.Failed -> Unit
        }
    }

    // #722: no cancel where the server will not take it.
    val canCancel = row.allowed_actions.allows("cancel")
    fun cancel() {
        haptics.tap()
        onCancel()
    }

    val sendLabel = t(if (unasked) "thread.send" else "thread.sendNow")
    fun send() = if (unasked) busyWith(onSend) else save(ScheduledTextChange(sendNow = true))

    val actions = buildList {
        if (canEdit) {
            add(LineAction(sendLabel) { send() })
            add(LineAction(t("thread.scheduledEditText")) { draft = row.body })
            add(LineAction(t("thread.scheduledChangeTime")) { pickingTime = true })
        }
        // Otherwise it is in sight, beside Send.
        if (canCancel && !unasked) add(LineAction(t("thread.scheduledDontSend"), destructive = true) { cancel() })
    }

    // The line under the text opens the menu too, and carries the arrow that says so.
    val opens = Modifier
        .clip(RoundedCornerShape(8.dp))
        .clickable(enabled = !saving, onClickLabel = t("thread.more"), role = Role.Button) { menu = true }
    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Box {
            Column(
                if (actions.isEmpty()) Modifier else opens,
                horizontalAlignment = Alignment.End,
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Column(
                    Modifier
                        .clip(OUTBOUND_SHAPE)
                        .background(scheme.surface)
                        .then(
                            if (unasked) Modifier.dashedBorder(scheme.onSurfaceVariant, OUTBOUND_SHAPE)
                            else Modifier.border(1.dp, if (held) warningInk() else scheme.onSurfaceVariant, OUTBOUND_SHAPE),
                        )
                        .heightIn(min = 48.dp)
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.Center,
                ) {
                    if (row.body.isNotBlank()) {
                        Text(
                            row.body,
                            style = MaterialTheme.typography.bodyLarge,
                            color = scheme.onSurface,
                            maxLines = 4,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    mediaLabel?.let {
                        Text(
                            it,
                            style = if (row.body.isBlank()) MaterialTheme.typography.bodyLarge else MaterialTheme.typography.bodySmall,
                            color = if (row.body.isBlank()) scheme.onSurface else scheme.onSurfaceVariant,
                        )
                    }
                }
                Row(
                    Modifier.padding(horizontal = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    val ink = if (held && !unasked) warningInk() else scheme.onSurfaceVariant
                    Icon(
                        when {
                            isOptedOut -> Icons.Outlined.SpeakerNotesOff
                            unasked -> UnsentTextIcon
                            held -> Icons.Outlined.WarningAmber
                            else -> Icons.Outlined.Schedule
                        },
                        contentDescription = null,
                        tint = ink,
                        modifier = Modifier.padding(top = 1.dp).size(IconSize.Small),
                    )
                    Text(
                        scheduledWords(row, locale),
                        style = MaterialTheme.typography.bodySmall,
                        color = ink,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (actions.isNotEmpty()) {
                        Icon(
                            Icons.Outlined.ExpandMore,
                            contentDescription = null,
                            tint = ink,
                            modifier = Modifier.padding(top = 1.dp).size(IconSize.Small),
                        )
                    }
                }
            }
            // Opens at the arrow's side.
            Box(Modifier.align(Alignment.TopEnd)) {
                ActionMenu(expanded = menu, onDismiss = { menu = false }, actions = actions)
            }
        }
        if (held) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                if (canEdit) {
                    SecondaryButton(onClick = { send() }, enabled = !saving, compact = true) { Text(sendLabel) }
                }
                if (unasked && canCancel) {
                    SecondaryButton(onClick = { cancel() }, enabled = !saving, color = if (isOptedOut) scheme.onSurface else scheme.onSurfaceVariant, compact = true) {
                        Text(t(if (isOptedOut) "thread.scheduledMarkTold" else "thread.scheduledDontSend"))
                    }
                }
            }
        }
    }

    draft?.let { text ->
        ConfirmDialog(
            title = t("thread.scheduledEditText"),
            body = "",
            confirmLabel = t("common.save"),
            confirmEnabled = text.isNotBlank() || mediaLabel != null,
            pending = saving,
            onConfirm = { save(ScheduledTextChange(body = text)) },
            onDismiss = { draft = null },
            extraContent = {
                OutlinedTextField(
                    value = text,
                    onValueChange = { if (it.length <= ScheduledSend.BODY_MAX) draft = it },
                    label = { Text(t("thread.scheduledEditText")) },
                )
            },
        )
    }
    if (pickingTime) {
        SendLaterPicker(clock, onConfirm = { at ->
            pickingTime = false
            save(ScheduledTextChange(at = at))
        }, onDismiss = { pickingTime = false })
    }
    late?.let { (change, hour) ->
        QuietHoursScheduleDialog(
            localHour = hour,
            now = change.sendNow,
            onConfirm = {
                late = null
                save(change.copy(quietHoursConfirmed = true))
            },
            onDismiss = {
                late = null
                pickingTime = !change.sendNow
            },
        )
    }
}

/** Inside the edge, like a border, so the corners are the bubble's own. */
private fun Modifier.dashedBorder(color: Color, shape: Shape) = drawWithCache {
    val width = 1.dp.toPx()
    val outline = shape.createOutline(size, layoutDirection, this)
    // Half of a line drawn on the edge is clipped away.
    val stroke = Stroke(width * 2, pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 4.dp.toPx())))
    onDrawWithContent {
        drawContent()
        drawOutline(outline, color, style = stroke)
    }
}

/** When it goes out, or why it hasn't. */
/** D317: nobody can send it, because they opted out. */
internal fun ScheduledMessage.isOptedOut(): Boolean = held_reason_key == "domain.scheduledHoldNeedsYesOptedOut"

internal fun scheduledWords(row: ScheduledMessage, locale: String): String {
    // The header and the foot of the conversation say why.
    if (row.isOptedOut()) return AppStrings.translate(locale, "thread.outboxNotSent")
    if (row.status == "held") {
        // #228: the key where this build has words for it, the stored English otherwise.
        return ScheduledSend.holdText(row.held_reason_key, row.held_reason, locale)?.takeIf { it.isNotBlank() }
            ?: AppStrings.translate(locale, "thread.scheduledWaiting")
    }
    val at = parseServerTime(row.send_at) ?: return AppStrings.translate(locale, "thread.scheduledWaiting")
    if (!at.isAfter(Instant.now())) return AppStrings.translate(locale, "thread.scheduledGoingOut")
    return AppStrings.translate(
        locale,
        "thread.scheduledGoesOut",
        mapOf("when" to sendAtOf(row, locale, inSentence = true)),
    ).replace(CLOCK_SPACE, "\u00A0")
}

/** "8 AM" stays on one line. */
private val CLOCK_SPACE = Regex("""(?<=\d) (?=(AM|PM|h)\b)""")

/** "2 photos", or null when the text is only words. */
internal fun scheduledMediaLabel(row: ScheduledMessage, locale: String): String? =
    row.media.takeIf { it.isNotEmpty() }?.let { files ->
        attachmentLabel(sharedMmsKind(files.map { mmsKindOf(it.content_type) }), files.size, locale)
    }

/**
 * "Tue, 8:00 AM" in the DESTINATION's zone — and this device's, when they differ.
 *
 * The zone stored on the row, not this device's: a dispatcher in Toronto
 * looking at a send scheduled for a customer in Vancouver has to see the time
 * that customer will experience, because that is the time the sender chose.
 *
 * #539: AND IT HAS TO SAY SO. This used to render the destination's clock with
 * nothing marking it, so the Toronto dispatcher above read "8:00 AM" as their own
 * eight o'clock and was three hours out — the string was correct and the reader
 * was wrong, which is the worst kind of label because there is nothing on screen
 * to argue with. [TwoClocks] adds the second clock only when the two actually read
 * differently, so a crew whose customers are all in town still sees one time.
 *
 * An unknown stored zone falls back to THIS DEVICE'S, so the two read the same and
 * the label stays quiet — rather than inventing a third clock and announcing a
 * difference about nothing.
 */
internal fun sendAtOf(row: ScheduledMessage, locale: String, inSentence: Boolean = false): String {
    val at = parseServerTime(row.send_at) ?: return "Scheduled"
    val here = ZoneId.systemDefault()
    val zone = zoneOf(row.clock_timezone) ?: here
    fun said(on: ZonedDateTime) =
        if (inSentence) formatWhen(TaskWhen(on.toLocalDate(), on, booked = false), ZonedDateTime.now(on.zone), locale, phone = on.zone)
        else sendAtLabel(at, on.zone)
    val theirs = at.atZone(zone)
    val ours = at.atZone(here)
    val there = said(theirs)
    if (TwoClocks.sameClock(there, said(ours))) return there
    // The day is said once when it is the same day for both.
    val mine = when {
        theirs.toLocalDate() != ours.toLocalDate() -> said(ours)
        inSentence -> TimestampFormat.shortClock(ours, locale)
        else -> clockOf(at, here)
    }
    return TwoClocks.bothClocks(there, mine, locale)
}
