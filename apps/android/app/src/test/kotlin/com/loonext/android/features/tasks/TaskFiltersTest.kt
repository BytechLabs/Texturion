package com.loonext.android.features.tasks

import androidx.compose.runtime.saveable.SaverScope
import com.loonext.android.core.data.CacheKeys
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TaskFiltersTest {

    @Test
    fun `the plain list asks for everyone's open tasks`() {
        val params = taskQueryParams(TaskListFilters(), TaskStatus.OPEN)
        assertEquals("open", params["status"])
        assertEquals("all", params["assigned_user_id"])
        assertEquals("100", params["limit"])
        listOf("unassigned", "q", "priority", "tag_id", "cursor").forEach { assertNull(it, params[it]) }
    }

    @Test
    fun `every choice rides the request`() {
        val filters = TaskListFilters(ASSIGNEE_ME, " gutter ", setOf("high", "urgent"), "g1")
        val params = taskQueryParams(filters, TaskStatus.DONE, cursor = "p2")
        assertEquals("done", params["status"])
        assertEquals("me", params["assigned_user_id"])
        assertEquals("gutter", params["q"])
        assertEquals("urgent,high", params["priority"])
        assertEquals("g1", params["tag_id"])
        assertEquals("p2", params["cursor"])
    }

    @Test
    fun `no status asks for open and done tasks`() {
        val params = taskQueryParams(TaskListFilters(), status = null)
        assertNull(params["status"])
        assertEquals("all", params["assigned_user_id"])
    }

    @Test
    fun `unassigned names nobody`() {
        val params = taskQueryParams(TaskListFilters(assignee = ASSIGNEE_NONE), TaskStatus.OPEN)
        assertEquals("true", params["unassigned"])
        assertNull(params["assigned_user_id"])
    }

    @Test
    fun `only the plain open list uses the key the shell warms`() {
        val plain = TaskListFilters()
        assertEquals(CacheKeys.tasks("c1"), taskListKey("c1", plain, TaskStatus.OPEN))
        assertNotEquals(CacheKeys.tasks("c1"), taskListKey("c1", plain, TaskStatus.DONE))
        assertEquals(
            taskListKey("c1", TaskListFilters(priorities = setOf("high", "urgent")), TaskStatus.OPEN),
            taskListKey("c1", TaskListFilters(priorities = setOf("urgent", "high")), TaskStatus.OPEN),
        )
    }

    @Test
    fun `one person's list is theirs, nobody's and everyone's are not`() {
        assertTrue(TaskListFilters(assignee = ASSIGNEE_ME).isOnePerson)
        assertTrue(TaskListFilters(assignee = "u2").isOnePerson)
        assertFalse(TaskListFilters().isOnePerson)
        assertFalse(TaskListFilters(assignee = ASSIGNEE_NONE).isOnePerson)
    }

    @Test
    fun `the filters come back after the app was closed`() {
        for (filters in listOf(TaskListFilters(), TaskListFilters("u2", "roof", setOf("high"), "g1"))) {
            val saved = with(TaskListFiltersSaver) { SaverScope { true }.save(filters) }
            assertEquals(filters, TaskListFiltersSaver.restore(saved!!))
        }
    }
}
