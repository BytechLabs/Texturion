package com.loonext.android.features.tasks

import com.loonext.android.features.activity.ActivityActor
import com.loonext.android.features.activity.ActivityItem
import org.junit.Assert.assertEquals
import org.junit.Test

/** What happened to a task, behind its one row. */
class TaskActivityTest {
    private fun change(id: String, at: String, kind: String = "edited") =
        ActivityItem(id, kind, "change", at, ActivityActor("member", "u1", "Sam"))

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
}
