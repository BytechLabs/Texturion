package com.loonext.android.features.payments

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.features.foryou.MoneyOwedPanel
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.features.thread.MoneyLines
import com.loonext.android.features.thread.PaymentPrefill
import com.loonext.android.features.thread.threadPayments
import com.loonext.android.features.quotes.QuotesRepository
import com.loonext.android.ui.common.Saves
import com.loonext.android.ui.common.showUndo
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.time.Instant
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Who owes money, and money that didn't come through the link (D259). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class MoneyOwedTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun wire(
        id: String = "r1",
        status: String = "requested",
        actions: String = """"mark_paid","remind","cancel"""",
        extra: String = "",
    ) = """{"id":"$id","conversation_id":"c1","contact_id":"p1","amount_cents":45000,"currency":"cad",
        "description":"Water heater","status":"$status","created_at":"2026-07-01T12:00:00Z","allowed_actions":[$actions]$extra}"""

    private fun host(dark: Boolean = false, locale: String = "en", fontScale: Float = 1f, content: @Composable (Actions) -> Unit) =
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                CompositionLocalProvider(
                    LocalAppLocale provides locale,
                    LocalDensity provides Density(LocalDensity.current.density, fontScale),
                ) {
                    val bar = remember { SnackbarHostState() }
                    val scope = rememberCoroutineScope()
                    Surface(color = MaterialTheme.colorScheme.background) {
                        Column(Modifier.fillMaxSize().padding(12.dp)) {
                            content(
                                Actions(
                                    notice = { scope.launch { bar.showSnackbar(it) } },
                                    undoable = { said, undo -> scope.launch { bar.showUndo(said, "Undo") { undo() } } },
                                ),
                            )
                            SnackbarHost(bar)
                        }
                    }
                }
            }
        }

    private class Actions(val notice: (String) -> Unit, val undoable: (String, () -> Unit) -> Unit)

    private fun thread(
        ready: Boolean,
        rows: String = "",
        canAct: Boolean = true,
        formOpen: Boolean = false,
        dark: Boolean = false,
        locale: String = "en",
        fontScale: Float = 1f,
    ) {
        server.answer(
            "GET /v1/payments/account",
            if (ready) """{"connected":true,"readiness":"ready","currency":"cad","charges_enabled":true}""" else """{"connected":false,"readiness":"not_connected"}""",
        )
        server.answer("GET /v1/conversations/c1/payment-requests", """{"payment_requests":[$rows]}""")
        host(dark, locale, fontScale) { actions ->
            var open by remember { mutableStateOf(formOpen) }
            val part = threadPayments(
                graph = server.graph,
                companyId = "co_1",
                conversationId = "c1",
                businessName = "Example Plumbing",
                messageLocale = locale,
                country = "CA",
                canAct = canAct,
                isOwner = true,
                onNotice = actions.notice,
                onUndoable = actions.undoable,
                onSent = {},
                formOpen = open,
                onCloseForm = { open = false },
            )
            if (!part.formOpen) MoneyLines(part.lines)
            part.panel()
        }
    }

    private val asked = mutableListOf<String>()

    /** Finished work nobody asked the money for (D338). */
    private fun finished(canAsk: Boolean = true) =
        """{"quote_id":"q1","conversation_id":"c3","amount_cents":120000,"currency":"cad","description":"Replace the panel",
            "can_ask":$canAsk,"contact":{"name":"Rita Long","phone_e164":"+14155550166"}}"""

    private fun panel(dark: Boolean = false, locale: String = "en", fontScale: Float = 1f, toBill: String = "", canText: Boolean = true, asked: String = "") {
        val who = ""","contact":{"name":"Maria Alvarez","phone_e164":"+14155550177"}"""
        val reminded = ""","contact":{"name":null,"phone_e164":"+14155550133"},"reminded_at":"2026-07-14T12:00:00Z""""
        val owed = kotlinx.serialization.json.Json { ignoreUnknownKeys = true }.decodeFromString<MoneyOwed>(
            """{"data":[${wire(extra = who)},${wire("r2", "expired", """"mark_paid"""", reminded)}$asked],
               "total":2,"totals":[{"currency":"cad","amount_cents":90000}],"to_bill":[$toBill]}""",
        )
        host(dark, locale, fontScale) { actions ->
            val changer = remember {
                PaymentChanger(
                    PaymentsRepository(server.graph.api), QuotesRepository(server.graph.api), "co_1", Saves(server.graph), locale,
                    actions.notice, actions.undoable, {}, null,
                )
            }
            MoneyOwedPanel(owed, changer, onOpenConversation = {}, onAsk = { conversation: String, about: PaymentPrefill -> this.asked += "$conversation ${about.quoteId}" }.takeIf { canText })
        }
    }

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    private fun shows(text: String) =
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()

    private fun press(text: String) = compose.onNode(hasText(text) and hasClickAction()).performClick()

    private fun type(field: String, value: String) =
        compose.onNode(hasText(field) and hasSetTextAction()).performTextReplacement(value)

    @Test
    fun `cash is written down where the job was agreed, and nothing is texted`() {
        thread(ready = true, formOpen = true)
        waitUntil { shows("Ask for payment") }
        type("Amount in CAD", "450")
        press("Already paid")
        press("Cash")
        waitUntil { server.sent.isNotEmpty() }
        val sent = server.sent.single()
        assertTrue(sent, sent.startsWith("POST /v1/conversations/c1/payments {"))
        assertTrue(sent, """"amount_cents":45000,"description":"Deposit","paid_by":"cash"""" in sent)
        waitUntil { !shows("Ask for") }
    }

    @Test
    fun `a business without cards can note what somebody still owes`() {
        thread(ready = false, formOpen = true)
        waitUntil { shows("Save as owed") }
        type("Amount in CAD", "80")
        assertFalse(shows("They will receive"))
        press("Save as owed")
        waitUntil { server.sent.isNotEmpty() }
        val sent = server.sent.single()
        assertTrue(sent, """"amount_cents":8000,"description":"Work done"""" in sent)
        assertFalse(sent, "paid_by" in sent)
    }

    @Test
    fun `marking something paid can be taken back`() {
        thread(ready = true, rows = wire())
        waitUntil { shows("owed") }
        press("Water heater")
        press("Paid by cheque")
        waitUntil { shows("Undo") }
        press("Undo")
        waitUntil { server.sent.size == 2 }
        assertEquals(
            listOf("""POST /v1/payment-requests/r1/paid {"paid_by":"cheque"}""", "POST /v1/payment-requests/r1/unpaid {}"),
            server.sent.map { it.trim() },
        )
    }

    @Test
    fun `an old debt stays, and somebody who only watches is offered nothing`() {
        thread(ready = true, rows = wire(status = "expired", actions = """"mark_paid""""), canAct = false)
        waitUntil { shows("Water heater") }
        assertFalse(shows("Mark paid"))
    }

    @Test
    fun `the list adds it up and reminds from the row`() {
        panel()
        assertTrue(shows("$900"))
        assertTrue(shows("Overdue, reminded"))
        press("Maria Alvarez")
        press("Send a reminder")
        waitUntil { server.sent.isNotEmpty() }
        assertEquals("POST /v1/payment-requests/r1/remind {}", server.sent.single().trim())
    }

    @Test
    fun `finished work nobody asked the money for stands first, and is asked for, paid or left from its row`() {
        panel(toBill = finished())
        assertTrue("it counts as well", shows("$2,100"))
        assertTrue(shows("To bill"))
        val top = { name: String -> compose.onNodeWithText(name).fetchSemanticsNode().boundsInRoot.top }
        assertTrue(top("Rita Long") < top("Maria Alvarez"))
        press("Rita Long")
        shoot("to-bill-menu")
        press("Ask for payment")
        assertEquals(listOf("c3 q1"), asked)
        press("Rita Long")
        press("Paid in cash")
        waitUntil { server.sent.isNotEmpty() }
        val sent = server.sent.single()
        assertTrue(sent, sent.startsWith("POST /v1/conversations/c3/payments {"))
        assertTrue(sent, """"amount_cents":120000,"description":"Replace the panel","quote_id":"q1","paid_by":"cash"""" in sent)
        waitUntil { shows("Undo") }
    }

    @Test
    fun `work billed another way is left alone, and that can be taken back`() {
        panel(toBill = finished())
        press("Rita Long")
        press("Nothing left to bill")
        waitUntil { shows("Undo") }
        press("Undo")
        waitUntil { server.sent.size == 2 }
        assertEquals(
            listOf("""POST /v1/quotes/q1/settled {"settled":true}""", """POST /v1/quotes/q1/settled {"settled":false}"""),
            server.sent.map { it.trim() },
        )
    }

    @Test
    fun `somebody who can't ask only sees it`() {
        panel(toBill = finished(canAsk = false), canText = false)
        press("Rita Long")
        assertFalse(shows("Ask for payment"))
        assertFalse(shows("Nothing left to bill"))
    }

    @Test
    fun `picture of the list`() {
        val today = wire("r3", extra = ""","contact":{"name":"Omar Haddad","phone_e164":"+14155550147"}""").replace("2026-07-01T12:00:00Z", "${Instant.now()}")
        panel(toBill = finished(), asked = ",$today")
        assertTrue(shows("Waiting"))
        shoot("owed-list")
    }

    @Test
    @Config(qualifiers = "w320dp-h700dp-xhdpi")
    fun `picture of the list in French, dark, small and large`() {
        panel(toBill = finished(), dark = true, locale = "fr-CA", fontScale = 1.5f)
        shoot("owed-list-fr")
    }

    private fun shoot(name: String) {
        compose.waitForIdle()
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }
}
