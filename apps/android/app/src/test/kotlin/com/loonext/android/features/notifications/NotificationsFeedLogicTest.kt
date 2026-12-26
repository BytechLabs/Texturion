package com.loonext.android.features.notifications

import com.loonext.android.core.model.NotificationItem
import com.loonext.android.core.model.NotificationType
import com.loonext.android.core.time.parseServerTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationsFeedLogicTest {
    private fun item(id: String, createdAt: String, unread: Boolean = true) = NotificationItem(
        id = id,
        type = NotificationType.INBOUND_MESSAGE,
        conversation_id = "conv-$id",
        created_at = createdAt,
        unread = unread,
    )

    @Test
    fun `applyWatermark flips the tapped item and everything older, keeps newer unread`() {
        val items = listOf(
            item("newest", "2026-07-15T12:00:00Z"),
            item("tapped", "2026-07-15T11:00:00Z"),
            item("older", "2026-07-15T10:00:00Z"),
        )

        val result = applyWatermark(items, "2026-07-15T11:00:00Z")

        assertTrue(result.first { it.id == "newest" }.unread)
        assertFalse(result.first { it.id == "tapped" }.unread)
        assertFalse(result.first { it.id == "older" }.unread)
    }

    @Test
    fun `applyWatermark accepts offset timestamps against Z timestamps`() {
        // Postgres emits +00:00 offsets; JS toISOString emits Z — same instant.
        val items = listOf(
            item("offset", "2026-07-15T11:00:00+00:00"),
            item("newer", "2026-07-15T11:00:01+00:00"),
        )

        val result = applyWatermark(items, "2026-07-15T11:00:00Z")

        assertFalse(result.first { it.id == "offset" }.unread)
        assertTrue(result.first { it.id == "newer" }.unread)
    }

    @Test
    fun `applyWatermark respects non-UTC offsets`() {
        // 07:00-04:00 == 11:00Z: at the watermark, so read.
        val items = listOf(item("eastern", "2026-07-15T07:00:00-04:00"))

        val result = applyWatermark(items, "2026-07-15T11:00:00Z")

        assertFalse(result.single().unread)
    }

    @Test
    fun `applyWatermark leaves read items and unparseable timestamps alone`() {
        val items = listOf(
            item("already-read", "2026-07-15T09:00:00Z", unread = false),
            item("garbage-ts", "not-a-timestamp"),
        )

        val result = applyWatermark(items, "2026-07-15T12:00:00Z")

        assertFalse(result.first { it.id == "already-read" }.unread)
        // Never guess read state off a timestamp we can't compare.
        assertTrue(result.first { it.id == "garbage-ts" }.unread)
    }

    @Test
    fun `applyWatermark with unparseable watermark changes nothing`() {
        val items = listOf(item("a", "2026-07-15T09:00:00Z"))

        assertEquals(items, applyWatermark(items, "garbage"))
    }

    @Test
    fun `advanceWatermark is forward-only`() {
        val current = "2026-07-15T12:00:00Z"
        val older = "2026-07-15T10:00:00Z"
        val newer = "2026-07-15T13:00:00Z"

        assertEquals(current, advanceWatermark(current, older))
        assertEquals(newer, advanceWatermark(current, newer))
    }

    @Test
    fun `advanceWatermark from null takes the candidate`() {
        assertEquals("2026-07-15T12:00:00Z", advanceWatermark(null, "2026-07-15T12:00:00Z"))
    }

    @Test
    fun `advanceWatermark never lets garbage displace a valid watermark`() {
        assertEquals(
            "2026-07-15T12:00:00Z",
            advanceWatermark("2026-07-15T12:00:00Z", "garbage"),
        )
    }

    @Test
    fun `equal offset and Z watermarks do not regress each other`() {
        // Same instant spelled two ways — either spelling is an acceptable
        // "kept" value; the instant must not move.
        val kept = advanceWatermark("2026-07-15T12:00:00+00:00", "2026-07-15T12:00:00Z")
        assertEquals(
            parseServerTime("2026-07-15T12:00:00Z"),
            parseServerTime(kept),
        )
    }

    private val montreal = ZoneId.of("America/Toronto")

    private fun text(id: String, conversation: String, createdAt: String, unread: Boolean = false) =
        item(id, createdAt, unread).copy(conversation_id = conversation)

    @Test
    fun `the texts of one conversation on one day are one row, where the newest was`() {
        val groups = groupNotifications(
            listOf(
                text("a3", "aaron", "2026-07-15T18:00:00Z"),
                item("call", "2026-07-15T17:00:00Z").copy(type = NotificationType.MISSED_CALL, conversation_id = "aaron"),
                text("b1", "bea", "2026-07-15T16:30:00Z"),
                text("a2", "aaron", "2026-07-15T16:00:00Z", unread = true),
                text("a1", "aaron", "2026-07-15T15:00:00Z", unread = true),
            ),
            montreal,
        )
        assertEquals(listOf("a3", "call", "b1"), groups.map { it.newest.id })
        assertEquals(listOf(3, 1, 1), groups.map { it.count })
        // Unread while any of them is, and pressing it marks exactly those.
        assertEquals(listOf("a2", "a1"), groups.first().unread.map { it.id })
    }

    @Test
    fun `a day is the reader's own day`() {
        // 00:30 in Toronto on the 16th, and 23:30 there on the 15th.
        val items = listOf(
            text("a2", "aaron", "2026-07-16T04:30:00Z"),
            text("a1", "aaron", "2026-07-16T03:30:00Z"),
        )
        assertEquals(2, groupNotifications(items, montreal).size)
        assertEquals(1, groupNotifications(items, ZoneId.of("UTC")).size)
    }

    @Test
    fun `the row shows the newest text even when the list is out of order`() {
        val groups = groupNotifications(
            listOf(
                text("a1", "aaron", "2026-07-15T15:00:00Z"),
                text("a2", "aaron", "2026-07-15T12:00:00-04:00"),
            ),
            montreal,
        )
        assertEquals("a2", groups.single().newest.id)
    }

    @Test
    fun `nothing else is put together`() {
        val items = listOf(
            item("1", "2026-07-15T12:00:00Z").copy(type = NotificationType.TASK_ASSIGNED, conversation_id = "aaron"),
            item("2", "2026-07-15T11:00:00Z").copy(type = NotificationType.TASK_ASSIGNED, conversation_id = "aaron"),
            item("3", "2026-07-15T10:00:00Z").copy(conversation_id = null),
            item("4", "2026-07-15T09:00:00Z").copy(conversation_id = null),
            item("5", "not a time").copy(conversation_id = "aaron"),
            item("6", "not a time").copy(conversation_id = "aaron"),
        )
        assertEquals(items.map { it.id }, groupNotifications(items, montreal).map { it.newest.id })
    }
}
