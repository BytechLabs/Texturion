package com.loonext.android.core.dashboard

/**
 * #540: the order the For you page's queues are read in, so the one to act on
 * first is at the top. The hand-port of `packages/shared/src/queue-order.ts`,
 * rule for rule.
 */
object QueueOrder {

    /** The queues, in the order they keep when nothing separates them. */
    enum class Queue(val id: String) {
        UNASSIGNED("unassigned"),
        WAITING("waiting"),
        TASKS("tasks"),
    }

    /**
     * When "waiting" becomes "waiting too long". Four hours, not the inbox's five
     * minutes (#388): earlier today is ordinary, before lunch is a customer
     * wondering whether anybody read it.
     */
    const val AGED_MILLIS: Long = 4L * 60L * 60L * 1000L

    /** A task with no due date has no age, and cannot be late. */
    data class Row(val ageMillis: Long?, val overdue: Boolean)

    data class Input(
        /** Ages only: nobody owns these, so they cannot be overdue to a person. */
        val unassignedAges: List<Long>,
        val waiting: List<Row>,
        val tasks: List<Row>,
    )

    private data class Ranked(val queue: Queue, val rank: Int, val oldestMillis: Long)

    /** The queues in the order to read them. */
    fun order(input: Input): List<Queue> =
        listOf(
            ranked(Queue.UNASSIGNED, input.unassignedAges.map { Row(it, overdue = false) }),
            ranked(Queue.WAITING, input.waiting),
            ranked(Queue.TASKS, input.tasks),
        ).sortedWith(
            // Age breaks a tie only among queues already aged, where it means hours.
            compareBy<Ranked> { it.rank }.thenByDescending { if (it.rank == 1) it.oldestMillis else 0L },
        ).map { it.queue }

    /**
     * How much attention a queue has earned, lower first: overdue, then aged, then
     * merely present, then empty. Coarse on purpose, because a page that reorders
     * over a few minutes' difference is one nobody can learn.
     */
    private fun ranked(queue: Queue, rows: List<Row>): Ranked {
        val oldestMillis = rows.maxOfOrNull { it.ageMillis ?: 0L } ?: 0L
        val rank = when {
            rows.isEmpty() -> 3
            rows.any { it.overdue } -> 0
            oldestMillis >= AGED_MILLIS -> 1
            else -> 2
        }
        return Ranked(queue, rank, oldestMillis)
    }
}
