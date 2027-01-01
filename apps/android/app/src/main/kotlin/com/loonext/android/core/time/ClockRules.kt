package com.loonext.android.core.time

import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * Where the clocks stopped changing, and what they stayed on (D293).
 *
 * A phone gets these rules in a system update. One that no longer gets updates still
 * turns the clock back each autumn, and showed a 9 AM visit in Vancouver at 8. Where
 * several zones share an offset, the one with the most people is first: it lends its name.
 *
 * `android-clock-rules.test.ts` compares this with today's rules.
 */
private val STOPPED_CHANGING = mapOf(
    "America/Vancouver" to ZoneOffset.ofHours(-7),
    "America/Edmonton" to ZoneOffset.ofHours(-6),
    "America/Winnipeg" to ZoneOffset.ofHours(-5),
    "America/Whitehorse" to ZoneOffset.ofHours(-7),
    "America/Dawson" to ZoneOffset.ofHours(-7),
    "America/Yellowknife" to ZoneOffset.ofHours(-6),
    "America/Inuvik" to ZoneOffset.ofHours(-6),
    "America/Rainy_River" to ZoneOffset.ofHours(-5),
)

/** The last of them stopped on the first of November 2026. */
private val ALL_STOPPED: Instant = Instant.ofEpochSecond(1_793_577_600)

/**
 * The zone called [id] by today's rules, even on a phone that has old ones. Null for an
 * id this phone doesn't know. Every zone in the app comes from here or from the phone.
 */
internal fun zoneOf(id: String?, phoneRules: (String) -> ZoneId = ZoneId::of): ZoneId? {
    val zone = id?.let { runCatching { phoneRules(it) }.getOrNull() } ?: return null
    val isOutdated = STOPPED_CHANGING.containsKey(id) && zone.rules.nextTransition(ALL_STOPPED) != null
    return if (isOutdated) STOPPED_CHANGING.getValue(id) else zone
}

/** The id to look [zone]'s name up by. An offset that stands in for a zone has none of its own. */
internal fun zoneNameId(zone: ZoneId): String =
    STOPPED_CHANGING.entries.firstOrNull { it.value == zone }?.key ?: zone.id
