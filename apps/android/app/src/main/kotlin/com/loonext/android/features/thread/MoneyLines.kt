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
import androidx.compose.foundation.layout.RowScope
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
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.features.compose.NoteAmber
import com.loonext.android.features.quotes.OfferedPrice
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.MenuArrow
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.touchTarget

/** The one thing to do next, or the ways to do it. */
class NextStep(
    val label: String,
    val actions: List<LineAction>,
    val busy: Boolean = false,
    /** Over the ways to do it, when choosing one of them does it at once. */
    val heading: String? = null,
    /** Something else to do, under a line of its own. */
    val instead: LineAction? = null,
)

enum class LineTone { PLAIN, GOOD, ALERT, LATE, FAILED }

/** One payment or one quote, in one line with its latest state. */
class MoneyLine(
    val id: String,
    /** What needs somebody first: the lowest is the line that comes first. */
    val rank: Int,
    val icon: ImageVector,
    val tone: LineTone = LineTone.PLAIN,
    val title: String,
    /** Where it stands, on a line of its own so it never reads as part of the work. */
    val state: String? = null,
    /** The work. */
    val detail: String,
    /** What a customer who can still pick is choosing between, above the menu. */
    val prices: List<OfferedPrice>? = null,
    /** What the line under the name offers when it leads with this one. */
    val main: NextStep? = null,
    /** Everything else, in the menu. */
    val more: List<LineAction> = emptyList(),
    /** The task they said yes to, while nobody has booked it: green, with its button. */
    val toBook: String? = null,
) {
    /** While a form is open its button is the only one, and what the others did is in the menu of their line. */
    fun withoutButton() = MoneyLine(id, rank, icon, tone, title, state, detail, prices, null, main?.actions.orEmpty() + more, toBook)
}

/** The payments or the quotes of a conversation. */
class MoneyPart<T>(
    val rows: List<T>,
    val lines: List<MoneyLine>,
    /** Leaves the form that is open. Null while none is. */
    val onClose: (() -> Unit)?,
    /** Couldn't be read, and there is nothing older to show. */
    val failed: Boolean,
    val retry: () -> Unit,
    /** What a line opened: a form, or a question. */
    val panel: @Composable () -> Unit,
) {
    val formOpen: Boolean get() = onClose != null
}

/** How many lines show before "more". */
private const val LINES_SHOWN = 3

/**
 * The money in this conversation (D243, D245): each payment and each quote in one
 * line, most pressing first. Pressing one opens what else can be done with it.
 *
 * Mirrors `MoneyLines` in apps/web/src/components/thread/use-money.tsx.
 */
@Composable
internal fun MoneyLines(
    lines: List<MoneyLine>,
    /** What the line under the name says, when it leads with one of these. */
    lead: LeadLine? = null,
    modifier: Modifier = Modifier,
) {
    if (lines.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    val sorted = lines.sortedBy { it.rank }
    val hidden = sorted.size - LINES_SHOWN
    Column(modifier.fillMaxWidth()) {
        (if (open) sorted else sorted.take(LINES_SHOWN)).forEach { line ->
            Line(line, lead?.takeIf { it.id == line.id })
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
internal fun FoldButton(label: String, open: Boolean, side: Dp = 16.dp, onClick: () -> Unit) {
    SecondaryButton(onClick, Modifier.padding(horizontal = side), compact = true) {
        Text(label)
        Icon(
            if (open) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
            contentDescription = null,
            modifier = Modifier.size(IconSize.Small),
        )
    }
}

/**
 * Beside a row of amounts a button gets pressed for the wrong amount, so an amount
 * keeps it in the menu unless the conversation leads with it.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Line(line: MoneyLine, lead: LeadLine?) {
    val step = line.main?.takeIf { lead?.step != null || line.toBook != null }
    val more = if (step == null) line.main?.actions.orEmpty() + line.more else line.more
    val tone = lead?.tone ?: when {
        line.toBook != null -> LeadTone.GOOD
        line.tone == LineTone.LATE -> LeadTone.LATE
        line.tone == LineTone.FAILED -> LeadTone.FAILED
        else -> null
    }
    val look = tone?.colors()
    val title = lead?.title ?: line.title
    val state = line.state.takeIf { lead == null }
    val detail = lead?.detail ?: line.detail
    val quiet = look?.ink?.copy(alpha = 0.8f) ?: MaterialTheme.colorScheme.onSurfaceVariant
    var menuOpen by remember(line.id) { mutableStateOf(false) }
    val moreFor = t("payments.moreFor", "what" to listOfNotNull(title, state, detail).joinToString(", "))
    val opens = more.isNotEmpty() || line.prices != null
    val pressable = if (!opens) Modifier else Modifier.clickable(role = Role.Button, onClickLabel = moreFor) { menuOpen = true }
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (look != null) Modifier.background(look.fill) else Modifier)
            .then(pressable)
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            line.icon,
            contentDescription = null,
            tint = look?.ink ?: when (line.tone) {
                LineTone.GOOD -> MaterialTheme.colorScheme.primary
                LineTone.ALERT -> NoteAmber.ink()
                else -> quiet
            },
            modifier = Modifier.size(IconSize.Default),
        )
        // With large text the button goes under the words rather than squeezing them.
        FlowRow(
            Modifier.weight(1f),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f).widthIn(min = WORDS_MIN)) {
                TitleWithArrow(
                    title,
                    Icons.Outlined.KeyboardArrowDown.takeIf { opens },
                    look?.ink ?: MaterialTheme.colorScheme.onSurface,
                    FontWeight.Medium,
                    arrowColor = quiet,
                )
                state?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = quiet) }
                Text(
                    detail,
                    style = MaterialTheme.typography.bodySmall,
                    color = quiet,
                    maxLines = if (state == null) 2 else 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            step?.let { NextStepButton(it, tone ?: LeadTone.PLAIN) }
        }
        ActionMenu(menuOpen, { menuOpen = false }, more, facts = line.prices?.let { prices -> { prices.forEach { PriceLine(it) } } })
    }
}

@Composable
private fun PriceLine(price: OfferedPrice) {
    Row(
        Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}.padding(horizontal = 12.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(24.dp),
    ) {
        Text(price.name, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        Text(price.amount, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
    }
}

/** Filled where what the conversation leads with has a colour, and plain on a plain line. */
@Composable
internal fun NextStepButton(step: NextStep, tone: LeadTone) {
    var open by remember { mutableStateOf(false) }
    val one = step.actions.singleOrNull()?.takeIf { step.instead == null }
    val words: @Composable RowScope.() -> Unit = {
        Text(step.label)
        if (one == null) MenuArrow()
    }
    val press = { one?.onSelect?.invoke() ?: run { open = true } }
    Box {
        if (tone == LeadTone.PLAIN) {
            SecondaryButton(onClick = press, enabled = !step.busy, compact = true, content = words)
        } else {
            val colors = tone.colors()
            val inked = tone == LeadTone.TODAY || tone == LeadTone.FAILED
            Button(
                onClick = press,
                enabled = !step.busy,
                contentPadding = PaddingValues(horizontal = 14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (inked) colors.ink else MaterialTheme.colorScheme.primary,
                    contentColor = if (inked) colors.fill else MaterialTheme.colorScheme.onPrimary,
                ),
                modifier = Modifier.touchTarget().heightIn(min = 36.dp),
                content = words,
            )
        }
        ActionMenu(open, { open = false }, step.actions, step.heading, instead = step.instead) { it.short }
    }
}
