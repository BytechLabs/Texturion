package com.loonext.android.features.notifications

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.settings.SettingsScope
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h1200dp")
class NotificationPrefsCardsTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `the switch brings notifications back from Never`() {
        server.answer("GET /v1/notification-prefs", """{"email_enabled":true,"push_enabled":false}""")
        server.answer("PUT /v1/notification-prefs", """{"email_enabled":true,"push_enabled":true}""")
        server.answer("GET /v1/on-call", """{"data":[]}""")
        val scope = SettingsScope(
            server.graph, SettingsRepository(server.graph.api), "co_1", previewMe(), "owner", showMessage = {},
        )
        compose.setContent {
            LoonextTheme { Column(Modifier.verticalScroll(rememberScrollState())) { NotificationPrefsCards(scope) } }
        }
        waitFor("Never")
        val thisPhone = isToggleable() and hasText("Notifications on this phone")
        compose.onNode(thisPhone).assertIsOff()
        compose.onNode(thisPhone).performClick()

        waitFor("Straight away")
        compose.onAllNodesWithText("Never").assertCountEquals(0)
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.isNotEmpty() }
        assertTrue(server.sent.single(), server.sent.single().contains(""""push_enabled":true"""))
    }
}
