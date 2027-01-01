package com.loonext.android.features.thread

import com.loonext.android.core.model.ConversationEvent
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.formatMoney
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Test

/** D223: what happened to a quote reads the same here as on the website and the iPhone. */
class QuoteTimelineTest {
    private val heater = buildJsonObject {
        put("quote_id", "q1")
        put("amount_cents", 48_000)
        put("currency", "usd")
        put("description", "Replace the water heater")
    }

    private val agreed = "${formatMoney(48_000, BillingCurrency.USD)}, Replace the water heater"

    private fun line(type: String, by: String? = null, payload: JsonObject = heater) = eventLine(
        ConversationEvent("e1", "c1", by, type, payload, "2026-12-24T12:00:00Z"),
        memberNames = mapOf("u1" to "Dana"),
        contactName = "Maria",
    )

    @Test
    fun `says who did it, for how much and for what`() {
        assertEquals("Dana sent a quote: $agreed", line("quote_sent", "u1"))
        assertEquals("Dana withdrew the quote: $agreed", line("quote_withdrawn", "u1"))
    }

    @Test
    fun `tells the customer's answer from one somebody here wrote down`() {
        assertEquals("They said yes to the quote: $agreed", line("quote_accepted"))
        assertEquals("Dana noted that they said yes: $agreed", line("quote_accepted", "u1"))
        assertEquals("They said no to the quote: $agreed", line("quote_declined"))
        assertEquals("Dana noted that they said no: $agreed", line("quote_declined", "u1"))
    }

    @Test
    fun `says how far several prices went`() {
        val several = JsonObject(heater + ("highest_cents" to JsonPrimitive(395_000)))
        assertEquals("They said no to the quote: \$480 to \$3,950, Replace the water heater", line("quote_declined", payload = several))
    }

    @Test
    fun `stands alone when the row carries no figure`() {
        val bare = buildJsonObject { put("quote_id", "q1") }
        assertEquals("Dana reopened the quote", line("quote_acceptance_reverted", "u1", bare))
        assertEquals("They said yes to the quote", line("quote_accepted", payload = bare))
    }
}
