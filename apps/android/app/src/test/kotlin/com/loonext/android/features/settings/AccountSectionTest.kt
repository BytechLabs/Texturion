package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class AccountSectionTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val window by lazy { WindowReader(compose) }
    private var said = ""
    private var reloads = 0
    private var signedOut = 0
    private val opened = mutableListOf<Pair<SettingsSection, String>>()

    @Before
    fun setUp() {
        server.answer("GET /v1/calendar/feed", """{"active":false}""")
        server.answer("GET /v1/mfa", """{"enrolled":false,"factors":[]}""")
    }

    @After
    fun tearDown() = runBlocking {
        server.graph.prefs.setUiLocale(null)
        server.graph.prefs.setTheme("system")
    }

    private fun open(
        role: String = MemberRole.MEMBER,
        hasPassword: Boolean = true,
        linkedAccounts: List<String> = emptyList(),
        owns: List<String> = emptyList(),
    ) {
        val here = previewMe().memberships.single().copy(role = role)
        val elsewhere = owns.mapIndexed { at, name ->
            here.copy(company_id = "co_${at + 2}", name = name, role = MemberRole.OWNER)
        }
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe().copy(
                memberships = listOf(here) + elsewhere,
                has_password = hasPassword,
                linked_accounts = linkedAccounts,
            ),
            role = role,
            reloadMe = { reloads++ },
            showMessage = { said = it },
        )
        compose.setContent {
            LoonextTheme {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    AccountSection(
                        scope,
                        workspaceName = "Northside Plumbing",
                        onSignOut = { signedOut++ },
                        onOpenSetting = { section, anchor -> opened += section to anchor },
                    )
                }
            }
        }
        waitFor("the two-factor row") { count("Two-factor authentication") == 1 && count("Off") > 0 }
    }

    private fun waitFor(what: String, isTrue: () -> Boolean) {
        compose.waitUntil(what, 20_000) {
            compose.waitForIdle()
            isTrue()
        }
    }

    private fun count(text: String, substring: Boolean = false) =
        compose.onAllNodesWithText(text, substring = substring).fetchSemanticsNodes().size

    private fun buttons(spoken: String) =
        compose.onAllNodesWithContentDescription(spoken).fetchSemanticsNodes().size

    private fun press(text: String) = compose.onNodeWithText(text).performScrollTo().performClick()

    private fun openForm(row: String, titled: String) {
        press(row)
        window.waitUntil("the form") { window.shows(titled) }
    }

    private fun nameField() = compose.onNode(hasSetTextAction() and hasText("Name"))

    private fun field(label: String) = compose.onNodeWithContentDescription(label)

    @Test
    fun `a name is saved with a button that shows only once it changes`() {
        server.answer("PATCH /v1/me", """{"display_name":"Jo Lee","locale":null}""")
        open()
        assertEquals(0, count("Save"))

        nameField().performTextReplacement("   ")
        assertEquals(0, count("Save"))
        compose.onNodeWithText("1 to 80 characters.").assertExists()

        nameField().performTextReplacement(" Jo Lee ")
        press("Save")
        waitFor("the save") { reloads == 1 && count("Save") == 0 }
        assertEquals(listOf("""PATCH /v1/me {"display_name":"Jo Lee"}"""), server.sent.toList())
        assertEquals("Name saved.", said)
    }

    @Test
    fun `a language is sent, then shown as the chosen one`() {
        open()
        press("Same as this phone")
        press("Français (Canada)")
        waitFor("the language") { count("Français (Canada)") == 1 && count("Same as this phone") == 0 }
        assertEquals(listOf("""PATCH /v1/me {"locale":"fr-CA"}"""), server.sent.toList())
        assertEquals(MessageLocale.FR_CA, runBlocking { server.graph.prefs.uiLocale.first() })
    }

    @Test
    @Config(qualifiers = "w320dp-h800dp")
    fun `in large text the theme is a list, so no choice is cut off`() {
        RuntimeEnvironment.setFontScale(2f)
        try {
            open()
            field("Theme: System").performScrollTo().performClick()
            compose.onNodeWithText("Dark").performClick()
            waitFor("the chosen theme") { buttons("Theme: Dark") == 1 }
        } finally {
            RuntimeEnvironment.setFontScale(1f)
        }
    }

    @Test
    fun `a language that did not save says so and changes nothing`() {
        server.refusal = MockResponse(code = 500, body = "{}")
        open()
        press("Same as this phone")
        press("Français (Canada)")
        waitFor("the failure") { count("Couldn't save your language. Try again.") == 1 }
        compose.onNodeWithText("Same as this phone").assertExists()
        assertEquals(null, runBlocking { server.graph.prefs.uiLocale.first() })
    }

    @Test
    fun `after a new email is sent the row says both addresses must confirm`() {
        open()
        compose.onNodeWithText("jordan@example.com").assertExists()
        openForm("Email", titled = "Change email")
        window.type("jo@example.com")
        window.press("Change email")
        waitFor("the sentence") { count("Check both inboxes.", substring = true) == 1 }
        assertEquals(0, count("Change email"))
    }

    @Test
    fun `an address Apple made can't be changed here`() {
        runBlocking {
            server.graph.sessionStore.save(
                Session("t", "r", System.currentTimeMillis() / 1000 + 3600, "usr_1", "x7@privaterelay.appleid.com"),
            )
        }
        open(linkedAccounts = listOf("apple"))
        waitFor("the note") { count("Apple made this address", substring = true) == 1 }
        compose.onNodeWithText("Email").assertHasNoClickAction()
    }

    @Test
    fun `somebody who only signs in with Google can add a password`() {
        open(hasPassword = false, linkedAccounts = listOf("google"))
        compose.onNodeWithText("You sign in with Google.", substring = true).assertExists()
        openForm("Password", titled = "Add a password")
        window.type("ladder-paint-9")
        window.press("Add a password")
        window.waitUntil("the save") { reloads == 1 }
        assertEquals(listOf("""PUT /gotrue/auth/v1/user {"password":"ladder-paint-9"}"""), server.sent.toList())
        assertEquals("Password set.", said)
        waitFor("the dialog to close") { count("Add a password") == 0 }
    }

    private fun refuseChange(code: String) {
        server.answers["PUT /gotrue/auth/v1/user"] =
            MockResponse(code = 422, body = """{"error_code":"$code","msg":"Refused"}""")
    }

    private fun changePassword(to: String) {
        openForm("Password", titled = "Change password")
        window.type(to)
        window.press("Change password")
    }

    @Test
    fun `an older session is asked for an emailed code, and can have another`() {
        val codeField = "Code from the email"
        server.answer("GET /gotrue/auth/v1/reauthenticate", "{}")
        open()
        refuseChange("reauthentication_needed")
        changePassword("ladder-paint-9")
        window.waitUntil("the code") { window.shows("we emailed you a one-time code", partly = true) }
        assertFalse(window.canPress("Change password"))

        refuseChange("reauthentication_not_valid")
        window.type("11111111", codeField)
        window.press("Change password")
        window.waitUntil("the refusal") { window.shows("That code isn't right or has expired", partly = true) }
        window.press("Send a new code")
        window.waitUntil("a second code") {
            server.asked.count { it == "GET /gotrue/auth/v1/reauthenticate" } == 2 &&
                !window.shows("isn't right", partly = true)
        }

        server.answer("PUT /gotrue/auth/v1/user", "{}")
        window.type("12345678", codeField)
        window.press("Change password")
        window.waitUntil("the save") { reloads == 1 }
        assertEquals(
            """PUT /gotrue/auth/v1/user {"password":"ladder-paint-9","nonce":"12345678"}""",
            server.sent.last(),
        )
    }

    @Test
    fun `a password known from a leak is refused in plain words`() {
        open()
        refuseChange("weak_password")
        changePassword("password123")
        window.waitUntil("the reason") { window.shows("has leaked online", partly = true) }
    }

    @Test
    fun `somebody with a password is told the other ways in`() {
        open(linkedAccounts = listOf("google", "apple"))
        compose.onNodeWithText("You can also sign in with Google or Apple.").assertExists()
    }

    @Test
    fun `a member can sign out of this phone or leave`() {
        open()
        compose.onNodeWithText("Leave workspace").performScrollTo().assertIsDisplayed()
        press("Sign out")
        assertEquals(1, signedOut)
        compose.onNodeWithText("Signing out…").assertExists()
    }

    @Test
    fun `an owner who presses Delete account is told what comes first, with the way there`() {
        open(role = MemberRole.OWNER, owns = listOf("Harbour Painting"))
        assertEquals(0, count("Leave workspace"))
        assertEquals(0, count("Change owner"))
        val why = "You own Northside Plumbing and Harbour Painting. " +
            "To delete your account, first give them to a teammate or close them."

        press("Delete account")
        waitFor("the reason") { count(why) == 1 }
        compose.onNodeWithText("Change owner").performClick()
        waitFor("the sheet to close") { count(why) == 0 }

        press("Delete account")
        waitFor("the reason") { count(why) == 1 }
        compose.onNodeWithText("Close workspace").performClick()
        assertEquals(
            listOf(SettingsSection.Team to "ownership", SettingsSection.Workspace to "close-workspace"),
            opened,
        )
    }

    @Test
    fun `an owner of another workspace is told, without the way to this one`() {
        open(owns = listOf("Harbour Painting"))
        press("Delete account")
        waitFor("the reason") { count("You own Harbour Painting.", substring = true) == 1 }
        assertEquals(0, count("Change owner"))
        assertEquals(0, count("Close workspace"))
    }
}
