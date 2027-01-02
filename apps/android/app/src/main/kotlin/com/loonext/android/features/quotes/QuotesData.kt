package com.loonext.android.features.quotes

import com.loonext.android.core.model.FailedText
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.pathSegment
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.features.payments.WorkToBill
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.billingCurrencyOrNull
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put

/**
 * #287 — a quote is a thing, not a paragraph typed into a text.
 *
 * The wire shapes and the one rule a client cannot get from the server: which
 * status to SHOW.
 *
 * ## Why the status is derived here as well as on the server
 *
 * Nothing ever writes `expired`. A quote whose deadline passed an hour ago
 * still says `sent` in the database, and it will still say `sent` on any client
 * rendering the stored column — showing a live offer on a price the business
 * has already withdrawn, to the crew member who would then go and chase it.
 *
 * The server sends `effective_status` alongside `status`, so a client could
 * simply read it. This port exists because a cached row outlives its fetch: a
 * quote read at 4:59 and rendered at 5:01 carries a stale `effective_status`
 * and a perfectly good `expires_at`. The timestamps survive a cache round-trip;
 * a derived string is only as fresh as the read that brought it. Same reasoning
 * as `PaymentRequest.state`, and the same answer.
 *
 * Hand-ported from `packages/shared/src/quotes.ts`, checked against it by
 * `QuotesRuleTest`.
 */
object QuoteStatus {
    const val DRAFT = "draft"
    const val SENT = "sent"
    const val VIEWED = "viewed"
    const val ACCEPTED = "accepted"
    const val DECLINED = "declined"
    const val WITHDRAWN = "withdrawn"
    const val EXPIRED = "expired"
}

/** Catalogue keys, one per status. Named the same on all three clients. */
val QUOTE_STATUS_KEYS: Map<String, String> = mapOf(
    QuoteStatus.DRAFT to "quotes.statusDraft",
    QuoteStatus.SENT to "quotes.statusSent",
    QuoteStatus.VIEWED to "quotes.statusViewed",
    QuoteStatus.ACCEPTED to "quotes.statusAccepted",
    QuoteStatus.DECLINED to "quotes.statusDeclined",
    QuoteStatus.WITHDRAWN to "quotes.statusWithdrawn",
    QuoteStatus.EXPIRED to "quotes.statusExpired",
)

object Quotes {
    /** The expiry a crew member does not have to think about. */
    const val EXPIRY_DAYS = 14L

    /** Days after sending that a quote reminds the customer by itself (D290). */
    val REMINDER_DAYS = listOf(3, 7)

    fun defaultExpiry(nowMillis: Long): String =
        Instant.ofEpochMilli(nowMillis).plus(EXPIRY_DAYS, ChronoUnit.DAYS).toString()

    /**
     * A decision is final. Expiry cannot un-accept a quote somebody accepted,
     * nor re-open one they declined — the deadline was for ANSWERING, and it
     * has been answered.
     */
    fun isDecided(status: String): Boolean =
        status == QuoteStatus.ACCEPTED || status == QuoteStatus.DECLINED

    /**
     * What to tell somebody, which is not always what the row says.
     *
     * `draft` never expires into anything: an unsent price is not an offer, so
     * there is no deadline for a customer to miss. And an UNPARSEABLE date is
     * not an expiry — reading it as one would silently withdraw a live offer on
     * the strength of a bad string.
     */
    fun effectiveStatus(status: String, expiresAt: String?, nowMillis: Long): String {
        if (isDecided(status)) return status
        if (status == QuoteStatus.DRAFT) return QuoteStatus.DRAFT
        if (status == QuoteStatus.WITHDRAWN) return QuoteStatus.WITHDRAWN
        if (status == QuoteStatus.EXPIRED) return QuoteStatus.EXPIRED
        val expiry = parseServerTime(expiresAt)?.toEpochMilli() ?: return status
        return if (expiry <= nowMillis) QuoteStatus.EXPIRED else status
    }

    /**
     * Money asked for and not yet answered — the outstanding queue, and the
     * highest-value list in the product: an unanswered quote is revenue nobody
     * has chased.
     */
    fun isOutstanding(status: String, expiresAt: String?, nowMillis: Long): Boolean =
        when (effectiveStatus(status, expiresAt, nowMillis)) {
            QuoteStatus.SENT, QuoteStatus.VIEWED -> true
            else -> false
        }
}

/**
 * One quote, as it stands right now.
 *
 * `effective_status` IS ON THE WIRE and is deliberately not what the UI reads —
 * see the note above. [shownStatus] derives it from the timestamps that survive
 * a cache round-trip.
 */
@Serializable
data class Quote(
    val id: String,
    val conversation_id: String = "",
    val contact_id: String = "",
    /** The lowest price while they can still pick one of [options], then the one they picked (D282). */
    val amount_cents: Int = 0,
    val options: List<QuoteOption>? = null,
    val chosen_option: Int? = null,
    val currency: String = "usd",
    val description: String = "",
    val status: String = QuoteStatus.DRAFT,
    val expires_at: String? = null,
    val sent_at: String? = null,
    val viewed_at: String? = null,
    val decided_at: String? = null,
    val created_at: String? = null,
    /** #722: what this member may do to the quote now (send); null from an older API. */
    val allowed_actions: List<String>? = null,
    val failed_text: FailedText? = null,
    /** D223: when the customer was last texted a reminder. */
    val reminded_at: String? = null,
    /** D290: whether it reminds the customer by itself, and when it does next. */
    val auto_remind: Boolean = false,
    val next_reminder_at: String? = null,
    /** Who it is for. */
    val contact: QuoteContact? = null,
    /** The task an accepted quote became. */
    val task: QuoteTask? = null,
    /** Its work is done, and nobody has asked for this much of its price (D338). */
    val to_bill_cents: Int? = null,
    /** Somebody said that nothing is left to bill. */
    val settled: Boolean = false,
) {
    /** The same as a row of what customers owe, while something is left to bill. */
    val workToBill: WorkToBill?
        get() = to_bill_cents?.let { WorkToBill(id, conversation_id, it, currency, description, can_ask = true) }

    fun shownStatus(nowMillis: Long): String =
        Quotes.effectiveStatus(status, expires_at, nowMillis)

    /** When it reminds them by itself next, while they haven't answered. Until then nobody has to. */
    fun nextReminder(nowMillis: Long): Instant? =
        parseServerTime(next_reminder_at)?.takeIf {
            it.toEpochMilli() > nowMillis && failed_text == null && Quotes.isOutstanding(status, expires_at, nowMillis)
        }

    /**
     * The money THIS quote is in, not the workspace's plan currency: a quote is
     * denominated when it is written, and a workspace that later changes
     * billing currency must not restate old prices.
     */
    val money: BillingCurrency
        get() = billingCurrencyOrNull(currency) ?: BillingCurrency.USD
}

/** One of the prices a customer can pick from (D282). */
@Serializable
data class QuoteOption(val name: String, val amount_cents: Int)

@Serializable
data class QuoteContact(val name: String? = null, val phone_e164: String? = null)

/** [booked] once the work has a day, or is done. */
@Serializable
data class QuoteTask(val id: String, val booked: Boolean = false, val done: Boolean = false)

@Serializable
data class QuotePage(val data: List<Quote> = emptyList(), val total: Int? = null)

/** The create body, typed rather than a map: kotlinx cannot serialise Any. */
@Serializable
private data class CreateQuoteBody(
    val conversation_id: String? = null,
    /** Instead of a conversation: this customer's, started if they have none (D233). */
    val contact_id: String? = null,
    val amount_cents: Int,
    /** Said even when there is one price: a JSON null, where a plain one would be left out. */
    val options: JsonElement,
    val description: String,
    val expires_at: String,
    val auto_remind: Boolean,
    val replaces_quote_id: String? = null,
)

@Serializable
private data class EditQuoteBody(
    val amount_cents: Int,
    val options: JsonElement,
    val description: String,
    val expires_at: String,
    val auto_remind: Boolean,
)

private fun bodyOf(options: List<QuoteOption>?): JsonElement = options?.let { Json.encodeToJsonElement(it) } ?: JsonNull

@Serializable
private data class RemindersBody(val on: Boolean)

@Serializable
private data class SettledBody(val settled: Boolean)

@Serializable
private data class LastQuoteChoice(val auto_remind: Boolean = false)

/**
 * What `POST /v1/quotes/{id}/send` returns.
 *
 * NO TOKENS. The server composes the text and dispatches it, so the accept
 * token is the customer's to receive once in a text they already have. It used
 * to return them for whoever composed the message, and no client ever did — the
 * quote read "Waiting" and the customer received nothing.
 */
@Serializable
data class SentQuote(
    val id: String,
    /** The outbound message that carried it. */
    val message_id: String? = null,
)

class QuotesRepository(private val api: ApiClient) {

    suspend fun forConversation(companyId: String, conversationId: String): QuotePage =
        api.get(
            "/v1/quotes",
            query = mapOf("conversation_id" to conversationId),
            companyId = companyId,
        )

    /**
     * Filtered SERVER-side, and that is load-bearing rather than tidy:
     * "outstanding" folds in an expiry derived at read time, so a client
     * filtering a full list would re-implement the rule — and the list is
     * capped, so it would start silently dropping quotes on a busy workspace.
     */
    suspend fun outstanding(companyId: String): QuotePage =
        api.get(
            "/v1/quotes",
            query = mapOf("status" to "outstanding"),
            companyId = companyId,
        )

    suspend fun create(
        companyId: String,
        conversationId: String,
        amountCents: Int,
        options: List<QuoteOption>?,
        description: String,
        expiresAt: String,
        autoRemind: Boolean,
        /** The quote this one stands in for, withdrawn once this one is sent. */
        replaces: String? = null,
    ): Quote = api.post(
        "/v1/quotes",
        body = CreateQuoteBody(
            conversation_id = conversationId,
            amount_cents = amountCents,
            options = bodyOf(options),
            description = description,
            expires_at = expiresAt,
            auto_remind = autoRemind,
            replaces_quote_id = replaces,
        ),
        companyId = companyId,
    )

    /** D233: from the customer's own page. The server picks the conversation, or starts one. */
    suspend fun createForContact(
        companyId: String,
        contactId: String,
        amountCents: Int,
        options: List<QuoteOption>?,
        description: String,
        expiresAt: String,
        autoRemind: Boolean,
    ): Quote = api.post(
        "/v1/quotes",
        body = CreateQuoteBody(
            contact_id = contactId,
            amount_cents = amountCents,
            options = bodyOf(options),
            description = description,
            expires_at = expiresAt,
            auto_remind = autoRemind,
        ),
        companyId = companyId,
    )

    /** D223: text the customer again about a quote they have not answered. */
    suspend fun remind(companyId: String, quoteId: String): Quote =
        api.post("/v1/quotes/${pathSegment(quoteId)}/remind", companyId = companyId)

    /** Whether a new quote starts out reminding the customer by itself: as the last one did. */
    suspend fun lastReminded(companyId: String): Boolean =
        api.get<LastQuoteChoice>("/v1/quotes/last-choice", companyId = companyId).auto_remind

    /** Stop the reminders a quote sends by itself, or start them again. */
    suspend fun setReminders(companyId: String, quoteId: String, on: Boolean): Quote =
        api.post("/v1/quotes/${pathSegment(quoteId)}/reminders", body = RemindersBody(on), companyId = companyId)

    /** Says nothing more has to be asked for, or takes that back (D338). */
    suspend fun settle(companyId: String, quoteId: String, settled: Boolean): Quote =
        api.post("/v1/quotes/${pathSegment(quoteId)}/settled", body = SettledBody(settled), companyId = companyId)

    suspend fun send(companyId: String, quoteId: String): SentQuote =
        api.post("/v1/quotes/${pathSegment(quoteId)}/send", companyId = companyId)

    suspend fun edit(
        companyId: String,
        quoteId: String,
        amountCents: Int,
        options: List<QuoteOption>?,
        description: String,
        expiresAt: String,
        autoRemind: Boolean,
    ): Quote = api.patch(
        "/v1/quotes/${pathSegment(quoteId)}",
        body = EditQuoteBody(amountCents, bodyOf(options), description, expiresAt, autoRemind),
        companyId = companyId,
    )

    suspend fun deleteDraft(companyId: String, quoteId: String) {
        api.delete("/v1/quotes/${pathSegment(quoteId)}", companyId = companyId)
    }

    suspend fun decide(
        companyId: String,
        quoteId: String,
        action: String,
        reason: String? = null,
        /** Which of several prices they said yes to, counted from 0. */
        option: Int? = null,
    ) {
        api.post<Map<String, Boolean>, JsonObject>(
            "/v1/quotes/${pathSegment(quoteId)}/${pathSegment(action)}",
            body = buildJsonObject {
                reason?.let { put("reason", it) }
                option?.let { put("option", it) }
            },
            companyId = companyId,
        )
    }
}
