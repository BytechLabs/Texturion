package com.loonext.android.features.tasks

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.BookingCorrection
import com.loonext.android.core.time.workspaceZone
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.userMessage
import java.time.LocalDate
import java.time.LocalTime
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.isActive

/**
 * Books a task, or changes its visit, over the page it was found on. So the customer
 * is still there afterwards. What can't be saved leaves the sheet as it was.
 *
 * Mirrors apps/web/src/components/tasks/book-task-dialog.tsx.
 */
@Composable
internal fun BookTaskSheet(
    graph: AppGraph,
    companyId: String,
    taskId: String,
    timezone: String?,
    onClose: () -> Unit,
    /** Null on the task's own page, which is right behind this. */
    onOpenTask: ((String) -> Unit)?,
    /** What was booked, in words, and how to take it back. */
    onSaved: (news: String, undo: suspend () -> Unit) -> Unit,
    /** The customer was asked to pick the time instead, in words. */
    onOffered: (news: String) -> Unit,
    /** Its name, where it is known before the week is. */
    title: String? = null,
    /** The visit to change. Without one, the task is booked. */
    visit: VisitAhead? = null,
    /** The last visit of a job that needs another day. */
    after: VisitAhead? = null,
) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val planner = remember(companyId, taskId) { PlannerApi(graph.api, companyId, taskId) }
    val monday = remember(timezone) { mondayOf((visit ?: after)?.at?.toLocalDate() ?: LocalDate.now(workspaceZone(timezone))) }
    var week by remember { mutableStateOf<PlannerWeek?>(null) }
    var failed by remember { mutableStateOf(false) }
    var attempt by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    /** Saved, with a text on its way that says so. That is shown first, since it would cover Undo. */
    var told by remember { mutableStateOf<Pair<BookingCorrection, () -> Unit>?>(null) }

    LaunchedEffect(planner, attempt) {
        failed = false
        try {
            week = planner.week(monday)
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
            failed = true
        }
    }

    fun save(change: BookingChange, message: String) {
        busy = true
        error = null
        graph.finish {
            try {
                val saved = planner.save(monday, change)
                val finished = { news: String -> onSaved(news) { planner.save(monday, saved.undo) } }
                val news = saved.news(message, locale)
                val correction = saved.correction
                when {
                    // Closed before the answer came.
                    !scope.isActive -> finished(listOfNotNull(news, correction?.let { correctionLine(it, locale) }).joinToString(" "))
                    correction != null -> told = correction to {
                        finished(news)
                        onClose()
                    }
                    else -> {
                        finished(news)
                        onClose()
                    }
                }
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
                if (!scope.isActive) graph.taskNotices.tryEmit(TaskNotice(cause.userMessage(locale)))
            } finally {
                busy = false
            }
        }
    }

    told?.let { (correction, finish) ->
        BookingCorrectionSheet(correction, graph, companyId, onClose = finish)
        return
    }
    val opened = week
    if (opened == null) {
        PlannerSheet(title ?: t("contactsTasks.planBookTask"), onClose) {
            if (failed) {
                LoadError(onRetry = { attempt++ }, variant = LoadErrorVariant.Inline)
            } else {
                SkeletonList(rows = 3)
            }
        }
        return
    }
    // Kept as it was when this opened: the page behind can learn of another time meanwhile.
    // Somebody may have moved it already. Then there is no visit here to change, and it can be booked.
    val start = remember(opened) {
        BookingStart(
            taskId = taskId,
            booking = visit?.let { opened.bookingOf(taskId, it) },
            after = after?.let { opened.bookingOf(taskId, it) },
        )
    }
    BookingSheet(
        opened = opened,
        offers = remember(companyId) { VisitOffersApi(graph.api, companyId) },
        start = start,
        from = null,
        busy = busy,
        error = error,
        loadWeek = planner::week,
        onDismiss = onClose,
        onBook = { choice, days ->
            save(days.changeFor(choice, start.booking?.let(days::visitOf).orEmpty()), bookedMessage(choice, days, locale, start.booking))
        },
        onRemove = { bookings, later ->
            save(removalOf(bookings, later), AppStrings.translate(locale, "contactsTasks.planRemoved"))
        },
        onOffered = { news ->
            onOffered(news)
            onClose()
        },
        onOpenTask = onOpenTask?.let { open ->
            {
                onClose()
                open(it)
            }
        },
    )
}

/** Its booking. Two people can start at the same time and finish at another, so its id counts where that is known. */
private fun PlannerWeek.bookingOf(taskId: String, visit: VisitAhead): PlannerBooking? = bookings.firstOrNull {
    if (visit.id != null) {
        it.id == visit.id
    } else {
        it.task_id == taskId && it.date == visit.at.toLocalDate().toString() && LocalTime.parse(it.start) == visit.at.toLocalTime().truncatedTo(ChronoUnit.MINUTES)
    }
}
