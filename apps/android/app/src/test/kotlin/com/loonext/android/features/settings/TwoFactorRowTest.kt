package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class TwoFactorRowTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val messages = mutableListOf<String>()

    /** Presses the row once it says [state]. */
    private fun open(mfa: String, state: String, passkeys: Boolean = false) {
        show(mfa, state, passkeys)
        compose.onNodeWithText("Two-factor authentication").performClick()
        compose.waitForIdle()
    }

    private fun show(mfa: String, state: String, passkeys: Boolean = false) {
        server.answer("GET /v1/mfa", mfa)
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = { messages += it },
        )
        compose.setContent { LoonextTheme { Column { TwoFactorRow(scope, canUsePasskeys = { passkeys }) } } }
        compose.waitUntil(20_000) {
            compose.waitForIdle()
            count(state) == 1
        }
    }

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    @Test
    fun `it is one row until it is pressed`() {
        show("""{"enrolled":false,"factors":[]}""", state = "Off", passkeys = true)
        assertEquals(0, count("Use a passkey"))
        assertEquals(0, count("Use an authenticator app"))
    }

    @Test
    fun `off, it says what it is for and offers the authenticator app`() {
        open("""{"enrolled":false,"factors":[]}""", state = "Off")
        compose.onNodeWithText("A second step after your password, so a stolen password isn't enough.").assertExists()
        compose.onNodeWithText("Use an authenticator app").assertExists()
        assertEquals(0, count("Use a passkey"))
        assertEquals(0, count("Turn off"))
    }

    @Test
    fun `off, a passkey comes first where one can be used`() {
        open("""{"enrolled":false,"factors":[]}""", state = "Off", passkeys = true)
        compose.onNodeWithText("A passkey uses your face, fingerprint or screen lock.").assertHasClickAction()
        val passkey = compose.onNodeWithText("Use a passkey").fetchSemanticsNode().positionInRoot
        val app = compose.onNodeWithText("Use an authenticator app").fetchSemanticsNode().positionInRoot
        assertTrue("$passkey then $app", passkey.y < app.y)
    }

    @Test
    fun `on, the kind that is missing can be added`() {
        open(
            """{"enrolled":true,"factors":[{"id":"f1","type":"totp"}],"recovery_codes_remaining":1}""",
            state = "On",
            passkeys = true,
        )
        compose.onNodeWithText("Add a passkey").assertExists()
        compose.onNodeWithText("1 recovery code left.").assertExists()
        assertEquals(0, count("Add an authenticator app"))
    }

    @Test
    fun `on, it says which kind, and asks before turning off once the sheet has closed`() {
        open(
            """{"enrolled":true,"factors":[{"id":"f1","type":"totp"}],"recovery_codes_remaining":4}""",
            state = "On",
        )
        compose.onNodeWithText("Authenticator app is on").assertExists()
        compose.onNodeWithText("New recovery codes").assertExists()
        assertEquals(0, count("Add an authenticator app"))

        compose.onNodeWithText("Turn off").performClick()
        compose.onNodeWithText("Turn off two-factor authentication?").assertExists()
        assertEquals(0, count("New recovery codes"))
        assertEquals(emptyList<String>(), server.sent.toList())
    }

    @Test
    fun `with no recovery codes left the row itself says so`() {
        show(
            """{"enrolled":true,"factors":[{"id":"f1","type":"totp"}],"recovery_codes_remaining":0}""",
            state = "On",
        )
        compose.onNodeWithText("No recovery codes left").assertExists()
    }

    @Test
    fun `turning it off is one request, and a refusal stays on the question`() {
        server.answers[TURN_OFF] = MockResponse(403, body = """{"error":{"code":"forbidden","message":"Not yet."}}""")
        open(
            """{"enrolled":true,"recovery_codes_remaining":4,"factors":[{"id":"f1","type":"totp"},{"id":"f2","type":"totp"}]}""",
            state = "On",
        )
        compose.onNodeWithText("Turn off").performClick()
        compose.onNodeWithText("Turn it off").performClick()
        waitForText("Not yet.")

        server.answers[TURN_OFF] = MockResponse(204)
        compose.onNodeWithText("Turn it off").performClick()
        compose.waitUntil(20_000) { compose.waitForIdle(); server.sent.size == 2 && count("Turn it off") == 0 }
        assertEquals(listOf(TURN_OFF, TURN_OFF), server.sent.map { it.trim() })
    }

    @Test
    fun `setting one up takes proof first`() {
        server.answers[PROOF] = MockResponse(403, body = """{"error":{"code":"forbidden","message":"Not yet."}}""")
        open("""{"enrolled":false,"factors":[]}""", state = "Off")
        compose.onNodeWithText("Use an authenticator app").performClick()
        waitForText("Not yet.")
        assertEquals(listOf("$PROOF {}"), server.sent.toList())
    }

    private fun waitForText(text: String) =
        compose.waitUntil(20_000) { compose.waitForIdle(); count(text) == 1 }

    private companion object {
        const val PROOF = "POST /v1/mfa/proof"
        const val TURN_OFF = "DELETE /v1/mfa"
    }

    @Test
    fun `adding the second kind keeps the recovery codes somebody has`() {
        val factor = "/gotrue/auth/v1/factors/f2"
        server.answer("POST /v1/mfa/proof", "{}")
        server.answer("DELETE /gotrue/auth/v1/factors/unfinished", "{}")
        server.answer("POST /gotrue/auth/v1/factors", """{"id":"f2","totp":{"secret":"ABC","uri":"otpauth://x"}}""")
        server.answer("POST $factor/challenge", """{"id":"ch"}""")
        server.answer(
            "POST $factor/verify",
            """{"access_token":"token-2","refresh_token":"refresh-2","expires_in":3600,"user":{"id":"usr_1"}}""",
        )
        open(
            """{"enrolled":true,"factors":[{"id":"f1","type":"webauthn"}],"recovery_codes_remaining":4}""",
            state = "On",
        )
        compose.onNodeWithText("Add an authenticator app").performClick()

        val window = WindowReader(compose)
        window.waitUntil("the key") { window.shows("Copy key") }
        window.type("123456")
        window.press("Turn it on")
        window.waitUntil("it says both are on") { messages.isNotEmpty() }
        assertEquals(listOf("Passkey and authenticator app are on"), messages)
        assertEquals(emptyList<String>(), server.sent.filter { "recovery-codes" in it })
    }
}
