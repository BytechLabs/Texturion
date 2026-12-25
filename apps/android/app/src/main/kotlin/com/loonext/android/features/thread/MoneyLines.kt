package com.loonext.android.features.thread

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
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
import com.loonext.android.ui.common.touchTarget

/** Something to do about a payment or a quote. */
class LineAction(
    val label: String,
    /** What it says under a button that already says the rest, such as "Cash". */
    val short: String = label,
    val destructive: Boolean = false,
    val onSelect: () -> Unit,
)

/** The one thing to do next, or the ways to do it. */
class NextStep(
    val label: String,
    val actions: List<LineAction>,
    val busy: Boolean = false,
    /** Over the ways to do it, when choosing one of them does it at once. */
    val heading: String? = null,
    val note: String? = null,
)

enum class LineTone { PLAIN, GOOD, ALERT }

/** One payment or one quote, in one line with its latest state. */
class MoneyLine(
    val id: String,
    /** What needs somebody first: the lowest is the line that comes first. */
    val rank: Int,
    val icon: ImageVector,
    val tone: LineTone = LineTone.PLAIN,
    val title: String,
    val detail: String,
    val main: NextStep? = null,
    /** The next step is about its task, and the task carries it. */
    val withTask: Boolean = false,
    /** Everything else, in the menu. */
    val more: List<LineAction> = emptyList(),
)

/** The payments or the quotes of a conversation. */
class MoneyPart<T>(
    val rows: List<T>,
    val lines: List<MoneyLine>,
    val formOpen: Boolean,
    /** Couldn't be read, and there is nothing older to show. */
    val failed: Boolean,
    val retry: () -> Unit,
    /** What a line opened: a form, or a question. */
    val panel: @Composable () -> Unit,
)

/** How many lines show before "more". */
private const val LINES_SHOWN = 3

/**
 * The money in this conversation (D239, D241): each payment and each quote in one
 * line, most pressing first. Pressing one opens what else can be done with it.
 *
 * Mirrors `MoneyLines` in apps/web/src/components/thread/use-money.tsx.
 */
@Composable
internal fun MoneyLines(lines: List<MoneyLine>, pressing: LeadLine?, modifier: Modifier = Modifier) {
    if (lines.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    val sorted = lines.sortedBy { it.rank }
    val hidden = sorted.size - LINES_SHOWN
    Column(modifier.fillMaxWidth()) {
        (if (open) sorted else sorted.take(LINES_SHOWN)).forEachIndexed { index, line ->
            Line(line, first = index == 0, tone = pressing?.takeIf { it.id == line.id }?.tone)
        }
        if (hidden > 0) {
            FoldButton(
                if (open) t("payments.showLess") else t("payments.showMore", "count" to hidden.toString()),
                open,
            ) { open = !open }
        }
    }
}

/** Shows the rest of a list, or folds it away again. */
@Composable
internal fun FoldButton(label: String, open: Boolean, onClick: () -> Unit) {
    SecondaryButton(onClick, Modifier.padding(horizontal = 16.dp), compact = true) {
        Text(label)
        Icon(
            if (open) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
            contentDescription = null,
            modifier = Modifier.size(IconSize.Small),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Line(line: MoneyLine, first: Boolean, tone: LeadTone?) {
    // One button in view: the other lines keep their next step in the menu.
    val showsStep = (first || tone != null) && !line.withTask
    val more = if (showsStep || line.withTask) line.more else line.main?.actions.orEmpty() + line.more
    val colors = tone?.colors()
    val quiet = colors?.ink ?: MaterialTheme.colorScheme.onSurfaceVariant
    var menuOpen by remember(line.id) { mutableStateOf(false) }
    val moreFor = t("payments.moreFor", "what" to "${line.title}, ${line.detail}")
    val pressable = if (more.isEmpty()) Modifier else Modifier.clickable(role = Role.Button, onClickLabel = moreFor) { menuOpen = true }
    FlowRow(
        Modifier.fillMaxWidth().then(if (colors == null) Modifier else Modifier.background(colors.fill)),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            // Wide enough for the amount in any language; with less, the button goes under it.
            Modifier.weight(1f).widthIn(min = 200.dp).then(pressable).heightIn(min = 48.dp).padding(start = 16.dp, end = 8.dp).padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                line.icon,
                contentDescription = null,
                tint = if (colors != null) colors.ink else when (line.tone) {
                    LineTone.GOOD -> MaterialTheme.colorScheme.primary
                    LineTone.ALERT -> NoteAmber.ink()
                    LineTone.PLAIN -> quiet
                },
                modifier = Modifier.size(IconSize.Default),
            )
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        line.title,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Medium,
                        color = colors?.ink ?: MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (more.isNotEmpty()) {
                        Icon(
                            Icons.Outlined.KeyboardArrowDown,
                            contentDescription = null,
                            tint = quiet,
                            modifier = Modifier.padding(start = 2.dp).size(IconSize.Small),
                        )
                    }
                }
                Text(
                    line.detail,
                    style = MaterialTheme.typography.bodySmall,
                    color = quiet,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            ActionMenu(menuOpen, { menuOpen = false }, more)
        }
        line.main?.takeIf { showsStep }?.let {
            Box(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) { NextStepButton(it, tone) }
        }
    }
}

/** Filled where it answers what the conversation leads with, and plain anywhere else. */
@Composable
internal fun NextStepButton(step: NextStep, tone: LeadTone? = null) {
    var open by remember { mutableStateOf(false) }
    val one = step.actions.singleOrNull()
    val press = { one?.onSelect?.invoke() ?: run { open = true } }
    Box {
        if (tone == null || tone == LeadTone.PLAIN) {
            SecondaryButton(onClick = press, enabled = !step.busy, compact = true) { Text(step.label) }
        } else {
            val colors = tone.colors()
            val inked = tone == LeadTone.TODAY
            Button(
                onClick = press,
                enabled = !step.busy,
                contentPadding = PaddingValues(horizontal = 14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (inked) colors.ink else MaterialTheme.colorScheme.primary,
                    contentColor = if (inked) colors.fill else MaterialTheme.colorScheme.onPrimary,
                ),
                modifier = Modifier.touchTarget().heightIn(min = 36.dp),
            ) { Text(step.label) }
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            step.heading?.let {
                Text(it, Modifier.padding(horizontal = 12.dp), style = MaterialTheme.typography.titleSmall)
            }
            step.note?.let {
                Text(
                    it,
                    Modifier.widthIn(max = 240.dp).padding(horizontal = 12.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            ActionItems(step.actions, { open = false }) { it.short }
        }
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
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) { ActionItems(actions, onDismiss, label) }
}

@Composable
private fun ActionItems(actions: List<LineAction>, onDismiss: () -> Unit, label: (LineAction) -> String) {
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
