package com.loonext.android.features.thread

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.features.tasks.WarningLine
import com.loonext.android.ui.common.IconSize

/**
 * The line under a customer's name (D245). It says the one thing that needs
 * somebody now, with the one button for it, in a colour that says which kind it
 * is, and slides in when that changes. With nothing pressing it says quietly
 * what comes next, and with nothing open it isn't there. Its words open the
 * customer's page, as the name over it does.
 *
 * Mirrors apps/web/src/components/thread/work-bar.tsx.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun WorkBar(lead: LeadLine?, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    if (lead == null) return
    val colors = lead.tone.colors()
    val fill by animateColorAsState(colors.fill, tween(SLIDE_MS), label = "lead-fill")
    AnimatedContent(
        targetState = lead,
        contentKey = { it.id },
        transitionSpec = { (slideInVertically(tween(SLIDE_MS)) { -it / 2 } + fadeIn()) togetherWith fadeOut() },
        label = "lead",
        // A black text scrolling under a black line would look like one shape.
        modifier = modifier
            .fillMaxWidth()
            .background(talkColor())
            .padding(bottom = if (lead.tone == LeadTone.PLAIN) 0.dp else 4.dp)
            .background(fill),
    ) { line ->
        val opens = t("thread.openWorkAria", "line" to listOf(line.title, line.detail).filter { it.isNotEmpty() }.joinToString(", "))
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 52.dp)
                .clickable(role = Role.Button, onClickLabel = opens, onClick = onOpen)
                .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val isOutdated = line.told == Told.OUTDATED
            // Somebody is going there: "Today 9 AM" and "Due today 9 AM" are told apart before they are read.
            if (line.visit) {
                val sign = if (isOutdated) Icons.Outlined.WarningAmber else Icons.Outlined.Event
                Icon(sign, contentDescription = null, tint = colors.ink, modifier = Modifier.size(IconSize.Default))
            }
            // With large text the button goes under the words rather than squeezing them.
            FlowRow(
                Modifier.weight(1f),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f).widthIn(min = wordsMin()).semantics { liveRegion = LiveRegionMode.Polite }) {
                    TitleWithArrow(
                        line.title,
                        Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                        colors.ink,
                        fontWeight = if (line.quiet) FontWeight.Normal else FontWeight.SemiBold,
                        // A time somebody was told is never cut off.
                        maxLines = if (line.told == null) 2 else Int.MAX_VALUE,
                    )
                    if (line.warns) {
                        WarningLine(line.detail, ink = colors.ink)
                    } else if (line.detail.isNotEmpty()) {
                        LineUnder(line.detail, visit = false, colors.ink.copy(alpha = UNDER_ALPHA), maxLines = if (isOutdated) Int.MAX_VALUE else 1)
                    }
                }
                line.step?.let { NextStepButton(it, line.tone) }
            }
        }
    }
}

/**
 * The words of a line, in two lines at most, and after the last of them the arrow that says
 * what a press does: beside the words, so it isn't taken for more of the button.
 */
@Composable
internal fun TitleWithArrow(
    title: String,
    /** Null on a line that nothing more can be done with. */
    arrow: ImageVector?,
    color: Color,
    fontWeight: FontWeight,
    arrowColor: Color = color,
    style: TextStyle = MaterialTheme.typography.bodyMedium,
    maxLines: Int = 2,
) {
    val size = with(LocalDensity.current) { IconSize.Small.toSp() }
    val icon = arrow?.let { vector ->
        InlineTextContent(Placeholder(size, size, PlaceholderVerticalAlign.TextCenter)) {
            Icon(vector, contentDescription = null, tint = arrowColor, modifier = Modifier.size(IconSize.Small))
        }
    }
    Text(
        buildAnnotatedString {
            append(title)
            if (icon != null) {
                append(NO_BREAK_SPACE)
                appendInlineContent(ARROW)
            }
        },
        // The arrow stands in the text as a character nobody should hear.
        Modifier.clearAndSetSemantics { text = AnnotatedString(title) },
        inlineContent = if (icon == null) emptyMap() else mapOf(ARROW to icon),
        style = style,
        fontWeight = fontWeight,
        color = color,
        maxLines = maxLines,
        overflow = TextOverflow.Ellipsis,
    )
}

private const val ARROW = "arrow"
private const val NO_BREAK_SPACE = "\u00A0"

private const val SLIDE_MS = 180

/** Narrower than this and the words are hard to read, so a button beside them goes under them. It grows with the text. */
@Composable
internal fun wordsMin(): Dp = 150.dp * LocalDensity.current.fontScale

/** Quieter than the words over it, and still easy to read on a colour. */
internal const val UNDER_ALPHA = 0.85f

/** When somebody is expected, with a calendar, or when it is due, without one. */
@Composable
internal fun LineUnder(text: String, visit: Boolean, color: Color, maxLines: Int = 1) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        if (visit) {
            Icon(Icons.Outlined.Event, contentDescription = null, tint = color, modifier = Modifier.size(IconSize.Small))
        }
        Text(text, style = MaterialTheme.typography.bodySmall, color = color, maxLines = maxLines, overflow = TextOverflow.Ellipsis)
    }
}
