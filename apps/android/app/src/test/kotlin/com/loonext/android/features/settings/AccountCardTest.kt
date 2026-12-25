package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class AccountCardTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var said = ""
    private var reloads = 0

    private fun scope(hasPassword: Boolean = true, linkedAccounts: List<String> = emptyList()) = SettingsScope(
        graph = server.graph,
        repo = SettingsRepository(server.graph.api),
        companyId = "co_1",
        me = previewMe().copy(has_password = hasPassword, linked_accounts = linkedAccounts),
        role = "owner",
        reloadMe = { reloads++ },
        showMessage = { said = it },
    )

    private fun showAccount(scope: SettingsScope) = compose.setContent {
        LoonextTheme {
            Column { AccountCard(scope, SettingsAuthClient(server.graph.http, server.url, "key")) }
        }
    }

    private fun count(text: String) =
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().size

    @Test
    fun `somebody who only signs in with Google can set a first password`() {
        showAccount(scope(hasPassword = false, linkedAccounts = listOf("google")))
        compose.onNodeWithText("You sign in with Google. A password gives you another way in.").assertIsDisplayed()
        compose.onNodeWithText("Set a password").performClick()
        compose.onNode(hasSetTextAction()).performTextReplacement("ladder-paint-9")
        compose.onNodeWithText("Save password").performClick()
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            reloads == 1
        }
        assertEquals(listOf("""PUT /auth/v1/user {"password":"ladder-paint-9"}"""), server.sent.toList())
        assertEquals("Password set.", said)
    }

    private fun refuseChange(code: String) {
        server.answers["PUT /auth/v1/user"] = MockResponse(code = 422, body = """{"error_code":"$code","msg":"Refused"}""")
    }

    private fun save() = compose.onNodeWithText("Save password").performClick()

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        count(text) == 1
    }

    @Test
    fun `an older session is asked for an emailed code, and can have another`() {
        server.answer("GET /auth/v1/reauthenticate", "{}")
        showAccount(scope())
        compose.onNodeWithText("Change password").performClick()
        compose.onNode(hasSetTextAction()).performTextReplacement("ladder-paint-9")
        refuseChange("reauthentication_needed")
        save()
        waitFor("Code from the email")

        refuseChange("reauthentication_not_valid")
        compose.onNode(hasSetTextAction() and hasText("Code from the email")).performTextReplacement("11111111")
        save()
        waitFor("That code isn't right or has expired.")
        compose.onNodeWithText("Send a new code").performClick()
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            server.asked.count { it == "GET /auth/v1/reauthenticate" } == 2 && count("isn't right") == 0
        }

        server.answer("PUT /auth/v1/user", "{}")
        compose.onNode(hasSetTextAction() and hasText("Code from the email")).performTextReplacement("12345678")
        save()
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            reloads == 1
        }
        assertEquals("""PUT /auth/v1/user {"password":"ladder-paint-9","nonce":"12345678"}""", server.sent.last())
    }

    @Test
    fun `a password known from a leak is refused in plain words`() {
        showAccount(scope())
        compose.onNodeWithText("Change password").performClick()
        compose.onNode(hasSetTextAction()).performTextReplacement("password123")
        refuseChange("weak_password")
        save()
        waitFor("That password is easy to guess or has leaked online.")
    }

    @Test
    fun `somebody with both is told the other way in`() {
        showAccount(scope(linkedAccounts = listOf("google", "apple")))
        compose.onNodeWithText("Change password").assertIsDisplayed()
        compose.onNodeWithText("You can also sign in with Google or Apple.").assertIsDisplayed()
    }

    @Test
    fun `accounts are not mentioned to somebody who has none`() {
        showAccount(scope())
        compose.onNodeWithText("Change password").assertIsDisplayed()
        assertEquals(0, count("sign in with"))
    }

    @Test
    fun `an address Apple made can't be changed here`() {
        runBlocking {
            server.graph.sessionStore.save(
                Session("t", "r", System.currentTimeMillis() / 1000 + 3600, "usr_1", "x7@privaterelay.appleid.com"),
            )
        }
        showAccount(scope(linkedAccounts = listOf("apple")))
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            count("Apple made this address") == 1
        }
        assertEquals(0, count("Change email"))
    }

    @Test
    fun `saving a name says so and puts the button away`() {
        server.answer("PATCH /v1/me", """{"display_name":"Jo Lee","locale":null}""")
        val scope = scope()
        compose.setContent { LoonextTheme { Column { DisplayNameCard(scope) } } }
        compose.onNode(hasSetTextAction()).performTextReplacement("Jo Lee")
        compose.onNodeWithText("Save").performClick()
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            reloads == 1 && count("Save") == 0
        }
        assertEquals(listOf("""PATCH /v1/me {"display_name":"Jo Lee"}"""), server.sent.toList())
        assertEquals("Name saved.", said)
    }
}
