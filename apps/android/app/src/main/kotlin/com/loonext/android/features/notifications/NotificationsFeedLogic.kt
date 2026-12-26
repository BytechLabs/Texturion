package com.loonext.android.features.notifications

import com.loonext.android.core.model.NotificationItem
import com.loonext.android.core.model.NotificationType
import com.loonext.android.core.time.parseServerTime
import java.time.LocalDate
import java.time.ZoneId

/**
 * Pure watermark semantics for the derived feed (D24) — unit-tested on the
 * JVM. The server keeps ONE per-user/per-company last-seen timestamp; an item
 * is unread iff `created_at > watermark`. Marking one item read advances the
 * watermark to its `created_at`, which also marks everything older read while
 * newer items stay unread. The RPC keeps the greatest value, so the watermark
 * only ever moves forward — [advanceWatermark] mirrors that client-side.
 */

/**
 * Optimistically apply a watermark advance to loaded items: everything at or
 * before [lastSeenAt] flips read; newer items keep their unread dot. Items
 * with unparseable timestamps (or an unparseable watermark) are left as the
 * server sent them — never guess read state.
 */
internal fun applyWatermark(
    items: List<NotificationItem>,
    lastSeenAt: String,
): List<NotificationItem> {
    val watermark = parseServerTime(lastSeenAt) ?: return items
    return items.map { item ->
        if (!item.unread) return@map item
        val createdAt = parseServerTime(item.created_at) ?: return@map item
        if (createdAt.isAfter(watermark)) item else item.copy(unread = false)
    }
}

/**
 * Forward-only merge of watermark candidates: returns the later of the two
 * (server semantics — the RPC keeps the greatest, never moves backwards).
 * An unparseable candidate never displaces a valid current value.
 */
internal fun advanceWatermark(current: String?, candidate: String): String {
    val currentInstant = current?.let(::parseServerTime)
        ?: return candidate
    val candidateInstant = parseServerTime(candidate)
        ?: return current
    return if (candidateInstant.isAfter(currentInstant)) candidate else current
}

/** One row of the list: a notification, or the texts of one conversation on one day. */
internal data class NotificationGroup(
    /** The newest of them. */
    val newest: NotificationItem,
    val count: Int = 1,
    /** What pressing the row marks read. */
    val unread: List<NotificationItem> = listOf(newest).filter { it.unread },
)

/**
 * The texts of one conversation on one calendar day are one row, where the newest of them was.
 * Everything else keeps a row of its own. The website and iPhone group the same way.
 */
internal fun groupNotifications(
    items: List<NotificationItem>,
    zone: ZoneId = ZoneId.systemDefault(),
): List<NotificationGroup> {
    val groups = mutableListOf<NotificationGroup>()
    val places = mutableMapOf<Pair<String, LocalDate>, Int>()
    for (item in items) {
        val at = parseServerTime(item.created_at)
        val key = item.conversation_id
            ?.takeIf { item.type == NotificationType.INBOUND_MESSAGE }
            ?.let { conversation -> at?.let { conversation to it.atZone(zone).toLocalDate() } }
        val place = key?.let { places[it] }
        if (place == null) {
            if (key != null) places[key] = groups.size
            groups += NotificationGroup(item)
            continue
        }
        val group = groups[place]
        groups[place] = group.copy(
            newest = if (at!! > parseServerTime(group.newest.created_at)!!) item else group.newest,
            count = group.count + 1,
            unread = if (item.unread) group.unread + item else group.unread,
        )
    }
    return groups
}
