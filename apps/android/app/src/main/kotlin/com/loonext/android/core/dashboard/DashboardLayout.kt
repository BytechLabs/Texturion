package com.loonext.android.core.dashboard

import com.loonext.android.core.i18n.AppStrings
import kotlinx.serialization.Serializable

/**
 * #736: what follows the list of needs on the For you page, as panels a member
 * arranges: which ones, in what order, and whether each is one line that opens
 * where it stands or stays open (D247).
 *
 * The hand-port of `packages/shared/src/dashboard-layout.ts`, minus `placePanels`:
 * a phone is one column, so every width of an open panel is drawn the same here,
 * and is kept and sent back.
 *
 * The ids and sizes are STORED and sent to the Worker, so a drift is a phone
 * writing a layout the Worker drops, or dropping one the laptop saved.
 */
object DashboardLayouts {

    /** Stable ids, in catalogue order: what "Add a panel" offers. */
    val PANEL_IDS: List<String> = listOf(
        "unassigned",
        "tasks",
        "money_owed",
        "outstanding_quotes",
        "recent_calls",
        "response_time",
        "pipeline",
        "satisfaction",
        "lead_sources",
    )

    const val LINE = "line"

    /** Kept open. A phone has one width; the website draws it a third wide. */
    const val OPEN = "third"

    val SIZES: List<String> = listOf(LINE, OPEN, "two_thirds", "full")

    /** The page nobody has arranged: one line for each. */
    val DEFAULT = DashboardLayout(PANEL_IDS.map { LayoutEntry(it, LINE) })

    /**
     * A stored layout made safe to render. Unknown panels, repeats and bad sizes
     * are dropped rather than refused, so a layout from a newer client still
     * draws.
     */
    fun normalise(raw: DashboardLayout?): DashboardLayout? {
        if (raw == null) return null
        val seen = HashSet<String>()
        val clean = ArrayList<LayoutEntry>()
        for (entry in raw.panels) {
            if (entry.id !in PANEL_IDS || !seen.add(entry.id)) continue
            clean += LayoutEntry(entry.id, if (entry.size in SIZES) entry.size else OPEN)
        }
        return DashboardLayout(clean)
    }

    /** Moves a panel `delta` places, stopping at either end. */
    fun move(layout: DashboardLayout, id: String, delta: Int): DashboardLayout {
        val from = layout.panels.indexOfFirst { it.id == id }
        if (from == -1) return layout
        val to = (from + delta).coerceIn(0, layout.panels.size - 1)
        if (to == from) return layout
        val panels = layout.panels.toMutableList()
        val entry = panels.removeAt(from)
        panels.add(to, entry)
        return DashboardLayout(panels)
    }

    fun resize(layout: DashboardLayout, id: String, size: String): DashboardLayout =
        DashboardLayout(layout.panels.map { if (it.id == id) it.copy(size = size) else it })

    fun remove(layout: DashboardLayout, id: String): DashboardLayout =
        DashboardLayout(layout.panels.filter { it.id != id })

    /** Adds one line at the end; a panel already on the page stays where it is. */
    fun add(layout: DashboardLayout, id: String): DashboardLayout =
        if (layout.panels.any { it.id == id }) layout
        else DashboardLayout(layout.panels + LayoutEntry(id, LINE))

    /**
     * The five panels the #540 hidden set can name. A hideable panel in that set
     * is not shown even when the layout lists it, and the phones and the laptop
     * keep the two in step.
     */
    fun isHideable(id: String): Boolean = DashboardPanels.Panel.entries.any { it.id == id }

    fun isHidden(hidden: List<String>, id: String): Boolean =
        isHideable(id) && hidden.contains(id)

    fun label(id: String, locale: String? = null): String =
        AppStrings.translate(locale, LABEL_KEYS[id] ?: "inbox.forYouTitle")

    fun note(id: String, locale: String? = null): String =
        AppStrings.translate(locale, NOTE_KEYS[id] ?: "inbox.forYouTitle")

    val LABEL_KEYS: Map<String, String> = mapOf(
        "unassigned" to "inbox.forYouSectionUnassigned",
        "tasks" to "inbox.forYouSectionTasks",
        "money_owed" to "payments.owedTitle",
        "outstanding_quotes" to "quotes.outstandingTitle",
        "recent_calls" to "domain.panelRecentCalls",
        "response_time" to "domain.panelResponseTime",
        "pipeline" to "domain.panelPipeline",
        "satisfaction" to "domain.panelSatisfaction",
        "lead_sources" to "domain.panelLeadSources",
    )

    val NOTE_KEYS: Map<String, String> = mapOf(
        "unassigned" to "inbox.forYouPanelNoteUnassigned",
        "tasks" to "inbox.forYouPanelNoteTasks",
        "money_owed" to "inbox.forYouPanelNoteOwed",
        "outstanding_quotes" to "inbox.forYouPanelNoteQuotes",
        "recent_calls" to "domain.panelRecentCallsNote",
        "response_time" to "domain.panelResponseTimeNote",
        "pipeline" to "domain.panelPipelineNote",
        "satisfaction" to "domain.panelSatisfactionNote",
        "lead_sources" to "domain.panelLeadSourcesNote",
    )
}

@Serializable
data class LayoutEntry(val id: String, val size: String = DashboardLayouts.OPEN)

@Serializable
data class DashboardLayout(val panels: List<LayoutEntry> = emptyList())

@Serializable
data class DashboardLayoutReply(val layout: DashboardLayout? = null)
