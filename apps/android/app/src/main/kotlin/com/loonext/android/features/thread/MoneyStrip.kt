package com.loonext.android.features.thread

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.features.compose.NoteAmber
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton

/** Something to do about a payment or a quote. */
class LineAction(
    val label: String,
    /** What it says under a button that already says the rest, such as "Cash". */
    val short: String = label,
    val destructive: Boolean = false,
    val onSelect: () -> Unit,
)

/** The one thing to do next, or the ways to do it. */
class NextStep(val label: String, val actions: List<LineAction>, val busy: Boolean = false)

enum class LineTone { PLAIN, GOOD, ALERT }

/** One payment or one quote, in one line with its latest state. */
class MoneyLine(
    val id: String,
    /** What needs somebody first: the lowest is the line that shows. */
    val rank: Int,
    val icon: ImageVector,
    val tone: LineTone = LineTone.PLAIN,
    val title: String,
    val detail: String,
    val main: NextStep? = null,
    /** Everything else, in the menu. */
    val more: List<LineAction> = emptyList(),
)

/** What the payments or the quotes of a conversation put above the message box. */
class MoneyPart(
    val lines: List<MoneyLine>,
    /** Its form has the lines' place. */
    val formOpen: Boolean,
    val panel: @Composable () -> Unit,
)

/**
 * The money in this conversation (D239): one line above the message box, for the
 * payment or quote that needs somebody first, with its next step. The others open
 * from it. What already happened is in the conversation itself.
 *
 * Mirrors apps/web/src/components/thread/money-strip.tsx.
 */
@Composable
fun MoneyStrip(lines: List<MoneyLine>, modifier: Modifier = Modifier) {
    if (lines.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    val sorted = lines.sortedBy { it.rank }
    val hidden = sorted.size - 1
    Column(modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp)) {
        (if (open) sorted else sorted.take(1)).forEachIndexed { index, line -> Line(line, first = index == 0) }
        if (hidden > 0) {
            Row(
                Modifier
                    .clickable(role = Role.Button) { open = !open }
                    .heightIn(min = 44.dp)
                    .padding(end = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    style = MaterialTheme.typography.bodySmall,
                    fontWeight = FontWeight.Medium,
                    text = if (open) t("payments.showLess") else t("payments.showMore", "count" to hidden.toString()),
                )
                Icon(
                    if (open) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
                    contentDescription = null,
                    modifier = Modifier.size(IconSize.Small),
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Line(line: MoneyLine, first: Boolean) {
    // One button in view: the other lines keep their next step in the menu.
    val more = if (first) line.more else line.main?.actions.orEmpty() + line.more
    FlowRow(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            // Wide enough for the amount in any language; with less, the button goes under it.
            Modifier.weight(1f).widthIn(min = 150.dp).padding(vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                line.icon,
                contentDescription = null,
                tint = when (line.tone) {
                    LineTone.GOOD -> MaterialTheme.colorScheme.primary
                    LineTone.ALERT -> NoteAmber.ink()
                    LineTone.PLAIN -> MaterialTheme.colorScheme.onSurfaceVariant
                },
                modifier = Modifier.size(IconSize.Default),
            )
            Column(Modifier.weight(1f)) {
                Text(
                    line.title,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    line.detail,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            line.main?.takeIf { first }?.let { NextStepButton(it) }
            if (more.isNotEmpty()) {
                var menuOpen by remember(line.id) { mutableStateOf(false) }
                Box {
                    IconButton(onClick = { menuOpen = true }) {
                        Icon(Icons.Outlined.MoreHoriz, contentDescription = t("payments.moreFor", "what" to line.title))
                    }
                    ActionMenu(menuOpen, { menuOpen = false }, more) { it.label }
                }
            }
        }
    }
}

@Composable
private fun NextStepButton(step: NextStep) {
    var open by remember { mutableStateOf(false) }
    val one = step.actions.singleOrNull()
    Box {
        SecondaryButton(onClick = { one?.onSelect?.invoke() ?: run { open = true } }, enabled = !step.busy, compact = true) {
            Text(step.label)
            if (one == null) {
                Icon(Icons.Outlined.KeyboardArrowDown, contentDescription = null, modifier = Modifier.size(IconSize.Small))
            }
        }
        ActionMenu(open, { open = false }, step.actions) { it.short }
    }
}

/** The actions of one line or one row, as a menu. */
@Composable
fun ActionMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    actions: List<LineAction>,
    label: (LineAction) -> String = { it.label },
) {
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) {
        actions.forEach { action ->
            DropdownMenuItem(
                text = {
                    Text(
                        label(action),
                        color = if (action.destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                    )
                },
                onClick = {
                    onDismiss()
                    action.onSelect()
                },
            )
        }
    }
}
