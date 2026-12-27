package com.loonext.android.core.time

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.compositionLocalOf
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime

/** The business's time zone. A task's times are on its clock, wherever this phone is. */
val LocalWorkspaceZone = compositionLocalOf<ZoneId> { ZoneId.systemDefault() }

/** The workspace's zone, or the phone's when the id is missing or unknown. */
internal fun workspaceZone(id: String?): ZoneId =
    id?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: ZoneId.systemDefault()

/** Whether a phone in [phone] shows another time than the business right now. */
internal fun isElsewhere(zone: ZoneId, phone: ZoneId = ZoneId.systemDefault()): Boolean =
    Instant.now().let { zone.rules.getOffset(it) != phone.rules.getOffset(it) }

/** Now, on the business's clock. */
@Composable
@ReadOnlyComposable
internal fun workspaceNow(): ZonedDateTime = ZonedDateTime.now(LocalWorkspaceZone.current)
