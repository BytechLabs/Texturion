package com.loonext.android.core.realtime

import com.loonext.android.core.i18n.AppStrings
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull

/**
 * #302 — Phoenix Presence, as a pure function of the frames.
 *
 * WHY THIS IS SEPARATE FROM [RealtimeClient]. The socket layer is hand-rolled
 * Phoenix over OkHttp and cannot be exercised on this machine, so the part that
 * can be got wrong quietly — parsing `presence_state` and `presence_diff` into
 * "who is on this thread" — lives here, where the JVM suite runs it. Same
 * reasoning as GalleryLogic.kt next door.
 *
 * THE WIRE FORMAT BELOW WAS OBSERVED, NOT GUESSED. It was captured off the
 * working web client's socket with two signed-in browsers on one conversation:
 *
 *   join     → config.presence = { key: <user_id>, enabled: true }   ← `enabled`
 *              is REQUIRED; without it the server accepts the join and silently
 *              sends no presence at all.
 *   track    → event "presence", payload
 *              { type: "presence", event: "track", payload: { …entry… } }
 *   state    ← event "presence_state", payload { <key>: { metas: [ {…} ] } }
 *              (an empty object when nobody is tracked yet)
 *   diff     ← event "presence_diff", payload { joins: {…}, leaves: {…} },
 *              each side shaped exactly like `presence_state`
 *
 * Every meta carries `phx_ref` plus whatever the client tracked. One key can
 * hold several metas — the same person on two devices — which is why the shared
 * rule collapses by user id rather than trusting the key to be unique.
 */

/** One tracked entry, matching the shared PresenceEntry contract. */
data class PresenceEntry(
    val userId: String,
    val displayName: String,
    val conversationId: String,
    val at: Long,
    val typing: Boolean,
)

/**
 * The presence map for one topic: key → the metas under it.
 *
 * Kept as the raw shape Phoenix sends rather than flattened on arrival, because
 * a `leaves` diff names the key and its departing metas, and reconciling that
 * against a flattened list means guessing which entry went.
 */
typealias PresenceMap = Map<String, List<PresenceEntry>>

private fun parseMeta(meta: JsonObject): PresenceEntry? {
    // Another device wrote this entry, so a field of the wrong type drops it.
    val userId = meta["user_id"].stringOrNull()?.takeIf { it.isNotEmpty() } ?: return null
    val conversationId = meta["conversation_id"].stringOrNull()?.takeIf { it.isNotEmpty() } ?: return null
    val displayName = if ("display_name" in meta) meta["display_name"].stringOrNull() ?: return null else ""
    val at = (meta["at"] as? JsonPrimitive)?.takeUnless { it.isString }?.longOrNull ?: return null
    val typing = if ("typing" in meta) {
        (meta["typing"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull ?: return null
    } else {
        false
    }
    return PresenceEntry(userId, displayName, conversationId, at, typing)
}

internal fun JsonElement?.stringOrNull(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content

/** Parse one `{ key: { metas: [...] } }` object into the map shape. */
private fun parseKeyed(payload: JsonObject): PresenceMap {
    val out = LinkedHashMap<String, List<PresenceEntry>>()
    for ((key, value) in payload) {
        val metas = runCatching { value.jsonObject["metas"]?.jsonArray }.getOrNull()
        // A key whose metas are missing or unreadable is STILL a key that is
        // present. Recording it empty rather than skipping it keeps a later
        // `leaves` able to find and remove it — dropping it here would leave a
        // phantom that no diff can ever clear. It also keeps a malformed
        // payload looking like a malformed payload rather than like an absence.
        //
        // Every client joins under its own user id, so an entry about anybody
        // else is dropped.
        out[key] = metas
            ?.mapNotNull { runCatching { parseMeta(it.jsonObject) }.getOrNull() }
            ?.filter { it.userId == key }
            ?: emptyList()
    }
    return out
}

/** `presence_state` replaces everything: it is the server's complete answer. */
fun applyPresenceState(payload: JsonObject): PresenceMap = parseKeyed(payload)

/**
 * `presence_diff` is additive-then-subtractive, and the ORDER matters.
 *
 * A rejoin arrives as a leave of the old ref and a join of the new one, and the
 * two can land in the same diff. Applying leaves last would delete the key that
 * the joins half just re-established — the person would blink out of the thread
 * every time their token refreshed.
 */
fun applyPresenceDiff(current: PresenceMap, payload: JsonObject): PresenceMap {
    val joins = runCatching { payload["joins"]?.jsonObject }.getOrNull()
    val leaves = runCatching { payload["leaves"]?.jsonObject }.getOrNull()

    val next = LinkedHashMap(current)
    if (leaves != null) {
        for (key in parseKeyed(leaves).keys) next.remove(key)
    }
    if (joins != null) {
        for ((key, entries) in parseKeyed(joins)) next[key] = entries
    }
    return next
}

/** Every entry across every key, for the shared staleness/label rule. */
fun presenceEntries(map: PresenceMap): List<PresenceEntry> = map.values.flatten()

/** Only teammates, under the name the workspace knows them by. [names] is keyed by user id. */
fun teammateEntries(entries: List<PresenceEntry>, names: Map<String, String>): List<PresenceEntry> =
    entries.mapNotNull { entry -> names[entry.userId]?.let { entry.copy(displayName = it) } }

/**
 * Who else is on this conversation — the Kotlin port of the shared
 * `presenceFor` (packages/shared/src/presence.ts). Kept in lockstep by
 * PresenceLogicTest, which asserts the same cases the TS suite does.
 */
fun viewersOf(
    entries: List<PresenceEntry>,
    conversationId: String,
    selfUserId: String,
    now: Long,
    healthy: Boolean,
    locale: String? = null,
): List<Viewer> {
    if (!healthy) return emptyList()

    val seen = LinkedHashMap<String, Pair<PresenceEntry, Boolean>>()
    for (entry in entries) {
        if (entry.conversationId != conversationId) continue
        if (entry.userId == selfUserId) continue
        val age = now - entry.at
        if (age < -PRESENCE_TTL_MS) continue
        if (age > PRESENCE_TTL_MS) continue

        val prior = seen[entry.userId]
        val typing = (entry.typing && age <= TYPING_TTL_MS) || (prior?.second ?: false)
        if (prior == null || entry.at > prior.first.at) {
            seen[entry.userId] = entry to typing
        } else if (typing != prior.second) {
            seen[entry.userId] = prior.first to typing
        }
    }

    return seen.values
        .sortedByDescending { it.first.at }
        .map { (entry, typing) ->
            Viewer(
                userId = entry.userId,
                displayName = entry.displayName.trim().ifEmpty {
                    AppStrings.translate(locale, "thread.presenceUnnamed")
                },
                typing = typing,
            )
        }
}

data class Viewer(val userId: String, val displayName: String, val typing: Boolean)

/** The one line the crew reads. Port of the shared `presenceLabel`. */
fun presenceLabel(viewers: List<Viewer>, locale: String? = null): String? {
    if (viewers.isEmpty()) return null

    val typing = viewers.filter { it.typing }
    when (typing.size) {
        0 -> Unit
        1 -> return AppStrings.translate(locale, "thread.presenceReplyingOne", mapOf("name" to typing[0].displayName))
        2 -> return AppStrings.translate(
            locale, "thread.presenceReplyingTwo",
            mapOf("first" to typing[0].displayName, "second" to typing[1].displayName),
        )
        else -> return AppStrings.translate(locale, "thread.presenceReplyingMany", mapOf("count" to typing.size.toString()))
    }

    return when (viewers.size) {
        1 -> AppStrings.translate(locale, "thread.presenceViewingOne", mapOf("name" to viewers[0].displayName))
        2 -> AppStrings.translate(
            locale, "thread.presenceViewingTwo",
            mapOf("first" to viewers[0].displayName, "second" to viewers[1].displayName),
        )
        else -> AppStrings.translate(locale, "thread.presenceViewingMany", mapOf("count" to viewers.size.toString()))
    }
}

/** Mirrors packages/shared/src/presence.ts. Kept in step by the parity test. */
const val PRESENCE_TTL_MS = 45_000L
const val PRESENCE_HEARTBEAT_MS = 15_000L
const val TYPING_TTL_MS = 6_000L
const val TYPING_THROTTLE_MS = 2_000L
