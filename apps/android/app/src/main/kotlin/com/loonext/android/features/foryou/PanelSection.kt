package com.loonext.android.features.foryou

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.features.calls.missedInk
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.ui.common.isLargeText
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SectionLabel
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.plainText
import com.loonext.android.ui.common.spokenAs

private val LocalAsLine = staticCompositionLocalOf { false }

/** D262: the panels nobody keeps open, a line each in one card. Pass only the ones with something in them. */
@Composable
internal fun PanelLines(panels: List<Panel>, modifier: Modifier = Modifier) {
    PaperCard(modifier.fillMaxWidth()) {
        CompositionLocalProvider(LocalAsLine provides true) {
            panels.forEachIndexed { index, panel ->
                key(panel.id) {
                    if (index > 0) RowDivider()
                    panel.draw()
                }
            }
        }
    }
}

/**
 * One panel of For you. As a line it is its name and the one figure that says
 * whether to look, and pressing it opens the rest where it stands.
 */
@Composable
internal fun PanelSection(
    label: String,
    modifier: Modifier = Modifier,
    /** What it adds up to. */
    figure: String? = null,
    /** The same for the line alone, where the open panel leads with it. */
    glance: TimedText? = null,
    /** Only for something wrong. Opened, the rows say it themselves. */
    alert: String? = null,
    /** Only for something that never arrived. It stands in place of [alert]. */
    failure: String? = null,
    /** A control that changes what the panel shows. */
    action: (@Composable () -> Unit)? = null,
    /** False when the figure is all there is: one plain row, with nothing to press. */
    opens: Boolean = true,
    content: @Composable ColumnScope.() -> Unit,
) {
    if (!opens) {
        val isLine = LocalAsLine.current
        val row = @Composable { PlainLine(label, figure, isLine) }
        if (isLine) row() else PaperCard(modifier.fillMaxWidth()) { row() }
        return
    }
    if (LocalAsLine.current) {
        var isOpen by rememberSaveable { mutableStateOf(false) }
        // Low on the page the rows open out of sight, and it looks as if nothing happened.
        var wasPressed by remember { mutableStateOf(false) }
        val place = remember { BringIntoViewRequester() }
        LaunchedEffect(isOpen) {
            if (!isOpen || !wasPressed) return@LaunchedEffect
            withFrameNanos { }
            place.bringIntoView()
        }
        Column(Modifier.bringIntoViewRequester(place)) {
            LineHeading(label, figure?.let(::plainText) ?: glance.takeIf { !isOpen }, alert.takeIf { !isOpen }, failure.takeIf { !isOpen }, isOpen) {
                wasPressed = true
                isOpen = !isOpen
            }
            if (isOpen) {
                RowDivider()
                // The lines between rows are the grey this opens on, so in here they are a shade deeper.
                val colors = MaterialTheme.colorScheme
                MaterialTheme(colorScheme = colors.copy(outlineVariant = colors.outline.copy(alpha = 0.35f))) {
                    Column(modifier.fillMaxWidth().background(colors.surfaceContainer)) {
                        if (action != null) {
                            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp), horizontalArrangement = Arrangement.End) { action() }
                        }
                        content()
                    }
                }
            }
        }
        return
    }
    Column(modifier) {
        Row(
            Modifier.fillMaxWidth().padding(start = 6.dp, end = 6.dp, bottom = 7.dp).semantics { heading() },
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // A long name wraps before it squeezes what stands at the end.
            Box(Modifier.weight(1f)) { SectionLabel(label) }
            if (action != null) action() else if (figure != null) SectionLabel(figure)
        }
        PaperCard(Modifier.fillMaxWidth(), content = content)
    }
}

/** Among the lines it keeps the room their arrow takes, so the figures stay under each other. */
@Composable
private fun PlainLine(label: String, figure: String?, isLine: Boolean) {
    val figureUnderneath = isLargeText()
    val said: @Composable () -> Unit = {
        if (figure != null) Text(figure, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 50.dp).padding(horizontal = 16.dp, vertical = 8.dp).semantics(mergeDescendants = true) { heading() },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            if (figureUnderneath) said()
        }
        if (!figureUnderneath) said()
        if (isLine) Spacer(Modifier.size(IconSize.Default))
    }
}

@Composable
private fun LineHeading(label: String, figure: TimedText?, alert: String?, failure: String?, isOpen: Boolean, onPress: () -> Unit) {
    val toggle = { onPress(); true }
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    val figureUnderneath = isLargeText()
    val said: @Composable () -> Unit = {
        if (figure != null) {
            Text(
                figure.visible,
                style = MaterialTheme.typography.bodyMedium,
                color = quiet,
                maxLines = if (figureUnderneath) 2 else 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = if (figureUnderneath) TextAlign.Start else TextAlign.End,
                // A long source or two currencies leaves the name its half.
                modifier = (if (figureUnderneath) Modifier else Modifier.widthIn(max = 150.dp)).spokenAs(figure),
            )
        }
    }
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onPress)
            .semantics(mergeDescendants = true) {
                heading()
                if (isOpen) collapse(action = toggle) else expand(action = toggle)
            }
            .heightIn(min = 50.dp)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            (failure ?: alert)?.let {
                val ink = if (failure != null) missedInk() else warningInk()
                Text(it, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold, color = ink)
            }
            if (figureUnderneath) said()
        }
        if (!figureUnderneath) said()
        Icon(
            if (isOpen) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
            contentDescription = null,
            tint = quiet,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}
