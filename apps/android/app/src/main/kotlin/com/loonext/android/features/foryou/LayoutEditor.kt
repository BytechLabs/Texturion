package com.loonext.android.features.foryou

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.DragIndicator
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.zIndex
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.core.dashboard.DashboardLayout
import com.loonext.android.core.dashboard.DashboardLayouts
import com.loonext.android.core.dashboard.LayoutEntry
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.asHeading
import kotlin.math.abs

private const val UNASSIGNED_PANEL = "unassigned"

/** #736: the panels this member has on the page, and every way to change that. Each change saves at once. */
internal class PageArrangement(
    /** Null for the default. */
    stored: DashboardLayout?,
    /** What #540's set puts away. The website and both phones keep the two in step. */
    private val hidden: List<String>,
    private val locale: String?,
    /** The string is what a screen reader hears. */
    private val saveLayout: (DashboardLayout?, String) -> Unit,
    private val saveHidden: (List<String>) -> Unit,
    /** False for somebody who works alone: every task is theirs, so there is no list of tasks nobody has. */
    hasTeammates: Boolean = true,
) {
    private val layout = stored ?: DashboardLayouts.DEFAULT

    val shown: List<LayoutEntry> =
        layout.panels.filterNot { DashboardLayouts.isHidden(hidden, it.id) || (!hasTeammates && it.id == UNASSIGNED_PANEL) }

    val notShown: List<String> =
        DashboardLayouts.PANEL_IDS.filter { id -> shown.none { it.id == id } && (hasTeammates || id != UNASSIGNED_PANEL) }

    /** Puts one where another stands. */
    fun moveTo(id: String, target: String) {
        val next = DashboardLayouts.moveTo(layout, id, target)
        val place = (shown.indexOfFirst { it.id == target } + 1).toString()
        saveLayout(next, say("inbox.forYouPanelMoved", id, "position" to place, "count" to shown.size.toString()))
    }

    fun show(id: String, size: String) {
        val named = AppStrings.translate(locale, if (size == DashboardLayouts.LINE) "inbox.forYouSizeLine" else "inbox.forYouSizeThird")
        saveLayout(DashboardLayouts.show(layout, id, size), say("inbox.forYouPanelShows", id, "size" to named))
        if (DashboardLayouts.isHidden(hidden, id)) saveHidden(hidden - id)
    }

    fun hide(id: String) {
        saveLayout(DashboardLayouts.remove(layout, id), say("inbox.forYouPanelRemoved", id))
        if (DashboardLayouts.isHideable(id) && id !in hidden) saveHidden(hidden + id)
    }

    fun reset() {
        saveLayout(null, "")
        if (hidden.isNotEmpty()) saveHidden(emptyList())
    }

    private fun say(key: String, id: String, vararg vars: Pair<String, String>): String =
        AppStrings.translate(locale, key, mapOf("panel" to DashboardLayouts.label(id, locale), *vars))
}

/**
 * The page as one list, in its order. Each row is dragged to its place, or
 * moved from what pressing its handle opens, and says whether it is a line,
 * stays open, or isn't there. Mirrors
 * apps/web/src/components/for-you/arrange-page.tsx.
 */
@Composable
internal fun ArrangeSheet(page: PageArrangement, failed: Boolean, onClose: () -> Unit) {
    AppSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 16.dp)) {
            Text(
                t("inbox.forYouEditLayout"),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp).asHeading(),
            )
            if (failed) {
                Text(
                    t("inbox.forYouLayoutSaveFailed"),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                )
            }
            ShownPanels(page)
            for (id in page.notShown) {
                key(id) {
                    RowDivider()
                    ArrangeRow(id, size = null, page)
                }
            }
            Text(
                t("inbox.forYouEmptyPart"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 12.dp),
            )
            SecondaryButton(onClick = { page.reset() }, modifier = Modifier.padding(start = 20.dp, top = 12.dp)) {
                Text(t("inbox.forYouResetLayout"))
            }
        }
    }
}

/** The panels on the page. A row follows the finger, and the others make room for it. */
@Composable
private fun ShownPanels(page: PageArrangement) {
    val sizes = page.shown.associate { it.id to it.size }
    val saved = page.shown.map { it.id }
    var order by remember(saved) { mutableStateOf(saved) }
    var dragged by remember { mutableStateOf<String?>(null) }
    var offset by remember { mutableFloatStateOf(0f) }
    var menuOf by remember { mutableStateOf<String?>(null) }
    val heights = remember { mutableStateMapOf<String, Int>() }

    fun drag(id: String, by: Float) {
        offset += by
        val step = if (offset > 0) 1 else -1
        val at = order.indexOf(id)
        val height = order.getOrNull(at + step)?.let { heights[it] } ?: return
        if (abs(offset) < height / 2f) return
        order = order.toMutableList().apply { add(at + step, removeAt(at)) }
        offset -= step * height
    }

    order.forEachIndexed { index, id ->
        key(id) {
            val label = DashboardLayouts.label(id, LocalAppLocale.current)
            val held = dragged == id
            val up = saved.getOrNull(saved.indexOf(id) - 1)?.let { over ->
                LineAction(t("inbox.forYouMoveUp")) { page.moveTo(id, over) }
            }
            val down = saved.getOrNull(saved.indexOf(id) + 1)?.let { under ->
                LineAction(t("inbox.forYouMoveDown")) { page.moveTo(id, under) }
            }
            val move = t("inbox.forYouMovePanel", "panel" to label)
            Column(
                Modifier
                    .onSizeChanged { heights[id] = it.height }
                    .zIndex(if (held) 1f else 0f)
                    .graphicsLayer { translationY = if (held) offset else 0f }
                    .background(
                        if (held || menuOf == id) MaterialTheme.colorScheme.surfaceContainerHigh else BottomSheetDefaults.ContainerColor,
                    ),
            ) {
                if (index > 0) RowDivider()
                ArrangeRow(id, sizes[id], page) {
                    Box {
                        Box(
                            Modifier
                                .clip(CircleShape)
                                .clickable(enabled = saved.size > 1, role = Role.DropdownList) { menuOf = id }
                                .draggable(
                                    rememberDraggableState { by -> drag(id, by) },
                                    Orientation.Vertical,
                                    onDragStarted = {
                                        dragged = id
                                        offset = 0f
                                    },
                                    onDragStopped = {
                                        dragged = null
                                        val target = saved.getOrNull(order.indexOf(id))
                                        if (target != null && target != id) page.moveTo(id, target)
                                    },
                                )
                                .size(48.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                Icons.Outlined.DragIndicator,
                                contentDescription = move,
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(IconSize.Default),
                            )
                        }
                        ActionMenu(menuOf == id, onDismiss = { menuOf = null }, listOfNotNull(up, down))
                    }
                }
            }
        }
    }
}

/** One panel by name, and how it shows. [size] is null for one that isn't on the page. */
@Composable
private fun ArrangeRow(id: String, size: String?, page: PageArrangement, handle: @Composable () -> Unit = {}) {
    val label = DashboardLayouts.label(id, LocalAppLocale.current)
    // Past large text the choice drops under the name, so neither is cut.
    val largeText = LocalDensity.current.fontScale > 1.3f
    val name = @Composable { modifier: Modifier ->
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Medium,
            color = if (size == null) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
            modifier = modifier,
        )
    }
    val choice = @Composable {
        SelectField(
            options = listOf(
                SelectOption(DashboardLayouts.LINE, t("inbox.forYouSizeLine")),
                // The width a computer chose stays with it.
                SelectOption(size?.takeIf { it != DashboardLayouts.LINE } ?: DashboardLayouts.OPEN, t("inbox.forYouSizeThird")),
                SelectOption(HIDDEN, t("inbox.forYouSizeHidden")),
            ),
            selected = size ?: HIDDEN,
            onSelect = { if (it == HIDDEN) page.hide(id) else page.show(id, it) },
            label = t("inbox.forYouHowItShows", "panel" to label),
            quiet = true,
        )
    }
    Row(
        Modifier.fillMaxWidth().padding(start = if (size == null) 52.dp else 4.dp, end = 12.dp, top = 4.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        handle()
        if (largeText) {
            Column(Modifier.weight(1f)) {
                name(Modifier.padding(horizontal = 8.dp))
                choice()
            }
        } else {
            name(Modifier.weight(1f).padding(horizontal = 8.dp))
            choice()
        }
    }
}

/** In the list, not on the page. */
private const val HIDDEN = "hidden"

/** Spoken, never seen: the polite announcement of what the last change did. */
@Composable
internal fun LayoutAnnouncement(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        modifier = modifier
            .size(1.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
        color = Color.Transparent,
        fontSize = 1.sp,
        maxLines = 1,
    )
}
