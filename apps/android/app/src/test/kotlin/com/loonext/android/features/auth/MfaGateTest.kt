package com.loonext.android.features.auth

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Density
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.settings.ProofPrompt
import com.loonext.android.features.settings.WindowReader
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.theme.LoonextTheme
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val PROOF = "POST /v1/mfa/proof"
private const val FACTORS = "/gotrue/auth/v1/factors"

/** The wall in a workspace that wants two-factor, for somebody who has none. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h1200dp")
class MfaGateTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var isProved = false
    private val window by lazy { WindowReader(compose) }

    /** Kept for the whole run, and the next test's app would load that company's lists. */
    @After
    fun leaveTheCompany() = runBlocking { server.graph.prefs.setActiveCompany(null) }

    private fun show() {
        runBlocking { server.graph.prefs.setActiveCompany("co_1") }
        server.answer("GET /gotrue/auth/v1/user", """{"id":"usr_1"}""")
        server.answer("POST $FACTORS", """{"id":"f1","totp":{"secret":"KEYFORTHEAPP","uri":"otpauth://totp/Loonext"}}""")
        server.writes = { route ->
            if (route == "POST /v1/company/ownership/confirm") isProved = true
            if (route != PROOF || isProved) {
                null
            } else {
                MockResponse(
                    403,
                    body = """{"error":{"code":"confirmation_code_required","message":"No.","prove":"change_second_step"}}""",
                )
            }
        }
        compose.setContent {
            LoonextTheme {
                ProofPrompt(server.graph, "usr_1") {
                    MfaGate(server.graph, enrolmentRequired = true, onSatisfied = {}, onSignOut = {})
                }
            }
        }
        compose.onNodeWithText("This workspace needs two-factor").assertExists()
        assertEquals("nothing is sent before they press", emptyList<String>(), server.sent.toList())
        compose.onNodeWithText("Set up two-factor").performClick()
        window.waitUntil("the code is asked for") { window.shows("Check your email") }
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `setting it up asks for the emailed code, and goes on by itself`() {
        show()
        window.type("123456")
        window.press("Confirm")
        waitFor("KEYFORTHEAPP")
        compose.onNodeWithText("Six-digit code").assertExists()
    }

    @Test
    fun `closing the question leaves them where they were, able to try again`() {
        show()
        window.press("Cancel")
        waitFor("Nothing changed")
        assertEquals(0, server.sent.count { it.startsWith("POST $FACTORS") })
        compose.onNodeWithText("Set up two-factor").performClick()
        window.waitUntil("the code is asked for again") { window.shows("Check your email") }
    }

    @Test
    @Config(qualifiers = "w360dp-h480dp")
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `everything can be reached on a small screen in large text`() {
        compose.setContent {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, 2f)) {
                LoonextTheme { MfaGate(server.graph, enrolmentRequired = true, onSatisfied = {}, onSignOut = {}) }
            }
        }
        for (words in listOf("Sign out", "Set up two-factor", "This workspace needs two-factor")) {
            compose.onNodeWithText(words).performScrollTo().assertIsDisplayed()
        }
    }
}
