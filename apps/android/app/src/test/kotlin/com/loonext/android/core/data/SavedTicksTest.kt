package com.loonext.android.core.data

import com.loonext.android.core.model.ChecklistChange
import com.loonext.android.core.model.ChecklistLine
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

/** D226: a tick made with no signal stays on every screen that reads the task. */
class SavedTicksTest {
    private val done = SavedTick("t1", "m1", true, "2026-12-25T10:00:00Z", by = "u1")

    private fun same(expected: String, actual: String) =
        assertEquals(Json.parseToJsonElement(expected), Json.parseToJsonElement(actual))

    @Test
    fun `an open list leaves out what was ticked, and a done list what was opened again`() {
        same(
            """{"data":[{"id":"t2","done":false,"status":"open"}]}""",
            showSavedTicks(
                """{"data":[{"id":"t1","done":false,"status":"open"},{"id":"t2","done":false,"status":"open"}]}""",
                mapOf("status" to "open"),
                listOf(done),
            ),
        )
        same(
            """{"data":[]}""",
            showSavedTicks("""{"data":[{"id":"t1","done":true}]}""", mapOf("status" to "done"), listOf(done.copy(done = false))),
        )
    }

    @Test
    fun `the task and the message it came from both read as done`() {
        same(
            """{"id":"t1","done":true,"status":"done","message":{"id":"m1","done_at":"2026-12-25T10:00:00Z"}}""",
            showSavedTicks("""{"id":"t1","done":false,"status":"open","message":{"id":"m1","done_at":null}}""", emptyMap(), listOf(done)),
        )
    }

    @Test
    fun `a ticked task says when, and by whom`() {
        val open = """{"id":"t1","done":false,"done_at":null,"done_by_user_id":null}"""
        val ticked = """{"id":"t1","done":true,"done_at":"2026-12-25T10:00:00Z","done_by_user_id":"u1"}"""
        same(ticked, showSavedTicks(open, emptyMap(), listOf(done)))
        same(open, showSavedTicks(ticked, emptyMap(), listOf(done.copy(done = false))))
    }

    @Test
    fun `changes to a checklist show in order, and one the server already has shows once`() {
        fun change(change: ChecklistChange) = SavedTick("t1", null, false, "2026-12-25T10:00:00Z", change)
        same(
            """{"id":"t1","done":false,"checklist":[{"id":"l1","text":"Mop","done":true},{"id":"l3","text":"Lock up"}]}""",
            showSavedTicks(
                """{"id":"t1","done":false,"checklist":[{"id":"l1","text":"Mop","done":false},{"id":"l2","text":"Bins","done":true}]}""",
                emptyMap(),
                listOf(
                    change(ChecklistChange(add = listOf(ChecklistLine("l1", "Mop"), ChecklistLine("l3", "Lock")))),
                    change(ChecklistChange(id = "l1", done = true)),
                    change(ChecklistChange(id = "l3", text = "Lock up")),
                    change(ChecklistChange(remove = "l2")),
                ),
            ),
        )
    }

    @Test
    fun `my day leaves it out and counts one less`() {
        same(
            """{"my_tasks":[{"task_id":"t2"}],"totals":{"my_tasks":1,"needs_reply":3}}""",
            showSavedTicks(
                """{"my_tasks":[{"task_id":"t1"},{"task_id":"t2"}],"totals":{"my_tasks":2,"needs_reply":3}}""",
                emptyMap(),
                listOf(done),
            ),
        )
    }

    @Test
    fun `an answer that says nothing about the task is left alone`() {
        val body = """{"id":"t9","done":false}"""
        assertSame(body, showSavedTicks(body, emptyMap(), listOf(done)))
    }
}
