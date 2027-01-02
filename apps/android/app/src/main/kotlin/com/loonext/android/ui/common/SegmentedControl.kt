package com.loonext.android.ui.common

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.sp


/** One choice in a [SegmentedControl]. [badge] draws a quiet [CountPill] after the label. */
data class Segment<T>(
    val value: T,
    val label: String,
    val badge: Int? = null,
)

/** [Md] is the page-level switcher, [Sm] sits inside a card. */
enum class SegmentedSize { Md, Sm }

/**
 * #733: the one segmented control. A single-choice pill track: an inset track,
 * an ink pill on the chosen segment, equal-height segments. Read as a radio
 * group, so a screen reader says "selected" and "radio button" the way the
 * web's `radiogroup` does. [fill] gives every segment an equal share of the
 * width. With [byLabel], or when a label is too long for its share, the shares follow the labels.
 * A word that still wouldn't fit, in large text, is drawn smaller and never cut ([fitSegments]).
 * The web twin is `apps/web/src/components/ui/segmented-control.tsx`.
 *
 * Not for a multi-select row of filter chips, or a list of option cards.
 * `SegmentedControlGuardTest` fails on a hand-rolled one elsewhere.
 */
@Composable
fun <T> SegmentedControl(
    segments: List<Segment<T>>,
    selected: T,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    size: SegmentedSize = SegmentedSize.Md,
    fill: Boolean = false,
    byLabel: Boolean = false,
    labelPadding: Dp = 11.dp,
    labelLines: Int = 1,
    minSegmentWidth: Dp = 44.dp,
) {
    val haptics = rememberHaptics()
    val labelSize = if (size == SegmentedSize.Md && labelLines == 1) 13.sp else 12.sp
    val track = modifier
        .background(MaterialTheme.colorScheme.surfaceContainerHigh, CircleShape)
        .padding(TRACK_PADDING)
        .selectableGroup()
    val choices: @Composable RowScope.(SegmentFit?) -> Unit = { fit ->
        segments.forEachIndexed { index, segment ->
            val chosen = segment.value == selected
            val container by animateColorAsState(
                if (chosen) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh,
                label = "segment-fill",
            )
            val content = if (chosen) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant
            Row(
                Modifier
                    .then(if (fit != null) Modifier.weight(fit.shares[index]) else Modifier)
                    .heightIn(min = if (size == SegmentedSize.Md) 44.dp else 36.dp)
                    .widthIn(min = minSegmentWidth)
                    .clip(CircleShape)
                    .background(container, CircleShape)
                    .selectable(
                        selected = chosen,
                        role = Role.RadioButton,
                        onClick = {
                            if (!chosen) {
                                haptics.tap()
                                onSelect(segment.value)
                            }
                        },
                    )
                    .padding(horizontal = fit?.padding ?: labelPadding),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    segment.label,
                    color = content,
                    fontSize = labelSize * (fit?.scale ?: 1f),
                    fontWeight = if (chosen) FontWeight.SemiBold else FontWeight.Medium,
                    maxLines = labelLines,
                    textAlign = TextAlign.Center,
                    overflow = TextOverflow.Ellipsis,
                )
                segment.badge?.let { count ->
                    if (count > 0) CountPill(count)
                }
            }
        }
    }
    // In large text one that is as wide as its labels wouldn't fit either, so it takes the width too.
    if (!fill && !isLargeText()) {
        Row(track, Arrangement.spacedBy(SEGMENT_GAP), Alignment.CenterVertically) { choices(null) }
        return
    }
    val measurer = rememberTextMeasurer()
    val style = LocalTextStyle.current.copy(fontSize = labelSize, fontWeight = FontWeight.SemiBold)
    val density = LocalDensity.current
    BoxWithConstraints(track.fillMaxWidth()) {
        val fit = remember(segments, maxWidth, style, density, byLabel, labelPadding, labelLines) {
            val labels = segments.map { measurer.measure(it.label, style, maxLines = 1).multiParagraph }
            with(density) {
                fitSegments(
                    whole = labels.map { it.maxIntrinsicWidth.toDp() + 0.5.dp },
                    // A label on two lines needs the room of its longest word.
                    least = labels.map { (if (labelLines > 1) it.minIntrinsicWidth else it.maxIntrinsicWidth).toDp() + 0.5.dp },
                    badges = segments.map { if ((it.badge ?: 0) > 0) 32.sp.toDp() else 0.dp },
                    room = maxWidth - SEGMENT_GAP * (segments.size - 1),
                    padding = labelPadding,
                    byLabel = byLabel,
                )
            }
        }
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(SEGMENT_GAP), Alignment.CenterVertically) { choices(fit) }
    }
}

private val TRACK_PADDING = 3.dp
private val SEGMENT_GAP = 2.dp

/** What the padding beside a label may shrink to before the label does. */
private val LEAST_PADDING = 4.dp

/** How wide each segment is beside the others, and how its label is drawn. */
internal data class SegmentFit(val shares: List<Float>, val padding: Dp, val scale: Float)

/**
 * Equal shares while every label fits in one. Then the shares follow the labels, then the
 * padding shrinks, and only then the letters.
 */
internal fun fitSegments(
    whole: List<Dp>,
    least: List<Dp>,
    badges: List<Dp>,
    room: Dp,
    padding: Dp,
    byLabel: Boolean,
): SegmentFit {
    fun sum(widths: List<Dp>) = widths.fold(0.dp) { all, width -> all + width }
    val beside = sum(badges)
    fun fits(widths: List<Dp>, padding: Dp) = sum(widths) + beside + padding * 2 * widths.size <= room
    val tightest = minOf(padding, LEAST_PADDING)
    val used = if (fits(least, padding)) padding else tightest
    val words = if (fits(whole, used)) whole else least
    val scale = if (fits(words, used)) {
        1f
    } else {
        // A hair less than the room, since letters don't shrink to the exact width.
        ((room - beside - used * 2 * words.size) / sum(words) * 0.97f).coerceIn(0.5f, 1f)
    }
    val widths = words.mapIndexed { index, word -> word * scale + badges[index] + used * 2 }
    val equal = room / widths.size
    val shares = if (!byLabel && widths.all { it <= equal }) widths.map { 1f } else widths.map { it.value }
    return SegmentFit(shares, used, scale)
}
