package com.loonext.android.features.foryou

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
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
import com.loonext.android.features.thread.ActionMenu
import com.loonext.android.features.thread.LineAction
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SectionHeader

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
    private val announce: (String) -> Unit,
) {
    private val layout = stored ?: DashboardLayouts.DEFAULT

    val shown: List<LayoutEntry> = layout.panels.filterNot { DashboardLayouts.isHidden(hidden, it.id) }

    val addable: List<String> = DashboardLayouts.PANEL_IDS.filter { id -> shown.none { it.id == id } }

    fun move(id: String, delta: Int) {
        // Past its neighbour on the page, which a panel that is put away may stand before.
        val neighbour = shown.getOrNull(shown.indexOfFirst { it.id == id } + delta) ?: return
        val places = layout.panels.indexOfFirst { it.id == neighbour.id } - layout.panels.indexOfFirst { it.id == id }
        val next = DashboardLayouts.move(layout, id, places)
        val place = (next.panels.indexOfFirst { it.id == id } + 1).toString()
        saveLayout(next, say("inbox.forYouPanelMoved", id, "position" to place, "count" to next.panels.size.toString()))
    }

    fun keepOpen(id: String, open: Boolean) {
        val size = if (open) DashboardLayouts.OPEN else DashboardLayouts.LINE
        saveLayout(
            DashboardLayouts.resize(layout, id, size),
            say(if (open) "inbox.forYouPanelStaysOpen" else "inbox.forYouPanelIsLine", id),
        )
    }

    fun takeOff(id: String) {
        saveLayout(DashboardLayouts.remove(layout, id), say("inbox.forYouPanelRemoved", id))
        if (DashboardLayouts.isHideable(id) && id !in hidden) saveHidden(hidden + id)
    }

    fun putBack(id: String) {
        val said = say("inbox.forYouPanelAdded", id)
        if (layout.panels.none { it.id == id }) saveLayout(DashboardLayouts.add(layout, id), said) else announce(said)
        if (DashboardLayouts.isHidden(hidden, id)) saveHidden(hidden - id)
    }

    fun reset() {
        saveLayout(null, "")
        if (hidden.isNotEmpty()) saveHidden(emptyList())
    }

    private fun say(key: String, id: String, vararg vars: Pair<String, String>): String =
        AppStrings.translate(locale, key, mapOf("panel" to DashboardLayouts.label(id, locale), *vars))
}

/**
 * Arranging the page: its panels by name and nothing else, so a long one never
 * has to be scrolled past. Arrows rather than dragging, which a screen reader
 * can't do and a list this long scrolls away from.
 */
@Composable
internal fun ArrangePanels(page: PageArrangement, failed: Boolean, modifier: Modifier = Modifier) {
    val locale = LocalAppLocale.current
    Column(modifier, verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Text(
            t("inbox.forYouEditingHintPhone"),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (failed) {
            Text(t("inbox.forYouLayoutSaveFailed"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
        }
        if (page.shown.isNotEmpty()) {
            PaperCard(Modifier.fillMaxWidth()) {
                page.shown.forEachIndexed { index, entry ->
                    key(entry.id) {
                        if (index > 0) RowDivider()
                        ArrangeRow(entry, page, isFirst = index == 0, isLast = index == page.shown.lastIndex)
                    }
                }
            }
        }
        if (page.addable.isNotEmpty()) {
            Column {
                SectionHeader(t("inbox.forYouAddPanel"))
                PaperCard(Modifier.fillMaxWidth()) {
                    page.addable.forEachIndexed { index, id ->
                        if (index > 0) RowDivider()
                        AddRow(DashboardLayouts.label(id, locale), DashboardLayouts.note(id, locale)) { page.putBack(id) }
                    }
                }
            }
        }
        SecondaryButton(onClick = { page.reset() }) { Text(t("inbox.forYouResetLayout")) }
    }
}

@Composable
private fun ArrangeRow(entry: LayoutEntry, page: PageArrangement, isFirst: Boolean, isLast: Boolean) {
    val label = DashboardLayouts.label(entry.id, LocalAppLocale.current)
    val staysOpen = entry.size != DashboardLayouts.LINE
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 2.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            if (staysOpen) {
                Text(t("inbox.forYouStaysOpen"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        IconButton(onClick = { page.move(entry.id, -1) }, enabled = !isFirst) {
            Icon(Icons.Outlined.KeyboardArrowUp, contentDescription = t("inbox.forYouMoveEarlier", "panel" to label))
        }
        IconButton(onClick = { page.move(entry.id, 1) }, enabled = !isLast) {
            Icon(Icons.Outlined.KeyboardArrowDown, contentDescription = t("inbox.forYouMoveLater", "panel" to label))
        }
        Box {
            var isOpen by remember { mutableStateOf(false) }
            IconButton(onClick = { isOpen = true }) {
                Icon(Icons.Outlined.MoreVert, contentDescription = t("inbox.forYouPanelOptions", "panel" to label))
            }
            ActionMenu(
                isOpen,
                { isOpen = false },
                listOf(
                    LineAction(t(if (staysOpen) "inbox.forYouShowAsLine" else "inbox.forYouKeepOpen")) { page.keepOpen(entry.id, !staysOpen) },
                    LineAction(t("inbox.forYouTakeOff")) { page.takeOff(entry.id) },
                ),
            )
        }
    }
}

@Composable
private fun AddRow(label: String, note: String, onAdd: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .clickable(role = Role.Button, onClick = onAdd)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            Text(note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(IconSize.Default))
    }
}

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
