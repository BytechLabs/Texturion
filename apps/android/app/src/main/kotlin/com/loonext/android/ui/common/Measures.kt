package com.loonext.android.ui.common

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.Alignment
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/*
 * #540 — a measure, drawn. The hand-port of `apps/web/src/components/ui/proportion-ring.tsx`.
 *
 * A shape alone is nothing to TalkBack and nothing to somebody who cannot separate the
 * tones, so it takes a SENTENCE from the caller and never carries a figure that is not
 * also written on the card as text.
 *
 * Colour comes from the CALLER: a colour is a fill or a label, never both (D100), and
 * only the card knows which of its own tones mean what.
 */

/**
 * A proportion, as a closing ring.
 *
 * Nothing done draws NO arc rather than a dot — a round cap at zero length still
 * paints a mark, and a mark reads as a small amount of something rather than none
 * of it. A caller reporting more done than exists gets a closed ring rather than
 * an arc that has wrapped round and looks like almost nothing.
 */
@Composable
fun ProportionRing(
    value: Float,
    total: Float,
    /** What TalkBack says. A sentence, not a percentage. */
    label: String,
    color: Color,
    modifier: Modifier = Modifier,
    size: Dp = 22.dp,
    /**
     * #540: the figure INSIDE the ring, where web has always drawn one.
     *
     * Only legible on a ring large enough to hold it, which is why it arrives
     * with the size change rather than before it. Absent by default, so the
     * small rings elsewhere are unaffected.
     */
    centre: String? = null,
) {
    val safeTotal = total.coerceAtLeast(0f)
    val safeValue = value.coerceIn(0f, safeTotal)
    val fraction = if (safeTotal == 0f) 0f else safeValue / safeTotal
    val strokeDp = (size.value / 9f).coerceAtLeast(2.5f).dp

    Box(modifier.size(size), contentAlignment = Alignment.Center) {
    Canvas(
        Modifier
            .size(size)
            .semantics { contentDescription = label },
    ) {
        val stroke = strokeDp.toPx()
        val inset = stroke / 2f
        val arcSize = Size(this.size.width - stroke, this.size.height - stroke)
        // The track. Deliberately faint: it is the amount still to do, and a
        // strong ring for the part NOT done reads as a warning about work that
        // may be perfectly fine.
        drawArc(
            color = color.copy(alpha = 0.15f),
            startAngle = 0f,
            sweepAngle = 360f,
            useCenter = false,
            topLeft = Offset(inset, inset),
            size = arcSize,
            style = Stroke(width = stroke),
        )
        if (fraction > 0f) {
            drawArc(
                color = color,
                // From the top rather than from three o'clock, which is where
                // every reader expects a progress ring to start.
                startAngle = -90f,
                sweepAngle = 360f * fraction,
                useCenter = false,
                topLeft = Offset(inset, inset),
                size = arcSize,
                style = Stroke(width = stroke, cap = StrokeCap.Round),
            )
        }
    }
    // The ring already SAYS the sentence to TalkBack, so the glyph is
    // decorative to a screen reader and would otherwise be read twice.
    centre?.let {
        Text(
            it,
            style = MaterialTheme.typography.labelSmall.copy(
                fontWeight = FontWeight.SemiBold,
            ),
            color = color,
            modifier = Modifier.clearAndSetSemantics {},
        )
    }
    }
}
