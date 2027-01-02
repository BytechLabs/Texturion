package com.loonext.android.features.settings

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableIntState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import kotlinx.coroutines.delay
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import com.loonext.android.core.i18n.t
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.assertAboveIme
import com.loonext.android.ui.theme.BrandColor
import com.loonext.android.ui.theme.isDarkTheme

/**
 * Shared settings primitives: paper cards (never shadows, never a hairline
 * outline — MOBILE-DESIGN.md "Grammar": paper, radius 22), calm status pills,
 * confirm dialogs, and the external-browser opener the billing surfaces
 * require (store rules: hosted Stripe pages open in the REAL browser via
 * ACTION_VIEW, never a webview or custom tab).
 */

/** The space between two settings in one card. */
internal val SETTING_GAP = 20.dp

/** The narrowest a row's text gets before its button moves to the next line. */
private val ROW_TEXT_MIN = 140.dp

/** #178: every fair-use mention (Usage, Billing) links to the same policy. */
internal const val FAIR_USE_URL = "https://loonext.com/legal/fair-use"

/**
 * #719: the setting a search result opened this section for. A card whose
 * `anchor` is this id scrolls into view and flashes once; every other card
 * ignores it, and an id no card carries simply opens the section.
 */
internal val LocalSettingsAnchor = compositionLocalOf<String?> { null }

private class AnchorHighlight(val requester: BringIntoViewRequester) {
    var isOn by mutableStateOf(false)
}

/** Brings a search result's setting into view, then says for a moment that it is the one. */
@Composable
private fun rememberAnchorHighlight(anchor: String?): AnchorHighlight {
    val highlight = remember { AnchorHighlight(BringIntoViewRequester()) }
    val isTarget = anchor != null && anchor == LocalSettingsAnchor.current
    LaunchedEffect(isTarget) {
        if (!isTarget) return@LaunchedEffect
        // A beat for the section to lay out, then bring the setting into view.
        delay(250)
        highlight.requester.bringIntoView()
        highlight.isOn = true
        delay(1800)
        highlight.isOn = false
    }
    return highlight
}

/** The one switch a card is about, beside its title. */
class CardSwitch(val checked: Boolean, val enabled: Boolean, val onCheckedChange: (Boolean) -> Unit)

/**
 * One thing to set. [title] is left out by rows, which name themselves, and where the page's own title says it. A card about a single
 * switch passes it as [toggle], which the title names, and [content] is what the switch opens.
 */
@Composable
fun SettingsCard(
    /** Left out when the page has one card and its own title says it. */
    title: String? = null,
    description: String? = null,
    modifier: Modifier = Modifier,
    /** #719: this card's id in the settings index (see SettingsSearch.kt). */
    anchor: String? = null,
    phoneNumber: String? = null,
    toggle: CardSwitch? = null,
    /**
     * What the card is set to now. With it the card starts shut and shows only this line. Leave it
     * out while something in the card is unsaved, and the card can't be shut over it.
     */
    summary: String? = null,
    /** What needs somebody, shown whether the card is open or not. */
    notice: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val highlight = rememberAnchorHighlight(anchor)
    val isSearchedFor = anchor != null && anchor == LocalSettingsAnchor.current
    var isOpen by rememberSaveable(anchor, isSearchedFor) { mutableStateOf(isSearchedFor) }
    val holds = remember { mutableIntStateOf(0) }
    val canFold = summary != null && holds.intValue == 0
    val isFolded = canFold && !isOpen
    val bottom = if (title == null) 6.dp else 16.dp
    val fill by animateColorAsState(
        if (highlight.isOn) MaterialTheme.colorScheme.tertiaryContainer else MaterialTheme.colorScheme.surface,
        animationSpec = tween(durationMillis = 400),
        label = "settings-anchor-flash",
    )
    Column(
        modifier = modifier
            .bringIntoViewRequester(highlight.requester)
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp)
            // #462: "In light mode, some sections are very hard to determine,
            // like in dark mode the borders are legible, not in light mode."
            //
            // This card was TRANSPARENT with a 1dp `outlineVariant` border at
            // radius 12, and that is three departures from MOBILE-DESIGN.md,
            // which says cards are "paper, radius 22 … rows inside with 1px
            // #F0F0E8 dividers (outlineVariant)". `outlineVariant` is the
            // token for dividers INSIDE a card, not for its edge.
            //
            // The measurements say the rest: that border was ΔL* 1.1 against
            // the light canvas (#F0F0E8 on #F3F3EE) and ΔL* 7.6 against the
            // dark one. One bug, visible in exactly one theme — which is why
            // it read as a light-mode problem. The paper fill is the
            // separation, in both themes, and it is what iOS has always drawn.
            .background(
                color = fill,
                shape = MaterialTheme.shapes.large,
            )
            .padding(bottom = if (isFolded) 0.dp else bottom),
    ) {
        val flip = toggle?.let { switch ->
            CardSwitch(switch.checked, switch.enabled) { next ->
                // Turned on, it shows what goes out from now on.
                isOpen = next
                switch.onCheckedChange(next)
            }
        }
        Row(
            Modifier
                .clip(MaterialTheme.shapes.large)
                .then(
                    when {
                        // All of the header opens and shuts the card, except its switch.
                        canFold -> Modifier.folds(isOpen) { isOpen = !isOpen }
                        // Held open, a press on the name does nothing rather than switch a text off.
                        flip != null && summary == null -> Modifier.toggleable(
                            value = flip.checked,
                            enabled = flip.enabled,
                            role = Role.Switch,
                            onValueChange = flip.onCheckedChange,
                        )
                        else -> Modifier
                    },
                )
                .padding(
                    start = 16.dp,
                    end = 16.dp,
                    // A number that copies brings its own space above and below: it is a touch target.
                    top = when {
                        title == null -> 6.dp
                        phoneNumber == null -> 16.dp
                        else -> 4.dp
                    },
                    bottom = when {
                        isFolded -> 16.dp
                        canFold -> 12.dp
                        else -> 0.dp
                    },
                ),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                if (title != null) {
                    CopyablePhoneNumber(phoneNumber, label = title, style = MaterialTheme.typography.titleMedium)
                }
                if (isFolded) {
                    Text(
                        summary.orEmpty(),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                } else if (description != null) {
                    Text(
                        description,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = if (title == null) 0.dp else 2.dp),
                    )
                }
            }
            if (canFold) {
                val turn by animateFloatAsState(if (isOpen) 180f else 0f)
                Icon(
                    Icons.Outlined.ExpandMore,
                    contentDescription = null,
                    modifier = Modifier.padding(start = 12.dp).size(IconSize.Default).rotate(turn),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (flip != null) {
                Spacer(Modifier.width(12.dp))
                Switch(
                    checked = flip.checked,
                    onCheckedChange = flip.onCheckedChange.takeIf { summary != null },
                    enabled = flip.enabled,
                    modifier = if (summary != null) Modifier.semantics { contentDescription = title.orEmpty() } else Modifier,
                )
            }
        }
        if (notice != null) {
            Column(
                Modifier
                    .padding(horizontal = 16.dp)
                    .spaceUnlessEmpty(
                        above = if (canFold) 0.dp else 12.dp,
                        below = if (isFolded) 16.dp else if (canFold) 12.dp else 0.dp,
                    ),
                content = notice,
            )
        }
        if (isFolded) return@Column
        val hasSpaceAbove = !canFold && (description != null || (title != null && phoneNumber == null))
        Column(
            Modifier
                .padding(horizontal = 16.dp)
                .spaceUnlessEmpty(above = if (hasSpaceAbove) 12.dp else 0.dp),
        ) {
            CompositionLocalProvider(LocalCardHolds provides holds) { content() }
        }
    }
}

private val LocalCardHolds = compositionLocalOf<MutableIntState?> { null }

/** Keeps the settings card around it open, while shutting it would lose something. */
@Composable
internal fun KeepsCardOpen(isNeeded: Boolean) {
    val holds = LocalCardHolds.current ?: return
    DisposableEffect(holds, isNeeded) {
        if (isNeeded) holds.intValue += 1
        onDispose { if (isNeeded) holds.intValue -= 1 }
    }
}

private fun Modifier.folds(isOpen: Boolean, onPress: () -> Unit) =
    clickable(role = Role.Button, onClick = onPress).semantics {
        if (isOpen) collapse { onPress(); true } else expand { onPress(); true }
    }

/** A switch that is off opens nothing, and its card should not leave room for it. */
private fun Modifier.spaceUnlessEmpty(above: Dp, below: Dp = 0.dp) = layout { measurable, constraints ->
    val content = measurable.measure(constraints)
    val top = if (content.height == 0) 0 else above.roundToPx()
    val bottom = if (content.height == 0) 0 else below.roundToPx()
    layout(content.width, top + content.height + bottom) { content.place(0, top) }
}

/** A setting inside a card that search opens on its own, for a card that holds several. */
@Composable
internal fun SettingsRowAnchor(anchor: String, content: @Composable ColumnScope.() -> Unit) {
    val highlight = rememberAnchorHighlight(anchor)
    val tint = MaterialTheme.colorScheme.tertiaryContainer
    val fill by animateColorAsState(
        if (highlight.isOn) tint else tint.copy(alpha = 0f),
        animationSpec = tween(durationMillis = 400),
        label = "settings-row-anchor-flash",
    )
    Column(
        Modifier
            .bringIntoViewRequester(highlight.requester)
            .fillMaxWidth()
            .background(fill, MaterialTheme.shapes.small),
        content = content,
    )
}

/** The name of a setting and a line about it, above the control that changes it. */
@Composable
internal fun LabelAndHint(label: String, hint: String? = null) {
    Text(label, style = MaterialTheme.typography.bodyLarge)
    if (hint != null) ReadOnlyLine(hint, Modifier.padding(top = 2.dp))
    Spacer(Modifier.height(8.dp))
}

/**
 * One row of a card: a name, a line about it, and one small button at the end. The button moves
 * below the text when the two don't fit side by side. [content] is what the row says or opens
 * underneath.
 */
@Composable
internal fun SettingRow(
    label: String,
    hint: String? = null,
    control: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit = {},
) {
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                Modifier
                    .weight(1f)
                    .widthIn(min = ROW_TEXT_MIN)
                    .semantics(mergeDescendants = true) {},
            ) {
                Text(label, style = MaterialTheme.typography.bodyLarge)
                if (hint != null) ReadOnlyLine(hint, Modifier.padding(top = 2.dp))
            }
            control?.invoke()
        }
        content()
    }
}

/** Buttons side by side. One that doesn't fit moves to the next line. */
@Composable
internal fun ButtonFlow(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    FlowRow(
        modifier,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) { content() }
}

/** Honest read-only line for members ("Only owners and admins can…"). */
@Composable
fun ReadOnlyLine(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier,
    )
}

/** Opens and closes what sits below it, for the part most people never need. */
@Composable
internal fun FoldButton(
    label: String,
    isOpen: Boolean,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
    compact: Boolean = false,
) {
    val turn by animateFloatAsState(if (isOpen) 180f else 0f)
    SecondaryButton(
        onClick = onToggle,
        compact = compact,
        modifier = modifier.semantics {
            if (isOpen) collapse { onToggle(); true } else expand { onToggle(); true }
        },
    ) {
        Text(label)
        Spacer(Modifier.width(6.dp))
        Icon(
            Icons.Outlined.ExpandMore,
            contentDescription = null,
            modifier = Modifier.size(IconSize.Default).rotate(turn),
        )
    }
}

/** One setting that is on or off. Pressing anywhere on the row changes it. */
@Composable
fun LabeledSwitchRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    supporting: String? = null,
    enabled: Boolean = true,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .toggleable(
                value = checked,
                enabled = enabled,
                role = Role.Switch,
                onValueChange = onCheckedChange,
            )
            .heightIn(min = 48.dp)
            .padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyLarge)
            if (supporting != null) {
                Text(
                    supporting,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Spacer(Modifier.width(12.dp))
        Switch(checked = checked, onCheckedChange = null, enabled = enabled)
    }
}

enum class PillTone { Positive, Warn, Bad, Neutral }

/** Flat status pill: tinted background, no elevation (hairline system). */
@Composable
fun StatusPill(label: String, tone: PillTone, modifier: Modifier = Modifier, icon: ImageVector? = null) {
    val (bg, fg) = when (tone) {
        PillTone.Positive ->
            MaterialTheme.colorScheme.primaryContainer to
                MaterialTheme.colorScheme.onPrimaryContainer

        PillTone.Warn ->
            if (isDarkTheme()) {
                BrandColor.DarkAmberBg to BrandColor.DarkAmber
            } else {
                BrandColor.AmberBg to BrandColor.Amber
            }

        PillTone.Bad ->
            MaterialTheme.colorScheme.error.copy(alpha = 0.1f) to
                MaterialTheme.colorScheme.error

        PillTone.Neutral ->
            MaterialTheme.colorScheme.surfaceContainerHigh to
                MaterialTheme.colorScheme.onSurfaceVariant
    }
    Row(
        modifier
            .background(bg, RoundedCornerShape(percent = 50))
            .padding(horizontal = 8.dp, vertical = 3.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(IconSize.Small))
        Text(label, style = MaterialTheme.typography.labelSmall, color = fg)
    }
}

/** What needs somebody on this settings screen now: the triangle, one line and what to press. */
@Composable
internal fun AttentionNotice(text: String, buttons: (@Composable () -> Unit)? = null) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp)
            .background(
                if (isDarkTheme()) BrandColor.DarkAmberBg else BrandColor.AmberBg,
                RoundedCornerShape(12.dp),
            )
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(
                Icons.Outlined.WarningAmber,
                contentDescription = null,
                tint = warningInk(),
                modifier = Modifier.padding(top = 2.dp).size(IconSize.Default),
            )
            Text(text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        }
        if (buttons != null) ButtonFlow(content = buttons)
    }
}

/** On whatever waits for somebody here to do something. */
@Composable
internal fun ActionNeededPill() =
    StatusPill(t("settingsMore.statusActionNeeded"), PillTone.Warn, icon = Icons.Outlined.WarningAmber)

fun copyToClipboard(context: Context, label: String, text: String) {
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText(label, text))
}

/**
 * Hosted Stripe pages and the fair-use policy open in the user's REAL
 * browser (ACTION_VIEW): store rules treat an embedded webview around an
 * external payment page as a violation, and a custom tab is not sufficient.
 */
fun openExternal(context: Context, url: String) {
    context.startActivity(
        Intent(Intent.ACTION_VIEW, url.toUri()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )
}

/**
 * How loudly a [ReachNote] speaks.
 *
 * [Neutral] is the default because most notes explain a limit the owner has
 * already accepted. [Warn] is for the notes that report a CONTRADICTION the
 * owner has not seen — where the setting and the copy disagree — and it exists
 * because a muted grey line reads as an optional tip, which is the one thing
 * such a note must never read as.
 */
enum class NoteTone { Neutral, Warn }

/** A quiet message-bubble preview: exactly what the customer receives. */
@Composable
fun PreviewBubble(
    text: String,
    modifier: Modifier = Modifier,
    label: String? = null,
    color: Color = MaterialTheme.colorScheme.surfaceContainerHigh,
) {
    Column(modifier.padding(top = 10.dp)) {
        if (label != null) {
            Text(
                label,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(4.dp))
        }
        Text(
            text,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    color,
                    RoundedCornerShape(12.dp),
                )
                .padding(12.dp),
        )
    }
}

/**
 * A quiet line under a switch, for a feature that is ON but cannot reach every
 * customer yet. Says which destinations it will not reach and why, so a switch
 * never reads as working when it is not.
 *
 * #453: [NoteTone.Warn] carries the amber of [PillTone.Warn] — the same colour
 * this app already uses for "needs attention" — and announces itself, because
 * the warning it carries is that an away message is promising an emergency
 * path that is switched off. Web styles that state as a warning with
 * `role="alert"`; matching it here is what keeps the three clients honest.
 */
@Composable
fun ReachNote(
    text: String,
    modifier: Modifier = Modifier,
    tone: NoteTone = NoteTone.Neutral,
) {
    val (bg, fg) = when (tone) {
        NoteTone.Neutral ->
            MaterialTheme.colorScheme.surfaceContainerHigh to
                MaterialTheme.colorScheme.onSurfaceVariant

        NoteTone.Warn ->
            if (isDarkTheme()) {
                BrandColor.DarkAmberBg to BrandColor.DarkAmber
            } else {
                BrandColor.AmberBg to BrandColor.Amber
            }
    }
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = fg,
        modifier = modifier
            .fillMaxWidth()
            .padding(top = 8.dp)
            .background(bg, RoundedCornerShape(10.dp))
            .padding(horizontal = 12.dp, vertical = 8.dp)
            .then(
                // Polite, not Assertive: it should be read when TalkBack
                // reaches a natural break, not cut off the label the owner
                // just toggled.
                if (tone == NoteTone.Warn) {
                    Modifier.semantics { liveRegion = LiveRegionMode.Polite }
                } else {
                    Modifier
                },
            ),
    )
}
