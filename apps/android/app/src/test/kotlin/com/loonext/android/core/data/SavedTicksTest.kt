package com.loonext.android.core.data

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

/** D224: a tick made with no signal stays on every screen that reads the task. */
class SavedTicksTest {
    private val done = SavedTick("t1", "m1", true, "2026-12-25T10:00:00Z")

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
    fun `my day leaves it out and counts one less`() {
        same(
            """{"my_tasks":[{"task_id":"t2"}],"totals":{"my_tasks":1,"distinct_work":4,"needs_reply":3}}""",
            showSavedTicks(
                """{"my_tasks":[{"task_id":"t1"},{"task_id":"t2"}],"totals":{"my_tasks":2,"distinct_work":5,"needs_reply":3}}""",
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
