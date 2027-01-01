package com.loonext.android.features.auth

import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.AnnotatedString
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

private const val SAVE = "PUT /gotrue/auth/v1/user"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class NewPasswordScreenTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var done = false

    private fun show() = compose.setContent {
        LoonextTheme { NewPasswordScreen(server.graph, onDone = { done = true }, onSignOut = {}) }
    }

    private fun type(password: String) = compose
        .onNode(hasContentDescription("New password") and hasSetTextAction())
        .performSemanticsAction(SemanticsActions.SetText) { it(AnnotatedString(password)) }

    private fun refuse(status: Int, code: String) {
        server.answers[SAVE] = MockResponse(code = status, body = """{"error_code":"$code","msg":"No."}""")
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `saves the password and goes on into the app`() {
        server.answer(SAVE, "{}")
        show()
        compose.onNodeWithText("Save password").assertIsNotEnabled()
        type("a-long-password")
        compose.onNodeWithText("Save password").performClick()
        compose.waitUntil(10_000) { compose.waitForIdle(); done }
        assertEquals(listOf("""$SAVE {"password":"a-long-password"}"""), server.sent.toList())
    }

    @Test
    fun `the password they already had is theirs to keep`() {
        refuse(422, "same_password")
        show()
        type("a-long-password")
        compose.onNodeWithText("Save password").performClick()
        compose.waitUntil(10_000) { compose.waitForIdle(); done }
    }

    @Test
    fun `asks for the authenticator again when it was too long ago`() {
        refuse(403, "mfa_reprove_required")
        server.answer("GET /v1/mfa", """{"enrolled":true,"factors":[{"id":"f1","type":"totp"}]}""")
        show()
        type("a-long-password")
        compose.onNodeWithText("Save password").performClick()
        waitFor("Enter your code")
        assertFalse(done)
    }

    @Test
    fun `asks for the authenticator when the change needs it`() {
        refuse(401, "insufficient_aal")
        server.answer("GET /v1/mfa", """{"enrolled":true,"factors":[{"id":"f1","type":"totp"}]}""")
        show()
        type("a-long-password")
        compose.onNodeWithText("Save password").performClick()
        waitFor("Enter your code")
        assertFalse(done)
    }

    @Test
    fun `says where the password can still be changed when it took too long`() {
        refuse(400, "reauthentication_needed")
        show()
        type("a-long-password")
        compose.onNodeWithText("Save password").performClick()
        waitFor("That took over an hour. You can still change your password in Settings.")
        assertFalse(done)
    }

    @Test
    fun `a password that is too easy can be tried again`() {
        refuse(422, "weak_password")
        show()
        type("a-long-password")
        compose.onNodeWithText("Save password").performClick()
        waitFor("Choose another password: this one has leaked online.")
        waitFor("Save password")
        assertFalse(done)
    }
}
