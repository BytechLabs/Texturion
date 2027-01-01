package com.loonext.android.features.tasks

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.isElsewhere
import com.loonext.android.core.time.zoneNameId
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.isLargeText
import com.loonext.android.ui.common.touchTarget
import com.loonext.android.ui.theme.BrandColor
import java.time.LocalDate
import java.time.ZoneId

/**
 * What the list, Planner and the task's own screen share: the done circle, the
 * assignee avatar and the colour of a warning.
 */

internal val TASK_SIDE = 18.dp
internal val TASK_CIRCLE = 23.dp
internal val TASK_TOUCH = 48.dp

/** Lines a circle or a row's icon up with the headings. Its touch target reaches further out. */
internal val TASK_ROW_START = TASK_SIDE - (TASK_TOUCH - TASK_CIRCLE) / 2

/**
 * The round derived-done toggle: hollow 1.8dp muted ring → lime fill with an
 * ink check. The write behind it is always the source-message PATCH.
 */
@Composable
internal fun DoneCircle(
    done: Boolean,
    onToggle: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    touch: Dp = 36.dp,
    /** #722: false draws the state only, for a task the server will not let this member flip. */
    enabled: Boolean = true,
    /**
     * What ticking it does. One name for both states: the check box says whether it is
     * checked, so "Mark not done, check box" no longer has to be decoded as "this is done".
     */
    label: String = t("contactsTasks.markDone"),
) {
    Box(
        modifier
            .touchTarget()
            .size(touch)
            .clip(CircleShape)
            .then(
                if (enabled) {
                    Modifier
                        .clickable(role = Role.Checkbox) { onToggle(!done) }
                        .semantics {
                            contentDescription = label
                            toggleableState = ToggleableState(done)
                        }
                } else {
                    Modifier
                },
            ),
        contentAlignment = Alignment.Center,
    ) {
        if (done) {
            Box(
                Modifier
                    .size(TASK_CIRCLE)
                    .background(MaterialTheme.colorScheme.tertiary, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.Outlined.Check,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onTertiary,
                    modifier = Modifier.size(IconSize.Small),
                )
            }
        } else {
            Box(
                Modifier
                    .size(TASK_CIRCLE)
                    .border(1.8.dp, MaterialTheme.colorScheme.onSurfaceVariant, CircleShape),
            )
        }
    }
}

@Composable
internal fun TaskSectionHeading(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.titleSmall, modifier = modifier.padding(bottom = 4.dp).asHeading())
}

/**
 * Small initials avatar on the avatar tint (row assignees, note authors).
 *
 * Kept as a named local because four call sites read better with it, but the badge is
 * the shared component. Like `AvatarCircle` on For You, taking `fontSize` as a
 * parameter is what hid this one from the #569 sweep: the box size and the glyph
 * literal never appeared in the same file, so nothing looked like the bug.
 *
 * The smallest caller is 18dp, where the bound starts working at about 1.1x — a note
 * author's initials are the tightest badge in the app.
 */
@Composable
internal fun TaskAvatar(
    name: String?,
    size: Dp = 28.dp,
    fontSize: TextUnit = 9.5.sp,
    modifier: Modifier = Modifier,
    memberId: String? = null,
) {
    InitialsAvatar(name, size, modifier = modifier, glyph = fontSize, memberId = memberId)
}

/** Amber follows the app's own light or dark choice, not the phone's. */
@Composable
internal fun warningInk(): Color =
    if (MaterialTheme.colorScheme.background.luminance() < 0.5f) BrandColor.DarkAmber else BrandColor.Amber

/**
 * "Pacific Time", where this phone's own clock says something else. It stands
 * where times are picked and planned (D271).
 */
@Composable
internal fun ZoneLine(modifier: Modifier = Modifier, zone: ZoneId = LocalWorkspaceZone.current) {
    if (!isElsewhere(zone)) return
    Text(
        TimestampFormat.timezoneTitle(zoneNameId(zone), LocalAppLocale.current),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier,
    )
}

/** What stands above a day in a week: "Thu", or "T" where large text would cut it off. */
@Composable
internal fun weekdayHead(day: LocalDate): String {
    val locale = LocalAppLocale.current
    return if (isLargeText()) TimestampFormat.weekdayLetter(day, locale) else TimestampFormat.shortWeekday(day, locale)
}
