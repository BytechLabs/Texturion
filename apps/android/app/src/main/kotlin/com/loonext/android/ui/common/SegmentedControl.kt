package com.loonext.android.ui.common

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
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
 * width, or with [byLabel] a share that follows how long its label is. The web twin is `apps/web/src/components/ui/segmented-control.tsx`.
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
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    Row(
        modifier
            .then(if (fill) Modifier.fillMaxWidth() else Modifier)
            .background(MaterialTheme.colorScheme.surfaceContainerHigh, CircleShape)
            .padding(3.dp)
            .selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        segments.forEach { segment ->
            val share = if (byLabel) {
                val label = measurer.measure(segment.label, LocalTextStyle.current.copy(fontSize = labelSize, fontWeight = FontWeight.SemiBold), maxLines = 1)
                label.size.width + with(density) { labelPadding.toPx() } * 2
            } else {
                1f
            }
            val chosen = segment.value == selected
            val container by animateColorAsState(
                if (chosen) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh,
                label = "segment-fill",
            )
            val content = if (chosen) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant
            Row(
                Modifier
                    .then(if (fill) Modifier.weight(share) else Modifier)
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
                    .padding(horizontal = labelPadding),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    segment.label,
                    color = content,
                    fontSize = labelSize,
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
}
