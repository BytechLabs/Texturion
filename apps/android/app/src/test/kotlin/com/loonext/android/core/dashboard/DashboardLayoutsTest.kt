package com.loonext.android.core.dashboard

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #736: the For you layout model, against `packages/shared/src/dashboard-layout.ts`
 * and its test. The ids and sizes are stored and sent to the Worker, so the
 * parity tests read the shared module rather than trusting a copy.
 */
class DashboardLayoutsTest {

    private fun layout(vararg entries: Pair<String, String>) =
        DashboardLayout(entries.map { LayoutEntry(it.first, it.second) })

    private val base = layout(
        "unassigned" to "two_thirds",
        "tasks" to "line",
        "recent_calls" to "third",
    )

    private fun ids(l: DashboardLayout) = l.panels.map { it.id }

    @Test
    fun `drops unknown panels, repeats and bad sizes rather than refusing the layout`() {
        val clean = DashboardLayouts.normalise(
            layout(
                "recent_calls" to "full",
                "recent_calls" to "third",
                "a_panel_from_the_future" to "third",
                // In the list of needs now, and still in some saved pages.
                "waiting" to "two_thirds",
                "pipeline" to "enormous",
            ),
        )
        assertEquals(layout("recent_calls" to "full", "pipeline" to "third"), clean)
        assertNull(DashboardLayouts.normalise(null))
    }

    @Test
    fun `starts with a line for every panel`() {
        assertEquals(DashboardLayouts.PANEL_IDS, ids(DashboardLayouts.DEFAULT))
        assertTrue(DashboardLayouts.DEFAULT.panels.all { it.size == DashboardLayouts.LINE })
    }

    @Test
    fun `moves a panel through the order and stops at the ends`() {
        assertEquals(
            listOf("unassigned", "recent_calls", "tasks"),
            ids(DashboardLayouts.move(base, "recent_calls", -1)),
        )
        assertSame(base, DashboardLayouts.move(base, "unassigned", -1))
        assertEquals(
            listOf("tasks", "recent_calls", "unassigned"),
            ids(DashboardLayouts.move(base, "unassigned", 9)),
        )
        assertSame(base, DashboardLayouts.move(base, "pipeline", 1))
    }

    @Test
    fun `keeps open, removes, and adds one line at the end without doubling`() {
        assertEquals(LayoutEntry("tasks", "full"), DashboardLayouts.resize(base, "tasks", "full").panels[1])
        val without = DashboardLayouts.remove(base, "tasks")
        assertEquals(listOf("unassigned", "recent_calls"), ids(without))
        val added = DashboardLayouts.add(without, "tasks")
        assertEquals(listOf("unassigned", "recent_calls", "tasks"), ids(added))
        assertEquals(LayoutEntry("tasks", DashboardLayouts.LINE), added.panels.last())
        assertSame(base, DashboardLayouts.add(base, "tasks"))
    }

    @Test
    fun `a hideable panel in the hidden set is hidden, tasks never are`() {
        assertTrue(DashboardLayouts.isHidden(listOf("pipeline"), "pipeline"))
        assertFalse(DashboardLayouts.isHidden(listOf("tasks", "unassigned"), "tasks"))
        assertFalse(DashboardLayouts.isHideable("unassigned"))
    }

    @Test
    fun `every panel has a name and a note in both languages`() {
        for (id in DashboardLayouts.PANEL_IDS) {
            for (locale in listOf(null, "fr")) {
                assertTrue(DashboardLayouts.label(id, locale).length > 2)
                assertTrue(DashboardLayouts.note(id, locale).endsWith("."))
            }
        }
    }

    // ---------------------------------------------------- against the original

    private fun repoFile(relative: String): String {
        var dir: File? = File("").absoluteFile
        while (dir != null) {
            val candidate = File(dir, relative)
            if (candidate.exists()) return candidate.readText()
            dir = dir.parentFile
        }
        throw AssertionError("$relative not found from ${File("").absolutePath}")
    }

    private fun sharedList(name: String): List<String> {
        val shared = repoFile("packages/shared/src/dashboard-layout.ts")
        val body = Regex("""export const $name\s*(?::[^=]+)?=\s*\[([^\]]+)\]""")
            .find(shared)
            ?.groupValues
            ?.get(1)
            ?: throw AssertionError("$name is no longer an array literal")
        return Regex(""""([a-z_]+)"""").findAll(body).map { it.groupValues[1] }.toList()
    }

    @Test
    fun `the panel ids match the shared module, in order`() {
        assertEquals(sharedList("LAYOUT_PANEL_IDS"), DashboardLayouts.PANEL_IDS)
    }

    @Test
    fun `the sizes match the shared module, in order`() {
        assertEquals(sharedList("PANEL_SIZES"), DashboardLayouts.SIZES)
    }

    @Test
    fun `every hideable panel is a layout panel`() {
        for (panel in DashboardPanels.Panel.entries) {
            assertTrue(panel.id in DashboardLayouts.PANEL_IDS)
        }
    }
}
