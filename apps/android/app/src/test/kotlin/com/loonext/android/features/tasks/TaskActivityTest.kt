package com.loonext.android.features.tasks

import com.loonext.android.core.model.TaskFeedItem
import com.loonext.android.features.activity.ActivityActor
import com.loonext.android.features.activity.ActivityItem
import org.junit.Assert.assertEquals
import org.junit.Test

/** A task's notes and history are one list. */
class TaskActivityTest {
    private fun change(id: String, at: String, kind: String = "edited") =
        ActivityItem(id, kind, "change", at, ActivityActor("member", "u1", "Sam"))

    private fun note(id: String, at: String) = TaskFeedItem(kind = "comment", id = id, created_at = at)

    private fun ids(changes: List<ActivityItem>, notes: List<TaskFeedItem>) = taskActivityRows(changes, notes).map {
        when (it) {
            is TaskActivityRow.Change -> it.item.id
            is TaskActivityRow.Note -> it.item.id
        }
    }

    @Test
    fun `what was written sits among the changes, the newest last`() {
        // The server sends the changes newest first.
        val changes = listOf(change("due", "2026-12-22T10:00:00Z"), change("made", "2026-12-20T10:00:00Z", kind = "created"))
        assertEquals(listOf("made", "first", "due", "last"), ids(changes, listOf(note("first", "2026-12-21T10:00:00Z"), note("last", "2026-12-23T10:00:00Z"))))
    }

    @Test
    fun `it starts with being created, even when all of it was written at once`() {
        val at = "2026-12-20T10:00:00Z"
        assertEquals(listOf("made", "due", "note"), ids(listOf(change("due", at), change("made", at, kind = "created")), listOf(note("note", at))))
    }
}
