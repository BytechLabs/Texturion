package com.loonext.android.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.ui.theme.BrandColor
import com.loonext.android.ui.theme.isDarkTheme

/**
 * The shared "paper & olive" design-system kit (Loonext Mobile.dc.html).
 * Every surface composes these instead of re-deriving the grammar:
 *  - [PaperCard]      rounded-22 paper card that rows live inside
 *  - [SectionHeader]  small label + olive tabular count
 *  - [ScreenTitle]    the Bricolage display heading ("For you", "Inbox"…)
 *  - [DsChip]         pill status chip (lime by default)
 *  - [RowDivider]     hairline between card rows
 *  - [AttentionDot]   the coral unread/alert dot
 */

@Composable
fun PaperCard(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    Surface(
        modifier = modifier,
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surface,
    ) { Column(content = content) }
}

/**
 * #731: what a group heading is, so it never reads as one of the rows under it.
 * Smaller and muted, against a row's 13.5sp title in the ink colour (web:
 * `GROUP_HEADING_CLASS` against `NAV_LINK_CLASS`).
 * `SectionHeadingStyleTest` pins the difference.
 */
object SectionHeadingStyle {
    val fontSize: TextUnit = 12.5.sp
    val weight: FontWeight = FontWeight.SemiBold
}

/**
 * #733: the small label over a group or a list. Every such
 * label on the phone is this one; `SectionLabelGuardTest` fails a screen that
 * draws its own. [color] is for the few that carry a state (a cap, a pacing warning).
 */
@Composable
fun SectionLabel(
    label: String,
    modifier: Modifier = Modifier,
    color: Color = MaterialTheme.colorScheme.onSurfaceVariant,
) {
    Text(
        label,
        modifier = modifier,
        style = MaterialTheme.typography.labelSmall.copy(
            fontSize = SectionHeadingStyle.fontSize,
            fontWeight = SectionHeadingStyle.weight,
        ),
        color = color,
    )
}

/** The name of a form field or a choice, written above it. A [SectionLabel] heads a group. */
@Composable
fun FieldLabel(label: String, modifier: Modifier = Modifier) {
    Text(
        label,
        modifier = modifier,
        style = MaterialTheme.typography.labelLarge.copy(fontSize = 13.sp),
        color = MaterialTheme.colorScheme.onSurface,
    )
}

@Composable
fun SectionHeader(
    label: String,
    modifier: Modifier = Modifier,
    count: Int? = null,
    /** Said at the far end of the line, such as what the rows add up to. */
    note: String? = null,
) {
    Row(
        modifier = modifier
            .padding(start = 6.dp, end = 6.dp, bottom = 7.dp)
            .semantics(mergeDescendants = true) { heading() },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        SectionLabel(label)
        if (count != null && count > 0) {
            CountPill(count, modifier = Modifier.padding(start = 8.dp))
        }
        if (note != null) {
            Spacer(Modifier.weight(1f))
            SectionLabel(note)
        }
    }
}

/** The big screen heading: Bricolage SemiBold 30sp, tight tracking. */
@Composable
fun ScreenTitle(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        modifier = modifier.semantics { heading() },
        style = MaterialTheme.typography.headlineMedium.copy(fontSize = 30.sp),
        color = MaterialTheme.colorScheme.onBackground,
    )
}

/** Pill chip. Defaults to the pale-lime "signal" look ("New lead"). */
@Composable
fun DsChip(
    text: String,
    modifier: Modifier = Modifier,
    container: Color = MaterialTheme.colorScheme.primaryContainer,
    content: Color = MaterialTheme.colorScheme.onPrimaryContainer,
) {
    Surface(modifier = modifier, shape = CircleShape, color = container) {
        Text(
            text,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
            style = MaterialTheme.typography.labelSmall.copy(
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
            ),
            color = content,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun RowDivider(modifier: Modifier = Modifier) {
    HorizontalDivider(
        modifier = modifier,
        thickness = 1.dp,
        color = MaterialTheme.colorScheme.outlineVariant,
    )
}

/** The coral attention dot — unread marks, live badges. Never an error. */
@Composable
fun AttentionDot(modifier: Modifier = Modifier, size: Dp = 8.dp) {
    val c = if (isDarkTheme()) BrandColor.DarkCoral else BrandColor.Coral
    Box(
        modifier
            .size(size)
            .background(c, CircleShape),
    )
}
