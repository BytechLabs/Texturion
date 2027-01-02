package com.loonext.android.ui.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** `Surface(onClick)` and a bare `clickable` set no role, so TalkBack never says "button". */
fun Modifier.asButton(): Modifier = semantics { role = Role.Button }

/** A button that is one of a set, so the reader hears "Selected" or "Not selected" with it. */
fun Modifier.asToggleButton(selected: Boolean): Modifier = semantics {
    role = Role.Button
    this.selected = selected
}

/** A segment of a tab strip: "Tab", and which one is on. */
fun Modifier.asTab(selected: Boolean): Modifier = semantics {
    role = Role.Tab
    this.selected = selected
}

/** A title the reader can jump to by heading. */
fun Modifier.asHeading(): Modifier = semantics { heading() }

/**
 * A row in a list that can be multi-selected. Only while a selection is open does it say
 * "Selected" or "Not selected": outside one, every row would say "Not selected" for nothing.
 */
fun Modifier.selectableRow(selecting: Boolean, selected: Boolean): Modifier =
    if (selecting) semantics { this.selected = selected } else this

/** Text the reader says by itself when it changes, such as the "3 selected" count. */
fun Modifier.announcesChanges(): Modifier = semantics { liveRegion = LiveRegionMode.Polite }

/** Text scaled past this is "large text": a fixed header may no longer fit beside its list. */
private const val LARGE_TEXT_SCALE = 1.3f

/** Whether the reader's text is so large that what stood side by side goes one under the other. */
@Composable
internal fun isLargeText(): Boolean = LocalDensity.current.fontScale > LARGE_TEXT_SCALE

/**
 * [lead] with [trail] at the end of its line, such as a name and its time. Past large text
 * [trail] goes under it, so neither is cut.
 */
@Composable
internal fun BesideOrUnder(
    trail: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    gap: Dp = 8.dp,
    isUnder: Boolean = isLargeText(),
    lead: @Composable (Modifier) -> Unit,
) {
    if (isUnder) {
        Column(modifier) {
            lead(Modifier.fillMaxWidth())
            trail()
        }
    } else {
        Row(modifier, Arrangement.spacedBy(gap), Alignment.CenterVertically) {
            lead(Modifier.weight(1f))
            trail()
        }
    }
}

/** Between a line and the button under it, so neither is pressed for the other. */
private val LINES_APART = 6.dp

/**
 * [BesideOrUnder] for something that is there once, such as a page's title and its buttons: in
 * large text [trail] goes under [lead] only when the two don't fit side by side. The rows of a
 * list use [BesideOrUnder], so that they all look the same. In text of the usual size too with
 * [isMeasured], for words that must stay on one line.
 */
@Composable
internal fun BesideOrUnderIfNeeded(
    trail: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    gap: Dp = 8.dp,
    /** The room around [trail] when it is under [lead]. */
    underStart: Dp = 0.dp,
    underBottom: Dp = 0.dp,
    isMeasured: Boolean = isLargeText(),
    lead: @Composable (Modifier) -> Unit,
) {
    if (!isMeasured) {
        BesideOrUnder(trail, modifier, gap, isUnder = false, lead)
        return
    }
    Layout(
        content = {
            Box(propagateMinConstraints = true) { lead(Modifier) }
            Box { trail() }
        },
        modifier = modifier,
    ) { (first, second), constraints ->
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val trailing = second.measure(loose)
        val taken = if (trailing.width == 0) 0 else trailing.width + gap.roundToPx()
        val between = if (taken == 0) 0 else LINES_APART.roundToPx()
        val isBeside = first.maxIntrinsicWidth(constraints.maxHeight) + taken <= constraints.maxWidth
        val width = if (isBeside) constraints.maxWidth - taken else constraints.maxWidth
        val leading = first.measure(loose.copy(minWidth = width, maxWidth = width))
        val height = if (isBeside) maxOf(leading.height, trailing.height) else leading.height + between + trailing.height + underBottom.roundToPx()
        val tall = maxOf(height, constraints.minHeight)
        layout(constraints.maxWidth, tall) {
            if (isBeside) {
                leading.placeRelative(0, (tall - leading.height) / 2)
                trailing.placeRelative(constraints.maxWidth - trailing.width, (tall - trailing.height) / 2)
            } else {
                leading.placeRelative(0, 0)
                trailing.placeRelative(underStart.roundToPx(), leading.height + between)
            }
        }
    }
}

/**
 * The gap between lines of buttons that wrapped. At the usual text size their touch areas,
 * which are taller than the buttons, leave one already.
 */
@Composable
internal fun wrappedGap(): Dp = if (isLargeText()) 8.dp else 0.dp

/**
 * A header that sits above a list and does not scroll with it. At 200% text the same header
 * took more than half of the screen and left the list a sliver, so past [LARGE_TEXT_SCALE] it is
 * held to [share] of the screen height and scrolls inside that.
 */
@Composable
fun Modifier.cappedAtLargeText(share: Float = 0.3f): Modifier {
    if (!isLargeText()) return this
    val limit = (LocalConfiguration.current.screenHeightDp * share).dp
    return this.heightIn(max = limit).verticalScroll(rememberScrollState())
}
