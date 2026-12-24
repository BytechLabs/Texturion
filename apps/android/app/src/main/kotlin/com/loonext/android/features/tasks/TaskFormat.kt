package com.loonext.android.features.tasks

import java.time.Clock
import java.time.Instant
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import com.loonext.android.core.time.TimestampFormat

/**
 * Pure task display/encoding helpers — the Kotlin siblings of the web's
 * task-format.ts and task-activity.ts, kept dependency-free for unit tests.
 * Due dates go amber ONLY when overdue (never a red scare), and only for a
 * not-done task.
 */

const val TASK_TITLE_MAX = 500
const val TASK_DESCRIPTION_MAX = 5000
const val NOTE_BODY_MAX = 4096
const val TASK_SEARCH_MAX = 200

/**
 * Parse a wire timestamp that may be UTC ("…Z"), offset-bearing
 * ("…-04:00" — due_at echoes what clients wrote), or offset-less. Null when
 * unparseable — callers render nothing rather than crash on a new shape.
 */
fun parseInstant(iso: String?): Instant? {
    if (iso == null) return null
    return runCatching { OffsetDateTime.parse(iso).toInstant() }
        .recoverCatching { Instant.parse(iso) }
        .recoverCatching {
            LocalDateTime.parse(iso).atZone(ZoneId.systemDefault()).toInstant()
        }
        .getOrNull()
}

/**
 * A short human due label for a chip/cell, from the shared timestamp rule:
 * "3:00 PM" today, "Tomorrow", "Sat", "Jul 8", "Jul 8, 2027". Null/unparseable due → "" (the caller renders nothing).
 */
fun formatDue(
    dueAt: String?,
    clock: Clock = Clock.systemDefaultZone(),
    locale: String? = null,
): String {
    return TimestampFormat.label(dueAt, TimestampFormat.Style.SHORT, locale, clock.instant(), clock.zone)
}

/** A line with a due label in it, drawn by [formatDue] and spoken in full: see [timedText]. */
@androidx.compose.runtime.Composable
inline fun timedDue(
    locale: String,
    build: (due: (String?) -> String) -> String,
): com.loonext.android.ui.common.TimedText =
    com.loonext.android.ui.common.timedText(locale, label = { formatDue(it, locale = locale) }) { due -> build(due) }

/** "today 3:00 PM" / "Jul 8 9:00 AM" for a due-set activity line. */
fun dueSentenceTime(
    iso: String,
    clock: Clock = Clock.systemDefaultZone(),
    locale: String? = null,
): String {
    return TimestampFormat.label(iso, TimestampFormat.Style.LONG, locale, clock.instant(), clock.zone)
}

/**
 * Encode a picked due date+time as ISO 8601 WITH the zone's UTC offset at
 * that instant (the API requires an offset-bearing string; "Z" only when the
 * zone genuinely is UTC). Example: 2026-07-15 15:00 in America/Toronto →
 * "2026-07-15T15:00:00-04:00".
 */
fun encodeDueAt(local: LocalDateTime, zone: ZoneId): String =
    local.atZone(zone).toOffsetDateTime().format(DUE_AT_FORMAT)

/** Always emits seconds ("…T15:00:00-04:00"); XXX prints Z at offset zero. */
private val DUE_AT_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ssXXX")
