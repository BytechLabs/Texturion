package com.loonext.android.core.dashboard

import com.loonext.android.core.time.parseServerTime
import java.time.Instant

/** What needs the member, in the order to deal with it. */
enum class NeedKind(val wire: String) {
    TEXT_ALERT("text_alert"),
    TASK("task"),
    REMINDER("reminder"),
    WAITING("waiting"),
}

interface Need {
    val kind: NeedKind

    /** The conversation, or the task for a task. */
    val id: String

    /** When the customer last said something. Only read for [NeedKind.WAITING]. */
    val at: String? get() = null

    /** A teammate's task on the conversation is late. Only read for [NeedKind.WAITING]. */
    val late: Boolean get() = false
}

/**
 * D247: the list at the top of For you. The hand-port of
 * `packages/shared/src/needs-you.ts`, held to the same examples
 * (`vectors/needs-you.json`) as the website and the iPhone.
 */
object NeedsYou {
    /** What fits on a phone with the rest of the page still in view. */
    const val SHOWN = 5

    /** Every need in order, each thing once: a conversation there for two reasons keeps the first. */
    fun <T : Need> inOrder(needs: List<T>): List<T> =
        NeedKind.entries
            .flatMap { kind ->
                val ofKind = needs.filter { it.kind == kind }
                if (kind != NeedKind.WAITING) {
                    ofKind
                } else {
                    // Newest first, so an old "thanks!" nobody answered never hides a new lead.
                    ofKind.sortedWith(compareByDescending<T> { it.late }.thenByDescending { parseServerTime(it.at) ?: Instant.MIN })
                }
            }
            .distinctBy { (it.kind == NeedKind.TASK) to it.id }

    /** The few to show first. Every kind there is keeps a place among them. */
    fun <T : Need> first(inOrder: List<T>, limit: Int = SHOWN): List<T> {
        if (inOrder.size <= limit) return inOrder
        val kept = NeedKind.entries.mapNotNull { kind -> inOrder.firstOrNull { it.kind == kind } }.toMutableList()
        inOrder.filterNot { it in kept }.take((limit - kept.size).coerceAtLeast(0)).let(kept::addAll)
        return inOrder.filter { it in kept }
    }
}
