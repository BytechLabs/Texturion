package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h900dp")
class CloseWorkspaceCardTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val window by lazy { WindowReader(compose) }
    private var closed = 0

    @Test
    fun `one press in the dialog closes it`() {
        ask()
        window.press("Close workspace")
        window.waitUntil("the workspace is closed") { closed == 1 }
        assertEquals(listOf("DELETE /v1/company"), server.sent.toList())
    }

    @Test
    fun `the emailed code goes with the next try`() {
        server.answers["DELETE /v1/company"] = MockResponse(
            code = 403,
            body = """{"error":{"code":"confirmation_code_required","message":"Enter the code."}}""",
        )
        ask()
        window.press("Close workspace")
        window.waitUntil("the code is asked for") { window.shows("Confirm it's you") }
        server.answers.remove("DELETE /v1/company")
        window.type("123456")
        window.press("Confirm")
        window.waitUntil("the workspace is closed") { closed == 1 }
        assertEquals(
            listOf(
                "DELETE /v1/company",
                """POST /v1/company/ownership/confirm-code {"action":"close_workspace"}""",
                """DELETE /v1/company {"confirmation_code":"123456"}""",
            ),
            server.sent.toList(),
        )
    }

    private fun ask() {
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = {},
        )
        compose.setContent {
            LoonextTheme { Column { CloseWorkspaceCard(scope, "Harbour Painting", onClosed = { closed++ }) } }
        }
        window.pressOnPage("Close this workspace")
    }
}
