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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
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
            // Somebody is going there: "Today 9 AM" and "Due today 9 AM" are told apart before they are read.
            if (line.visit) {
                Icon(Icons.Outlined.Event, contentDescription = null, tint = colors.ink, modifier = Modifier.size(IconSize.Default))
            }
            // With large text the button goes under the words rather than squeezing them.
            FlowRow(
                Modifier.weight(1f),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f).widthIn(min = 150.dp).semantics { liveRegion = LiveRegionMode.Polite }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            line.title,
                            Modifier.weight(1f, fill = false),
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = if (line.quiet) FontWeight.Normal else FontWeight.SemiBold,
                            color = colors.ink,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        // Beside the words, as it is beside the name, so it isn't taken for more of the button.
                        Icon(
                            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                            contentDescription = null,
                            tint = colors.ink,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                    if (line.detail.isNotEmpty()) LineUnder(line.detail, visit = false, colors.ink.copy(alpha = UNDER_ALPHA))
                }
                line.step?.let { NextStepButton(it, line.tone) }
            }
        }
    }
}

private const val SLIDE_MS = 180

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
