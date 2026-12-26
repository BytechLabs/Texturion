package com.loonext.android.core.dashboard

import com.loonext.android.core.time.parseServerTime
import java.time.Instant

/** What needs the member, in the order to deal with it. */
enum class NeedKind(val wire: String) {
    TEXT_ALERT("text_alert"),

    /** A task booked for today. */
    VISIT("visit"),

    /** A new customer nobody has answered. */
    LEAD("lead"),
    TASK("task"),
    REMINDER("reminder"),
    WAITING("waiting"),
}

interface Need {
    val kind: NeedKind

    /** The conversation, or the task for a visit and a task. */
    val id: String

    /** When a visit starts, or when a customer who waits last said something. */
    val at: String? get() = null
}

/**
 * D247: the list at the top of For you. The hand-port of
 * `packages/shared/src/needs-you.ts`, held to the same examples
 * (`vectors/needs-you.json`) as the website and the iPhone.
 */
object NeedsYou {
    /** What fits on a phone with the rest of the page still in view. */
    const val SHOWN = 5

    /** "Show all" is a press and a line of its own, so it has to be worth more than two rows. */
    private const val WORTH_FOLDING = 3

    /** Every need in order, each thing once: a conversation there for two reasons keeps the first. */
    fun <T : Need> inOrder(needs: List<T>): List<T> =
        NeedKind.entries
            .flatMap { kind ->
                val ofKind = needs.filter { it.kind == kind }
                when (kind) {
                    NeedKind.VISIT -> ofKind.sortedBy { parseServerTime(it.at) ?: Instant.MAX }

                    // Newest first, so an old "thanks!" nobody answered never hides this morning's.
                    NeedKind.LEAD, NeedKind.WAITING -> ofKind.sortedByDescending { parseServerTime(it.at) ?: Instant.MIN }

                    else -> ofKind
                }
            }
            .distinctBy { (it.kind == NeedKind.TASK || it.kind == NeedKind.VISIT) to it.id }

    /**
     * The few to show first. Today's visits all show, however many there are,
     * because somebody who thinks the day is over goes home. Every other kind
     * there is keeps a place. One or two are never left out alone.
     */
    fun <T : Need> first(inOrder: List<T>, limit: Int = SHOWN): List<T> {
        if (inOrder.size <= limit) return inOrder
        val kept = inOrder.filterIndexed { index, need ->
            need.kind == NeedKind.VISIT || inOrder.indexOfFirst { it.kind == need.kind } == index
        }.toMutableList()
        inOrder.filterNot { it in kept }.take((limit - kept.size).coerceAtLeast(0)).let(kept::addAll)
        if (inOrder.size - kept.size < WORTH_FOLDING) return inOrder
        return inOrder.filter { it in kept }
    }
}
