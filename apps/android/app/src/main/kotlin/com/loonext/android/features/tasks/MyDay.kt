package com.loonext.android.features.tasks

import android.os.SystemClock
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.core.model.TaskFeedItem
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.net.isTransient
import com.loonext.android.core.net.pathSegment
import java.time.LocalDate
import kotlinx.coroutines.CancellationException

private const val KEPT_FOR_MS = 30 * 60 * 1000L
private const val TRY_AGAIN_MS = 2 * 60 * 1000L
private const val MOST_TASKS = 12

/**
 * D352: keeps somebody's own visits of today and tomorrow on the phone, each with its task, notes and
 * customer, so the day opens with no signal. Reading them keeps them (`OfflineReadCache`).
 */
internal class MyDay(private val api: ApiClient, private val clock: () -> Long = SystemClock::elapsedRealtime) {
    private data class Day(val companyId: String, val userId: String, val today: LocalDate)

    private data class Kept(
        val day: Day,
        val clears: Int,
        val until: Long,
        val plannerChanges: Int,
        val contactChanges: Int,
        val customers: Set<String> = emptySet(),
    )

    private var kept: Kept? = null
    private var last: Day? = null

    /** The server was in trouble over one of them. */
    private var isMissingSome = false

    suspend fun keep(companyId: String, userId: String, today: LocalDate) = keep(Day(companyId, userId, today))

    /** After what was kept has gone. */
    suspend fun keepAgain() {
        last?.let { keep(it) }
    }

    private suspend fun keep(day: Day) {
        last = day
        val before = kept?.takeIf { it.day == day && it.clears == api.keptClears && clock() < it.until }
        val now = Kept(
            day, api.keptClears, before?.until ?: (clock() + KEPT_FOR_MS), api.plannerChanges, api.contactChanges, before?.customers.orEmpty(),
        )
        if (before == now) return
        kept = now
        try {
            if (before == null) {
                readAll(day)
            } else {
                // Only what changed is read again.
                if (before.plannerChanges != now.plannerChanges) bookings(day)
                if (before.contactChanges != now.contactChanges) before.customers.forEach { customer(day, it) }
            }
        } catch (cancelled: CancellationException) {
            kept = null
            throw cancelled
        } catch (failure: ApiException) {
            // A role that can't see the Planner is not asked again at every change.
            when {
                failure.code == ApiErrorCode.NETWORK -> kept = null
                failure.isTransient() -> kept = now.copy(until = clock() + TRY_AGAIN_MS)
            }
        } catch (_: Exception) {
            return
        }
    }

    private suspend fun readAll(day: Day) {
        isMissingSome = false
        val started = System.currentTimeMillis()
        val soon = setOf("${day.today}", "${day.today.plusDays(1)}")
        val customers = bookings(day).filter { it.assignee_id == day.userId && it.date in soon }
            .sortedBy { it.date + it.start }
            .map { it.task_id }
            .distinct()
            .take(MOST_TASKS)
            .mapNotNull { id ->
                val task = "/v1/tasks/${pathSegment(id)}"
                // Its notes: the gate code, what the last one found.
                unlessGone { api.get<Page<TaskFeedItem>>("$task/activity", companyId = day.companyId, onlyFresh = true) }
                unlessGone { api.get<TaskDetail>(task, companyId = day.companyId, onlyFresh = true) }?.contact?.id
            }
            .toSet()
        kept = kept?.copy(customers = customers)
        customers.forEach { customer(day, it) }
        if (isMissingSome) {
            kept = kept?.copy(until = clock() + TRY_AGAIN_MS)
        } else {
            api.forgetContactsBefore(started, day.companyId, customers)
        }
    }

    /** At the end of a week the next one is needed too, for a Monday that starts with no signal. */
    private suspend fun bookings(day: Day): List<PlannerBooking> =
        listOf(day.today, day.today.plusDays(3)).map(::mondayOf).distinct().flatMap { PlannerApi(api, day.companyId).week(it).bookings }

    private suspend fun customer(day: Day, id: String) {
        unlessGone { api.get<Contact>("/v1/contacts/${pathSegment(id)}", companyId = day.companyId, onlyFresh = true) }
    }

    /** One that is gone, or can't be read, doesn't cost the others. */
    private suspend fun <T> unlessGone(read: suspend () -> T): T? = try {
        read()
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (failure: Exception) {
        val refusal = failure as? ApiException
        if (refusal?.code == ApiErrorCode.NETWORK || refusal?.httpStatus == 429) throw failure
        if (refusal?.isTransient() == true) isMissingSome = true
        null
    }
}
