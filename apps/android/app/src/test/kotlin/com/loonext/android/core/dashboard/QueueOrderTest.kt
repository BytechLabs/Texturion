package com.loonext.android.core.dashboard

import com.loonext.android.core.dashboard.QueueOrder.Queue
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #540: the For you page leads with the queue that needs doing first. The parity
 * test at the end reads the shared TypeScript, because this is a hand-port and
 * nothing about Kotlin says the original moved.
 */
class QueueOrderTest {

    private val minute = 60_000L
    private val hour = 60 * minute

    private val empty = QueueOrder.Input(
        unassignedAges = emptyList(),
        waiting = emptyList(),
        tasks = emptyList(),
    )

    @Test
    fun `an overdue task leads, whatever the reading order says`() {
        val result = QueueOrder.order(
            empty.copy(
                waiting = listOf(QueueOrder.Row(26 * hour, overdue = false)),
                tasks = listOf(QueueOrder.Row(2 * hour, overdue = true)),
            ),
        )
        assertEquals(Queue.TASKS, result.first())
    }

    @Test
    fun `a stale queue beats a busier fresh one`() {
        val result = QueueOrder.order(
            empty.copy(
                unassignedAges = List(12) { 5 * minute },
                waiting = listOf(QueueOrder.Row(26 * hour, overdue = false)),
            ),
        )
        assertEquals(Queue.WAITING, result.first())
    }

    @Test
    fun `the longest wait comes first among stale queues`() {
        val result = QueueOrder.order(
            empty.copy(
                unassignedAges = listOf(5 * hour),
                waiting = listOf(QueueOrder.Row(26 * hour, overdue = false)),
            ),
        )
        assertEquals(listOf(Queue.WAITING, Queue.UNASSIGNED), result.take(2))
    }

    @Test
    fun `two fresh queues do not shuffle`() {
        for (waitingMinutes in listOf(30, 32)) {
            val result = QueueOrder.order(
                empty.copy(
                    unassignedAges = listOf(31 * minute),
                    waiting = listOf(QueueOrder.Row(waitingMinutes * minute, overdue = false)),
                ),
            )
            assertEquals(listOf(Queue.UNASSIGNED, Queue.WAITING), result.take(2))
        }
    }

    @Test
    fun `empty queues keep their place at the end`() {
        assertEquals(
            listOf(Queue.TASKS, Queue.UNASSIGNED, Queue.WAITING),
            QueueOrder.order(empty.copy(tasks = listOf(QueueOrder.Row(10 * minute, overdue = false)))),
        )
        assertEquals(Queue.entries.toList(), QueueOrder.order(empty))
    }

    @Test
    fun `a task with no due date is not late`() {
        val result = QueueOrder.order(
            empty.copy(
                unassignedAges = listOf(minute),
                tasks = listOf(QueueOrder.Row(null, overdue = false)),
            ),
        )
        assertEquals(Queue.UNASSIGNED, result.first())
    }

    // ---------------------------------------------------- against the original

    private fun sharedModule(): String {
        var dir: File? = File("").absoluteFile
        while (dir != null) {
            val candidate = File(dir, "packages/shared/src/queue-order.ts")
            if (candidate.exists()) return candidate.readText()
            dir = dir.parentFile
        }
        throw AssertionError("queue-order.ts not found from ${File("").absolutePath}")
    }

    @Test
    fun `the aged threshold and the queue ids match the shared module`() {
        val shared = sharedModule()
        assertTrue(
            "AGED_MILLIS has drifted from packages/shared/src/queue-order.ts",
            shared.contains("export const AGED_MILLIS = 4 * 60 * 60 * 1000"),
        )
        assertEquals(4L * 60L * 60L * 1000L, QueueOrder.AGED_MILLIS)
        val declared = Regex("""export type QueueId =([^;]+);""").find(shared)?.groupValues?.get(1)
            ?: throw AssertionError("QueueId is no longer a union in the shared module")
        val ids = Regex(""""([a-z]+)"""").findAll(declared).map { it.groupValues[1] }.toList()
        assertEquals(ids, Queue.entries.map { it.id })
    }
}
