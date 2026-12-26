package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h900dp")
class DeleteAccountRowTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val window by lazy { WindowReader(compose) }
    private var deleted = 0

    @Test
    fun `one dialog says what happens and deletes once the word is typed`() {
        ask(openTasks = 2)
        for (line in listOf(
            "Delete your account?",
            "You're signed out everywhere and can't sign back in.",
            "Your open tasks and conversations go back to your team.",
            "We email you a confirmation first.",
        )) assertTrue(line, window.shows(line))

        assertFalse(window.canPress("Delete account"))
        window.type("remove")
        assertFalse(window.canPress("Delete account"))
        window.type(" Delete ")
        assertTrue(window.canPress("Delete account"))

        window.press("Delete account")
        window.waitUntil("the account is deleted") { deleted == 1 }
        assertEquals(listOf("DELETE /v1/account"), server.sent.toList())
    }

    @Test
    fun `open work is not mentioned to somebody who has none`() {
        ask(openTasks = 0)
        window.waitUntil("the server's answer") { !window.shows("Your open tasks and conversations go back to your team.") }
        assertTrue(window.shows("We email you a confirmation first."))
    }

    @Test
    fun `the word to type is in the reader's language`() {
        ask(openTasks = 0, locale = MessageLocale.FR_CA, button = "Supprimer le compte")
        assertTrue(window.shows("Tapez supprimer pour confirmer", partly = true))
        window.type("delete")
        assertFalse(window.canPress("Supprimer le compte"))
        window.type("Supprimer")
        window.press("Supprimer le compte")
        window.waitUntil("the account is deleted") { deleted == 1 }
    }

    @Test
    fun `a failure is said in the dialog, which stays open`() {
        server.answers["DELETE /v1/account"] = MockResponse(
            code = 409,
            body = """{"error":{"code":"conflict","message":"Try again in a minute."}}""",
        )
        ask(openTasks = 0)
        window.type("delete")
        window.press("Delete account")
        window.waitUntil("the failure") { window.shows("Try again in a minute.", partly = true) }
        assertTrue(window.canPress("Delete account"))
        assertEquals(0, deleted)
    }

    private fun ask(openTasks: Int, locale: String = MessageLocale.EN, button: String = "Delete account") {
        server.answer(
            "GET /v1/account/deletion-preview",
            """{"blocked_by":null,"memberships":1,"open_conversations":0,"open_tasks":$openTasks}""",
        )
        val me = previewMe()
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = me.copy(memberships = me.memberships.map { it.copy(role = MemberRole.MEMBER) }),
            role = MemberRole.MEMBER,
            showMessage = {},
        )
        compose.setContent {
            CompositionLocalProvider(LocalAppLocale provides locale) {
                LoonextTheme { Column { DeleteAccountRow(scope, { deleted++ }, { _, _ -> }) } }
            }
        }
        window.pressOnPage(button)
    }
}
