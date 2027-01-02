package com.loonext.android.features.tasks

import com.loonext.android.features.activity.ActivityActor
import com.loonext.android.features.activity.ActivityItem
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Test

/** What happened to a task, behind its one row. */
class TaskActivityTest {
    private fun change(id: String, at: String, kind: String = "edited", payload: String = "{}") =
        ActivityItem(id, kind, "change", at, ActivityActor("member", "u1", "Sam"), Json.parseToJsonElement(payload).jsonObject)

    @Test
    fun `the newest change is first`() {
        val changes = listOf(change("due", "2026-12-20T10:00:00Z"), change("renamed", "2026-12-22T10:00:00Z"))
        assertEquals(listOf("renamed", "due"), newestFirst(changes).map { it.id })
    }

    @Test
    fun `it ends with being created, even when all of it happened at once`() {
        val at = "2026-12-20T10:00:00Z"
        assertEquals(listOf("due", "made"), newestFirst(listOf(change("made", at, kind = "created"), change("due", at))).map { it.id })
    }

    @Test
    fun `it says how each thing stands, not every turn it took`() {
        val steps = listOf(
            "reopened" to "{}",
            "completed" to "{}",
            "edited" to """{"field":"customer","to":null}""",
            "edited" to """{"field":"due","to":"2026-12-24"}""",
            "edited" to """{"field":"customer","to":{"contact_id":"a1"}}""",
            "edited" to """{"field":"link_removed","from":{"task_id":"t4"}}""",
            "edited" to """{"field":"link_added","to":{"task_id":"t4"}}""",
            "edited" to """{"field":"link_added","to":{"task_id":"t5"}}""",
            "unassigned" to """{"from_user_id":"u1"}""",
            "assigned" to """{"to_user_id":"u2"}""",
            "assigned" to """{"to_user_id":"u1"}""",
            "text_out" to "{}",
            "text_out" to "{}",
            "created" to "{}",
        )
        val newest = steps.mapIndexed { at, (kind, payload) -> change("$at", "2026-12-20T10:00:00Z", kind, payload) }
        assertEquals(listOf("0", "2", "3", "5", "7", "8", "9", "11", "12", "13"), latestOfEach(newest).map { it.id })
    }

    @Test
    fun `a customer's history says a day's texts once for each side`() {
        val asked = """{"automation":"front_desk"}"""
        val newest = listOf(
            change("0", "2026-12-20T18:04:00Z", "text_out", asked),
            change("1", "2026-12-20T18:03:00Z", "text_in"),
            change("2", "2026-12-20T18:02:00Z", "text_out", asked),
            change("3", "2026-12-20T18:01:00Z", "text_in"),
            change("4", "2026-12-20T18:00:00Z", "text_out"),
            change("5", "2026-12-18T18:00:00Z", "text_in"),
        )
        assertEquals(listOf("0", "1", "4", "5"), latestOfEach(newest, ofContact = true).map { it.id })
        assertEquals(6, latestOfEach(newest).size)
    }
}
