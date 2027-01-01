package com.loonext.android.features.thread

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Description
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.model.FailedText
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.quotes.Quote
import com.loonext.android.features.quotes.QuoteContact
import com.loonext.android.features.quotes.QuoteOption
import com.loonext.android.features.quotes.QuoteStatus
import com.loonext.android.features.quotes.QuoteTask
import com.loonext.android.features.quotes.price
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Instant
import java.time.ZoneId
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** D223: a quote says what to do next with it, from the day it goes out to the day it is paid. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class QuoteRowTest {
    @get:Rule
    val compose = createComposeRule()

    private val now = System.currentTimeMillis()
    private val pressed = mutableListOf<String>()

    private fun quote(
        status: String,
        actions: List<String> = emptyList(),
        task: QuoteTask? = null,
        remindedAt: String? = null,
    ) = Quote(
        id = "q1",
        conversation_id = "c1",
        contact_id = "p1",
        amount_cents = 48_000,
        currency = "usd",
        description = "Replace the water heater",
        status = status,
        expires_at = Instant.ofEpochMilli(now + 86_400_000).toString(),
        allowed_actions = actions,
        reminded_at = remindedAt,
        contact = QuoteContact("Maria Alvarez", "+14155550123"),
        task = task,
    )

    @Composable
    private fun lineOf(quote: Quote, canAct: Boolean = true, canCharge: Boolean = false) = quoteLine(
        quote = quote,
        now = now,
        canAct = canAct,
        sending = false,
        onSend = { pressed += "send" },
        onSendAgain = { pressed += "again $it" },
        onRemind = { pressed += "remind" },
        onStopReminders = { pressed += "stop" },
        onRevise = { pressed += "revise" },
        onBook = { pressed += "book $it" },
        onAskForPayment = if (canCharge) ({ pressed += "pay" }) else null,
        onPaid = { way -> pressed += "paid $way" },
        onSettle = { pressed += "settle" },
        onUnsettle = { pressed += "unsettle" },
        onSaidYes = { pressed += "yes" },
        onDecision = { pressed += it.name },
        onEdit = {},
        onDelete = {},
    )

    private fun show(quote: Quote, canAct: Boolean = true, canCharge: Boolean = false) =
        compose.setContent { LoonextTheme { MoneyLines(listOf(lineOf(quote, canAct, canCharge))) } }

    private fun more() = compose.onNodeWithText("$480", substring = true).performClick()

    @Test
    fun `three lines show, and each opens what can be done with it`() {
        compose.setContent {
            LoonextTheme {
                MoneyLines(
                    listOf("Fourth" to 4, "First" to 1, "Third" to 3, "Second" to 2).map { (title, rank) ->
                        MoneyLine(
                            title, rank, Icons.Outlined.Description, title = title, detail = "",
                            main = NextStep("Go", listOf(LineAction("Go with $title") { pressed += title })),
                        )
                    },
                )
            }
        }
        compose.onNodeWithText("Fourth").assertDoesNotExist()
        compose.onNodeWithText("1 more").performClick()
        compose.onNodeWithText("Fourth").performClick()
        compose.onNodeWithText("Go with Fourth").performClick()
        compose.onNodeWithText("Go").assertDoesNotExist()
        assertEquals(listOf("Fourth"), pressed)
    }

    @Test
    fun `an open quote can be followed up and changed by pressing it`() {
        show(quote(QuoteStatus.SENT, listOf("remind", "revise", "accept", "withdraw", "decline")))
        compose.onNodeWithText("Send a reminder").assertDoesNotExist()
        more()
        compose.onNodeWithText("Send a reminder").performClick()
        more()
        compose.onNodeWithText("Change").performClick()
        more()
        compose.onNodeWithText("They said yes").performClick()
        more()
        compose.onNodeWithText("Withdraw").performClick()
        assertEquals(listOf("remind", "revise", "yes", "Withdraw"), pressed)
    }

    @Test
    fun `a quote that reminds them by itself says when, and can be stopped`() {
        // Two days on is never today, so the day is said.
        val next = Instant.ofEpochMilli(now + 2 * 86_400_000L)
        val day = TimestampFormat.shortWeekday(next.atZone(ZoneId.systemDefault()).toLocalDate(), "en")
        show(quote(QuoteStatus.SENT, listOf("remind", "revise")).copy(next_reminder_at = next.toString()))
        compose.onNodeWithText("Not opened yet, reminder $day", substring = true).assertExists()
        more()
        compose.onNodeWithText("Send a reminder").assertExists()
        compose.onNodeWithText("Stop reminders").performClick()
        assertEquals(listOf("stop"), pressed)
    }

    @Test
    fun `a yes offers the booking beside it, and the payment in its menu`() {
        show(quote(QuoteStatus.ACCEPTED, task = QuoteTask("t1")), canCharge = true)
        compose.onNodeWithText("Said yes to", substring = true).assertExists()
        more()
        compose.onNodeWithText("Ask for payment").performClick()
        compose.onNodeWithText("Book the work").performClick()
        assertEquals(listOf("pay", "book t1"), pressed)
    }

    private val finished = quote(QuoteStatus.ACCEPTED, listOf("undo_acceptance"), QuoteTask("t1", booked = true, done = true)).copy(to_bill_cents = 30_000)

    @Test
    fun `finished work asks for what is left of its price, or is let go`() {
        show(finished, canCharge = true)
        compose.onNodeWithText("Said yes to", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Booked", substring = true).assertDoesNotExist()
        compose.onNodeWithText("$300", substring = true).performClick()
        compose.onNodeWithText("Nothing left to bill").performClick()
        compose.onNodeWithText("$300", substring = true).performClick()
        compose.onNodeWithText("Paid in cash").performClick()
        compose.onNodeWithText("$300", substring = true).performClick()
        compose.onNodeWithText("Ask for payment").performClick()
        assertEquals(listOf("settle", "paid cash", "pay"), pressed)
    }

    @Test
    fun `work whose money was asked for has one line, its request`() {
        assertFalse(isWorthShowing(finished.copy(to_bill_cents = null), now))
        assertTrue(isWorthShowing(finished.copy(to_bill_cents = null, settled = true), now))
        assertTrue(isWorthShowing(finished, now))
    }

    @Test
    fun `work somebody said was settled keeps saying so`() {
        show(finished.copy(to_bill_cents = null, settled = true, allowed_actions = listOf("undo_acceptance")))
        compose.onNodeWithText("$480, nothing left to bill").assertExists()
        compose.onNodeWithText("Said yes", substring = true).assertDoesNotExist()
        more()
        // "Undo their yes" beside the way back would be pressed for it.
        compose.onNodeWithText("Undo their yes").assertDoesNotExist()
        compose.onNodeWithText("Still to bill").performClick()
        assertEquals(listOf("unsettle"), pressed)
    }

    @Test
    fun `finished work stays in sight until its money was asked for`() {
        val old = finished.copy(
            allowed_actions = emptyList(),
            decided_at = Instant.ofEpochMilli(now - 30 * 86_400_000L).toString(),
            expires_at = Instant.ofEpochMilli(now - 20 * 86_400_000L).toString(),
        )
        assertTrue(isWorthShowing(old, now))
        assertFalse(isWorthShowing(old.copy(to_bill_cents = null), now))
    }

    @Test
    fun `how a quote ended is in its title`() {
        val ended = listOf(QuoteStatus.DECLINED, QuoteStatus.WITHDRAWN, QuoteStatus.EXPIRED)
        compose.setContent { LoonextTheme { MoneyLines(ended.map { lineOf(quote(it, listOf("revise")).copy(id = it)) }) } }
        for (title in listOf("Said no to $480", "Quote for $480, withdrawn", "Quote for $480, expired")) {
            compose.onNodeWithText(title).assertExists()
        }
        compose.onNodeWithText("Said no to $480").performClick()
        compose.onNodeWithText("Quote again").performClick()
        assertEquals(listOf("revise"), pressed)
    }

    private val heaters = listOf(QuoteOption("Repair the one you have", 48_000), QuoteOption("New heater", 395_000))

    @Test
    fun `several prices are said from the lowest to the highest until one is picked`() {
        val open = quote(QuoteStatus.SENT).copy(options = heaters)
        compose.setContent {
            LoonextTheme {
                MoneyLines(
                    listOf(
                        lineOf(open),
                        lineOf(open.copy(id = "q2", status = QuoteStatus.DECLINED)),
                        lineOf(open.copy(id = "q3", status = QuoteStatus.ACCEPTED, chosen_option = 0)),
                    ),
                )
            }
        }
        for (title in listOf("Quote for $480 to $3,950", "Said no to every price", "Said yes to $480")) {
            compose.onNodeWithText(title).assertExists()
        }
        assertEquals("480\u00A0$ à 3\u00A0950\u00A0$", open.price("fr-CA"))
    }

    @Test
    fun `the menu starts with the prices, and opens for them alone`() {
        show(quote(QuoteStatus.SENT, listOf("accept")).copy(options = heaters), canAct = false)
        more()
        compose.onNode(hasText("Repair the one you have") and hasText("$480")).assertExists().assertHasNoClickAction()
        compose.onNode(hasText("New heater") and hasText("$3,950")).assertExists()
        compose.onNodeWithText("They said yes").assertDoesNotExist()
    }

    @Test
    fun `once one is picked the others are not in the menu`() {
        show(quote(QuoteStatus.ACCEPTED, listOf("revise")).copy(options = heaters, chosen_option = 0))
        more()
        compose.onNodeWithText("Quote again").assertExists()
        compose.onNodeWithText("New heater").assertDoesNotExist()
    }

    @Test
    fun `an answer from before there were several prices still reads`() {
        val old = Json.decodeFromString<Quote>("""{"id":"q1","amount_cents":48000,"currency":"usd"}""")
        assertNull(old.options)
        assertEquals("$480", old.price("en"))
    }

    @Test
    fun `they can still say yes once the price ran out`() {
        show(quote(QuoteStatus.EXPIRED, listOf("revise", "accept")))
        more()
        compose.onNodeWithText("Quote again").assertExists()
        compose.onNodeWithText("They said yes").performClick()
        assertEquals(listOf("yes"), pressed)
    }

    @Test
    fun `a yes to a price that ran out can be undone from its menu`() {
        val yesterday = Instant.ofEpochMilli(now - 86_400_000).toString()
        show(quote(QuoteStatus.ACCEPTED, listOf("undo_acceptance")).copy(expires_at = yesterday))
        more()
        compose.onNodeWithText("Undo their yes").performClick()
        assertEquals(listOf("Undo"), pressed)
    }

    @Test
    fun `one whose text never arrived says so, and offers nothing else that sends`() {
        val lost = quote(QuoteStatus.DRAFT, listOf("send", "revise"))
        show(lost.copy(failed_text = FailedText("m1", send_again = true)))
        compose.onNodeWithText("Quote for $480, not\u00A0delivered").assertExists()
        more()
        compose.onNodeWithText("Send $480").assertDoesNotExist()
        compose.onNodeWithText("Send again").performClick()
        assertEquals(listOf("again m1"), pressed)
    }

    @Test
    fun `a reminder that never arrived says so`() {
        val lost = FailedText("m1", send_again = true, reminder = true)
        show(quote(QuoteStatus.VIEWED, listOf("remind", "accept")).copy(failed_text = lost))
        compose.onNodeWithText("Quote for $480, reminder not\u00A0delivered").assertExists()
        more()
        compose.onNodeWithText("Send a reminder").assertDoesNotExist()
        compose.onNodeWithText("They said yes").assertExists()
        compose.onNodeWithText("Send again").performClick()
        assertEquals(listOf("again m1"), pressed)
    }

    @Test
    fun `nothing is offered to somebody who only watches`() {
        show(quote(QuoteStatus.ACCEPTED, listOf("revise"), QuoteTask("t1")), canAct = false, canCharge = true)
        compose.onNodeWithText("Book the work").assertDoesNotExist()
        compose.onNodeWithText("Ask for payment").assertDoesNotExist()
        compose.onNodeWithText("Quote again").assertDoesNotExist()
    }

    @Test
    fun `a yes stays in sight until its work has a day`() {
        val waiting = quote(QuoteStatus.ACCEPTED, task = QuoteTask("t1"))
        assertTrue(isWorthShowing(waiting, now))
        assertFalse(isWorthShowing(waiting.copy(task = QuoteTask("t1", booked = true)), now))
    }

    @Test
    fun `an amount goes back into the field the way somebody types it`() {
        assertEquals("450", typedAmount(45_000))
        assertEquals("450.05", typedAmount(45_005))
    }
}
