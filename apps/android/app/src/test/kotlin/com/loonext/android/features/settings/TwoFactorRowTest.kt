package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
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

    private fun open(mfa: String, first: String, passkeys: Boolean = false) {
        server.answer("GET /v1/mfa", mfa)
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = {},
        )
        compose.setContent { LoonextTheme { Column { TwoFactorRow(scope, canUsePasskeys = { passkeys }) } } }
        compose.waitUntil(20_000) {
            compose.waitForIdle()
            count(first) == 1
        }
    }

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    @Test
    fun `off, it says what it is for and offers the authenticator app`() {
        open(
            """{"enrolled":false,"factors":[]}""",
            first = "A second step after your password, so a stolen password isn't enough.",
        )
        compose.onNodeWithText("Add an authenticator app").assertExists()
        assertEquals(0, count("Use a passkey"))
        assertEquals(0, count("Turn off"))
    }

    @Test
    fun `off, a passkey comes first where one can be used`() {
        open(
            """{"enrolled":false,"factors":[]}""",
            first = "A passkey uses your face, fingerprint or screen lock.",
            passkeys = true,
        )
        val passkey = compose.onNodeWithText("Use a passkey").fetchSemanticsNode().positionInRoot
        val app = compose.onNodeWithText("Add an authenticator app").fetchSemanticsNode().positionInRoot
        assertTrue("$passkey then $app", passkey.y < app.y || (passkey.y == app.y && passkey.x < app.x))
    }

    @Test
    fun `on, the kind that is missing can be added`() {
        open(
            """{"enrolled":true,"factors":[{"id":"f1","type":"totp"}],"recovery_codes_remaining":1}""",
            first = "Add a passkey",
            passkeys = true,
        )
        compose.onNodeWithText("1 recovery code left.").assertExists()
        assertEquals(0, count("Add an authenticator app"))
    }

    @Test
    fun `on, it says which kind, how many codes are left, and asks before turning off`() {
        open(
            """{"enrolled":true,"factors":[{"id":"f1","type":"totp"}],"recovery_codes_remaining":0}""",
            first = "Authenticator app is on",
        )
        compose.onNodeWithText("No recovery codes left").assertExists()
        compose.onNodeWithText("New recovery codes").assertExists()
        assertEquals(0, count("Add an authenticator app"))

        compose.onNodeWithText("Turn off").performClick()
        compose.onNodeWithText("Turn off two-factor authentication?").assertExists()
        assertEquals(emptyList<String>(), server.sent.toList())
    }
}
