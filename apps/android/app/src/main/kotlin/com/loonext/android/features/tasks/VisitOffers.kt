package com.loonext.android.features.tasks

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.ApiDecodeException
import com.loonext.android.core.net.pathSegment
import java.time.LocalDate
import java.util.UUID
import kotlinx.serialization.Serializable

internal const val FEWEST_OFFERED_TIMES = 2
internal const val MOST_OFFERED_TIMES = 3

/** How long a visit can be. For one outside this, the server uses the task's own length. */
private val VISIT_MINUTES = 5L..720L

/**
 * D277: times a customer was texted for a visit, while the task still waits for one.
 * Mirrors apps/web/src/lib/api/visit-offers.ts.
 */
@Serializable
internal data class VisitOffer(
    val id: String,
    val task_id: String,
    val conversation_id: String,
    val times: List<OfferedSpan>,
    /** The number they answered with, when that couldn't be booked by itself. */
    val picked: Int? = null,
    /** Somebody who would go has something else at the time they picked. */
    val clash: Boolean = false,
) {
    /** The time they answered with. */
    val pickedTime: OfferedSpan? get() = picked?.let { times.getOrNull(it - 1) }
}

@Serializable
internal data class OfferedSpan(val starts_at: String, val ends_at: String)

/** A time to offer, on the business's clock. */
@Serializable
internal data class OfferedTime(val date: String, val start: String, val end: String)

/** The same as the server answered it. [busy] when somebody who goes has something else. */
@Serializable
internal data class ShownTime(val date: String, val start: String, val end: String, val busy: Boolean) {
    val time: OfferedTime get() = OfferedTime(date, start, end)
}

@Serializable
internal data class OfferPreview(
    val assignee_ids: List<String>,
    /** Soonest first, as the text numbers them. */
    val times: List<ShownTime>,
    /** The very text the customer gets. */
    val text: String,
)

/** [text] is null when the visit is too soon for one, so somebody has to tell them. */
@Serializable
internal data class BookedOffer(val text: VisitText? = null)

@Serializable
private data class VisitOfferList(val offers: List<VisitOffer>)

@Serializable
private data class PreviewAsk(val task_id: String, val assignee_ids: List<String>, val times: List<OfferedTime>?, val minutes: Long?)

@Serializable
private data class SendAsk(
    val id: String,
    val task_id: String,
    val assignee_ids: List<String>,
    val times: List<ShownTime>,
    val text: String,
)

@Serializable
private data class SentOffer(val id: String)

internal class VisitOffersApi(private val api: ApiClient, private val companyId: String) {
    suspend fun ofTask(taskId: String): List<VisitOffer> =
        api.get<VisitOfferList>("/v1/visit-offers", mapOf("task_id" to taskId), companyId).offers

    suspend fun ofConversation(conversationId: String): List<VisitOffer> =
        api.get<VisitOfferList>("/v1/visit-offers", mapOf("conversation_id" to conversationId), companyId).offers

    /** Everybody's. */
    suspend fun all(): List<VisitOffer> = api.get<VisitOfferList>("/v1/visit-offers", companyId = companyId).offers

    /** What the customer would read. Without [times], the server suggests three of [minutes] each. */
    suspend fun preview(taskId: String, people: List<String>, times: List<OfferedTime>?, minutes: Long): OfferPreview =
        api.post("/v1/visit-offers/preview", PreviewAsk(taskId, people, times, minutes.takeIf { it in VISIT_MINUTES }), companyId)

    /** The same [id] twice sends one text. */
    suspend fun send(id: String, taskId: String, shown: OfferPreview) {
        try {
            api.post<SentOffer, SendAsk>("/v1/visit-offers", SendAsk(id, taskId, shown.assignee_ids, shown.times, shown.text), companyId)
        } catch (_: ApiDecodeException) {
            // It went: only the answer could not be read.
        }
    }

    /** Books the time they answered with. */
    suspend fun book(offerId: String): BookedOffer = api.post("/v1/visit-offers/${pathSegment(offerId)}/book", companyId)

    /** Stops waiting for an answer. The customer isn't told. */
    suspend fun end(offerId: String) = api.delete("/v1/visit-offers/${pathSegment(offerId)}", companyId)
}

/** A new booking of a task whose customer can be texted. A repeat has more days than they could pick. */
internal fun canOffer(task: PlannerTask?, editing: PlannerBooking?, repeat: UsualRepeat?): Boolean =
    task?.customer_text != null && editing == null && repeat == null && !task.booked && !task.done

/** The days already chosen, when they are as many as can be offered. Otherwise the server suggests some. */
internal fun chosenTimes(dates: List<String>, start: String, end: String): List<OfferedTime>? =
    dates.sorted().map { OfferedTime(it, start, end) }.takeIf { it.size in FEWEST_OFFERED_TIMES..MOST_OFFERED_TIMES && start != end }

internal fun BookedOffer.news(locale: String): String {
    if (text == null) return AppStrings.translate(locale, "contactsTasks.offerNotTold")
    return listOfNotNull(AppStrings.translate(locale, "contactsTasks.offerBooked"), textNews(text, locale)).joinToString(" ")
}

internal data class OfferRow(val time: OfferedTime, val key: String = UUID.randomUUID().toString())

private val SOONEST = compareBy<OfferRow>({ it.time.date }, { it.time.start })

/** The times in the text while they are being chosen. */
@Stable
internal class OfferDraft(times: List<OfferedTime>?) {
    var rows by mutableStateOf(times.orEmpty().map { OfferRow(it) })
        private set
    /** The one that is open to be changed. */
    var openKey by mutableStateOf<String?>(null)
        private set
    /** False while they are the server's own suggestions. */
    private var isOwn by mutableStateOf(times != null)
    /** What it is sent as. The same for every press, so a customer is never texted twice. */
    var id = UUID.randomUUID().toString()
        private set

    val sorted: List<OfferRow> get() = rows.sortedWith(SOONEST)

    /** What the server is asked to write the text for. Null asks it to suggest some. */
    val asked: List<OfferedTime>? get() = if (isOwn) sorted.map { it.time } else null

    val isComplete: Boolean get() = !isOwn || rows.size >= FEWEST_OFFERED_TIMES && rows.all { it.time.start != it.time.end }

    fun suggest(times: List<OfferedTime>) {
        if (isOwn) return
        rows = times.map { OfferRow(it) }
        openKey = null
    }

    fun change(key: String, time: OfferedTime) = own(rows.map { if (it.key == key) it.copy(time = time) else it })

    /** The order they are read in. While one is being changed it stays where it is. */
    fun toggle(key: String) {
        rows = sorted
        openKey = key.takeIf { it != openKey }
    }

    fun remove(key: String) {
        own(rows.filter { it.key != key })
        openKey = null
    }

    /** Another one after the last, at the same time of day, open to be changed. */
    fun add(week: PlannerWeek, person: String?, minutes: Long) {
        val last = sorted.lastOrNull()?.time
        val start = last?.start ?: "08:00"
        val date = week.nextWorkingDay(person, last?.let { LocalDate.parse(it.date).plusDays(1).toString() })
        val row = OfferRow(OfferedTime(date, start, last?.end ?: addMinutes(start, minutes)))
        own(rows + row)
        openKey = row.key
    }

    /** The server turned that one down and nothing went, so the next press is a new one. */
    fun refused() {
        id = UUID.randomUUID().toString()
    }

    private fun own(next: List<OfferRow>) {
        rows = next
        isOwn = true
    }
}
