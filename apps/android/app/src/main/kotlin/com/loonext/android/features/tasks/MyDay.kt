package com.loonext.android.features.tasks

import android.os.SystemClock
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.core.model.TaskFeedItem
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.net.pathSegment
import java.time.LocalDate
import kotlinx.coroutines.CancellationException

private const val KEPT_FOR_MS = 30 * 60 * 1000L
private const val MOST_TASKS = 12

/**
 * D352: keeps somebody's own visits of today and tomorrow on the phone, each with its task, notes and
 * customer, so the day opens with no signal. Reading them keeps them (`OfflineReadCache`).
 */
internal class MyDay(private val api: ApiClient, private val clock: () -> Long = SystemClock::elapsedRealtime) {
    private data class Kept(val day: List<String>, val at: Long, val plannerChanges: Int)

    private var kept: Kept? = null

    suspend fun keep(companyId: String, userId: String, today: LocalDate) {
        val day = listOf(companyId, userId, "$today", "${api.keptClears}")
        val isKept = kept?.let { it.day == day && clock() - it.at < KEPT_FOR_MS } ?: false
        val last = kept?.takeIf { isKept }
        if (last?.plannerChanges == api.plannerChanges) return
        // After a change in the Planner only its weeks are read again.
        kept = Kept(day, last?.at ?: clock(), api.plannerChanges)
        try {
            // At the end of a week the next one is needed too, for a Monday that starts with no signal.
            val bookings = listOf(today, today.plusDays(3)).map(::mondayOf).distinct().flatMap { monday ->
                api.get<PlannerWeek>("/v1/planner", PlannerApi.query(monday), companyId, onlyFresh = true).bookings
            }
            if (last != null) return
            val soon = setOf("$today", "${today.plusDays(1)}")
            bookings.filter { it.assignee_id == userId && it.date in soon }
                .sortedBy { it.date + it.start }
                .map { it.task_id }
                .distinct()
                .take(MOST_TASKS)
                .mapNotNull { id ->
                    val task = "/v1/tasks/${pathSegment(id)}"
                    // Its notes: the gate code, what the last one found.
                    unlessRefused { api.get<Page<TaskFeedItem>>("$task/activity", companyId = companyId, onlyFresh = true) }
                    unlessRefused { api.get<TaskDetail>(task, companyId = companyId, onlyFresh = true) }?.contact?.id
                }
                .distinct()
                .forEach { id -> unlessRefused { api.get<Contact>("/v1/contacts/${pathSegment(id)}", companyId = companyId, onlyFresh = true) } }
        } catch (cancelled: CancellationException) {
            kept = null
            throw cancelled
        } catch (failure: Exception) {
            // A role that can't see the Planner is not asked again at every change.
            if (failure.isNoSignal) kept = null
        }
    }

    /** One that is gone, or can't be read, doesn't cost the others. */
    private suspend fun <T> unlessRefused(read: suspend () -> T): T? = try {
        read()
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (failure: Exception) {
        if (failure.isNoSignal) throw failure
        null
    }

    private val Exception.isNoSignal get() = (this as? ApiException)?.code == ApiErrorCode.NETWORK
}
