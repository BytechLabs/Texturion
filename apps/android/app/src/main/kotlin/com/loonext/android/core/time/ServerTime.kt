package com.loonext.android.core.time

import java.time.Instant
import java.time.OffsetDateTime

/**
 * The moment a time from the server names, or null when it can't be read. The server writes UTC
 * as "+00:00", and before Android 14 `Instant.parse` only takes "Z".
 */
fun parseServerTime(iso: String?): Instant? =
    iso?.let { runCatching { OffsetDateTime.parse(it.trim()).toInstant() }.getOrNull() }
