package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

private const val PURGE = "DELETE /v1/trash/call/k1"
private const val SEND_CODE = "POST /v1/company/ownership/confirm-code"
private const val RECOVER = "POST /v1/mfa/recover"
private const val CONFIRM = "POST /v1/company/ownership/confirm"

/** A delete the server wants proved first, from the Trash. Every other delete goes the same way. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h1200dp")
class ProofPromptTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    /** Codes the server still wants, first to last. */
    private val wanted = ArrayDeque(listOf("confirmation_code_required"))
    private var unlocked by mutableStateOf(true)
    private val window by lazy { WindowReader(compose) }

    @Before
    fun trash() {
        server.answer(
            "GET /v1/trash",
            """{"data":[{"id":"k1","kind":"call","deleted_at":"2026-07-01T09:00:00Z",
                "purge_after":"${Instant.now().plus(Duration.ofDays(9))}",
                "call":{"contact_name":"Dana Whitcomb"}}],"next_cursor":null}""",
        )
        server.writes = { route ->
            when (route) {
                PURGE -> wanted.firstOrNull()?.let {
                    MockResponse(403, body = """{"error":{"code":"$it","message":"This needs a code.","prove":"delete_records"}}""")
                }
                CONFIRM ->
                    if (server.sent.last().contains("123456")) {
                        wanted.removeFirst()
                        null
                    } else {
                        MockResponse(403, body = """{"error":{"code":"confirmation_code_required","message":"No."}}""")
                    }
                else -> null
            }
        }
        compose.setContent {
            LoonextTheme {
                if (unlocked) {
                    ProofPrompt(server.graph, "usr_1") { TrashScreen(server.graph, "co_1", "usr_1") }
                }
            }
        }
        waitFor("Dana Whitcomb")
        press("Dana Whitcomb")
        press("Delete forever")
        waitFor("Delete this forever?")
        window.press("Delete forever")
        window.waitUntil("the code is asked for") { window.shows("Check your email") }
    }

    private fun count(text: String) =
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().size

    private fun waitFor(text: String) = compose.waitUntil(30_000) { compose.waitForIdle(); count(text) > 0 }

    private fun press(text: String) {
        compose.onNode(hasText(text) and hasClickAction()).performClick()
        compose.waitForIdle()
    }

    private fun enter(code: String) {
        window.type(code)
        window.press("Delete")
    }

    private fun sent(route: String) = server.sent.count { it.startsWith("$route ") || it == route }

    private fun openDialogs() = ShadowDialog.getShownDialogs().count { it.isShowing }

    @Test
    fun `the code is asked for once, and the same delete then goes through`() {
        assertEquals("the first question steps aside", 1, openDialogs())
        window.waitUntil("the email") { sent(SEND_CODE) == 1 }
        enter("123456")
        waitFor("Deleted forever")
        assertEquals(2, sent(PURGE))
        assertEquals(1, sent(CONFIRM))
        assertEquals(0, count("Dana Whitcomb"))
        assertEquals(0, openDialogs())
    }

    @Test
    fun `a wrong code stays, and says so`() {
        enter("000000")
        window.waitUntil("the refusal") { window.shows("That code didn't work", partly = true) }
        assertEquals(1, sent(PURGE))
        assertFalse("the wrong digits are gone", window.canPress("Delete"))
        window.type("1")
        assertFalse("the next code isn't wrong yet", window.shows("That code didn't work", partly = true))
        enter("123456")
        waitFor("Deleted forever")
    }

    @Test
    fun `a new code is sent once, and the button says so`() {
        window.waitUntil("the email") { sent(SEND_CODE) == 1 }
        window.press("Send a new code")
        window.waitUntil("it says so") { window.shows("New code sent") }
        assertFalse(window.canPress("New code sent"))
        assertEquals(2, sent(SEND_CODE))
    }

    @Test
    fun `closing the question deletes nothing and says why`() {
        window.press("Cancel")
        waitFor("Nothing changed. The code wasn't entered.")
        assertEquals(1, sent(PURGE))
        assertEquals(1, count("Delete this forever?"))
    }

    @Test
    fun `reading the email while the app locks loses nothing`() {
        window.waitUntil("the email") { sent(SEND_CODE) == 1 }
        unlocked = false
        window.waitUntil("the app is locked") { openDialogs() == 0 }
        unlocked = true
        window.waitUntil("the question is back") { openDialogs() == 1 && window.shows("Check your email") }
        enter("123456")
        window.waitUntil("the delete goes out again") { sent(PURGE) == 2 }
        assertEquals("one email", 1, sent(SEND_CODE))
    }

    @Test
    fun `nobody is asked while nothing can ask`() {
        window.press("Cancel")
        waitFor("Nothing changed")
        unlocked = false
        compose.waitForIdle()
        val refused = runBlocking {
            runCatching { server.graph.api.delete("/v1/trash/call/k1", companyId = "co_1") }
        }
        assertEquals("This needs a code.", refused.exceptionOrNull()?.message)
    }

    @Test
    fun `the question names the address, and an authenticator has a way round`() {
        window.waitUntil("the address") { window.shows("To confirm it's you, enter the code we sent to jordan@example.com.") }
        assertFalse(window.shows("I don't have my authenticator"))
        window.press("Cancel")

        wanted.addFirst("mfa_reprove_required")
        val accepted = MockResponse(body = """{"removed_factors":1,"recovery_codes_remaining":9}""")
        val before = server.writes
        server.writes = { route ->
            when {
                route != RECOVER -> before(route)
                "ABCD-EFGH" in server.sent.last() -> accepted.also { wanted.removeFirst() }
                else -> MockResponse(403, body = """{"error":{"code":"forbidden","message":"No."}}""")
            }
        }
        window.waitUntil("the question again") { window.shows("Delete this forever?") }
        window.press("Delete forever")
        window.waitUntil("the authenticator") { window.shows("Open your authenticator app", partly = true) }
        window.press("I don't have my authenticator")
        window.waitUntil("the recovery code") { window.shows("Use a recovery code") }
        window.press("I have my authenticator")
        window.waitUntil("the authenticator") { window.shows("Open your authenticator app", partly = true) }
        window.press("I don't have my authenticator")
        window.waitUntil("the recovery code") { window.shows("Use a recovery code") }

        val twoFactor = server.graph.storeCache.flowOf<MfaState>(CacheKeys.mfa("usr_1"))
        twoFactor.value = MfaState(factors = listOf(MfaFactor("f1")), enrolled = true)
        window.type("WRONG-CODE")
        window.press("Use this code")
        window.waitUntil("the refusal") { window.shows("That code is not valid.") }
        window.type("ABCD-EFGH")
        window.press("Use this code")
        window.waitUntil("the emailed code") { window.shows("enter the code we sent to", partly = true) }
        assertEquals("the account page says so at once", MfaState(), twoFactor.value)
        enter("123456")
        waitFor("Deleted forever")
    }
}
