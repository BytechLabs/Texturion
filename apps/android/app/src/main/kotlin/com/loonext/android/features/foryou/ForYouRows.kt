package com.loonext.android.features.foryou

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.KeyboardArrowDown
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.QueuedTask
import com.loonext.android.core.time.workspaceNow
import com.loonext.android.features.tasks.DoneCircle
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.AttentionDot
import com.loonext.android.ui.common.copyPhoneNumberOnHold
import com.loonext.android.ui.common.DsChip
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.Timestamp
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.isLargeText
import com.loonext.android.ui.common.plainText
import com.loonext.android.ui.common.spokenAs

private val LEAD_SIZE = 38.dp

/** Who, and one line about them. Pressing it opens the conversation. */
@Composable
internal fun PersonRow(
    name: String?,
    phone: String?,
    /** Drawn as [TimedText.visible]; a reader hears [TimedText.spoken], a time and not "22h". */
    detail: TimedText?,
    onOpen: () -> Unit,
    detailColor: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    at: String? = null,
    /** The dot of something nobody has opened yet, by the time. */
    isNew: Boolean = false,
    chip: (@Composable () -> Unit)? = null,
    /** Stands where the face would, for a row that is about something else. */
    sign: (@Composable () -> Unit)? = null,
) {
    // Past large text the chip and the time drop under the name, so none is cut.
    val largeText = LocalDensity.current.fontScale > 1.3f
    val known = name?.takeIf { it.isNotBlank() }
    val shownName = known ?: phone?.let(::formatPhone) ?: t("inbox.forYouUnknownCaller")
    val time: (@Composable () -> Unit)? = at?.let {
        {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Timestamp(it, textStyle = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (isNew) AttentionDot()
            }
        }
    }
    Row(
        Modifier
            .fillMaxWidth()
            .then(
                if (known == null && !phone.isNullOrBlank()) {
                    Modifier.copyPhoneNumberOnHold(phone, onOpen)
                } else {
                    Modifier.clickable(onClick = onOpen)
                },
            )
            .padding(horizontal = 16.dp, vertical = 11.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (sign != null) sign() else InitialsAvatar(shownName, LEAD_SIZE)
        Column(Modifier.weight(1f)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                // A chip that doesn't fit beside the name goes under it, and the name stays whole.
                FlowRow(
                    Modifier.weight(1f).alignByBaseline(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        shownName,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = if (largeText) 2 else 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (!largeText) chip?.invoke()
                }
                if (!largeText && time != null) Box(Modifier.alignByBaseline()) { time() }
            }
            if (largeText && (chip != null || time != null)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    chip?.invoke()
                    time?.invoke()
                }
            }
            if (detail != null) {
                Text(
                    detail.visible,
                    style = MaterialTheme.typography.bodySmall,
                    color = detailColor,
                    // What stands out doesn't rest on its colour alone.
                    fontWeight = if (detailColor == MaterialTheme.colorScheme.onSurfaceVariant) null else FontWeight.SemiBold,
                    maxLines = if (largeText) 2 else 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.spokenAs(detail),
                )
            }
        }
    }
}

@Composable
internal fun RowSign(icon: ImageVector, tint: Color = MaterialTheme.colorScheme.onSurfaceVariant) {
    Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainerHigh, modifier = Modifier.size(LEAD_SIZE)) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(IconSize.Default))
        }
    }
}

/** When a task happens, who for and where. [onDone] ticks it off, and is null where that isn't offered. */
@Composable
internal fun TaskQueueRow(task: QueuedTask, onClick: () -> Unit, onDone: (() -> Unit)? = null) {
    val timing = queuedTaskTiming(task, workspaceNow(), LocalAppLocale.current)
    val place = queuedTaskPlace(task)
    TickRow(task.title, onClick, onDone, isQuiet = task.teammate_visit != null) {
        if (timing != null) {
            RowDetail(
                timing.text,
                sign = Icons.Outlined.Event.takeIf { timing.booked },
                late = timing.late,
            )
        }
        if (place.isNotEmpty()) RowDetail(plainText(place))
    }
}

/** What to do, and under it when and where. [onDone] ticks it off. */
@Composable
internal fun TickRow(
    title: String,
    onClick: () -> Unit,
    onDone: (() -> Unit)?,
    doneLabel: String = t("contactsTasks.markDone"),
    /** Somebody else goes that day, so it steps back behind the reader's own visits. */
    isQuiet: Boolean = false,
    details: @Composable () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .heightIn(min = 48.dp)
            // The circle sits inside its touch area, so this puts it level with the faces.
            .padding(start = if (onDone == null) 16.dp else 11.dp, end = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        if (onDone != null) DoneCircle(done = false, onToggle = { onDone() }, label = doneLabel)
        Column(Modifier.weight(1f).padding(vertical = 11.dp)) {
            Text(
                title,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
                color = if (isQuiet) MaterialTheme.colorScheme.onSurfaceVariant else Color.Unspecified,
                maxLines = linesForText(),
                overflow = TextOverflow.Ellipsis,
            )
            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) { details() }
        }
    }
}

@Composable
internal fun RowDetail(text: TimedText, sign: ImageVector? = null, late: Boolean = false) {
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        if (sign != null) Icon(sign, contentDescription = null, tint = quiet, modifier = Modifier.size(IconSize.Small))
        Text(
            text.visible,
            style = MaterialTheme.typography.bodySmall,
            fontWeight = if (late) FontWeight.SemiBold else null,
            color = if (late) warningInk() else quiet,
            maxLines = linesForText(),
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.spokenAs(text),
        )
    }
}

/** Large text gets a second line before it is cut. */
@Composable
private fun linesForText(): Int = if (LocalDensity.current.fontScale > 1.3f) 2 else 1

/** How many rows with a menu show until somebody asks for the rest. */
private const val MENU_ROWS_SHOWN = 5

/** The rows to show first. One or two are never left out alone: "Show all" takes a press and a line itself. */
internal fun <T> List<T>.firstMenuRows(): List<T> = if (size < MENU_ROWS_SHOWN + 3) this else take(MENU_ROWS_SHOWN)

/** Who, what for and how much. Pressing it says what can be done about it (D243). */
@Composable
internal fun MenuRow(
    title: String,
    detail: String?,
    onOpen: () -> Unit,
    /** Opening the conversation comes after these. */
    actions: List<LineAction>,
    amount: String? = null,
    note: String? = null,
    noteColor: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    /** Stands before [note], so it doesn't read as a date. */
    sign: ImageVector? = null,
    busy: Boolean = false,
) {
    val small = MaterialTheme.typography.bodySmall
    val strong = MaterialTheme.typography.bodyMedium
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    val lines = if (isLargeText()) Int.MAX_VALUE else 1
    var open by remember { mutableStateOf(false) }
    Box {
        // Two lines of their own, so a long note never cuts the name above it.
        Column(
            Modifier
                .fillMaxWidth()
                // Which row the menu is for: it covers the one next to it.
                .background(if (open) MaterialTheme.colorScheme.primaryContainer else Color.Transparent)
                .clickable(enabled = !busy, role = Role.Button) { if (actions.isEmpty()) onOpen() else open = true }
                .alpha(if (busy) 0.55f else 1f)
                .padding(horizontal = 16.dp, vertical = 10.dp),
        ) {
            MenuRowLine(
                { modifier ->
                    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            title,
                            style = strong,
                            fontWeight = FontWeight.Medium,
                            maxLines = lines,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (actions.isNotEmpty()) {
                            Icon(
                                Icons.Outlined.KeyboardArrowDown,
                                contentDescription = null,
                                tint = quiet,
                                modifier = Modifier.padding(start = 2.dp).size(IconSize.Small),
                            )
                        }
                    }
                },
                { if (amount != null) Text(amount, style = strong, fontWeight = FontWeight.Medium) },
            )
            MenuRowLine(
                { modifier ->
                    if (detail != null) {
                        Text(detail, modifier, style = small, color = quiet, maxLines = lines, overflow = TextOverflow.Ellipsis)
                    } else {
                        Spacer(modifier)
                    }
                },
                {
                    if (note != null) {
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                            sign?.let { Icon(it, contentDescription = null, tint = noteColor, modifier = Modifier.size(IconSize.Small)) }
                            Text(note, style = small, color = noteColor)
                        }
                    }
                },
            )
        }
        // As tall as the row, so with no room below, the menu stands over it and the name still shows.
        Box(Modifier.matchParentSize().padding(start = 16.dp)) {
            ActionMenu(open, { open = false }, actions + LineAction(t("payments.openConversation"), onSelect = onOpen))
        }
    }
}

/** What stands at the two ends of a line. At large text the second goes under the first, or it squeezes it away. */
@Composable
private fun MenuRowLine(start: @Composable (Modifier) -> Unit, end: @Composable () -> Unit) {
    if (isLargeText()) {
        start(Modifier)
        end()
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            start(Modifier.weight(1f))
            end()
        }
    }
}

/** A list that shows fewer than it holds says how many (#306). */
@Composable
internal fun ShowAllRow(count: Int, onClick: () -> Unit) {
    MoreRow(t("quotes.showAll", "count" to count.toString()), Icons.Outlined.KeyboardArrowDown, onClick)
}

/** Where the rest of a list is. */
@Composable
internal fun SeeAllRow(label: String, onClick: () -> Unit) {
    MoreRow(label, Icons.AutoMirrored.Outlined.KeyboardArrowRight, onClick)
}

@Composable
private fun MoreRow(label: String, icon: ImageVector, onClick: () -> Unit) {
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    RowDivider()
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = quiet, modifier = Modifier.weight(1f, fill = false))
        Icon(icon, contentDescription = null, tint = quiet, modifier = Modifier.size(IconSize.Small))
    }
}
