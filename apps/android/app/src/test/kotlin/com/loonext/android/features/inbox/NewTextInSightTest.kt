package com.loonext.android.features.inbox

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.lifecycle.Lifecycle
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.shell.MainShell
import com.loonext.android.features.shell.ShellCounts
import com.loonext.android.features.shell.ShellTab
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Duration
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowSystemClock

/** A text that arrives while the inbox is open is seen without scrolling up to it. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h844dp-xhdpi")
class NewTextInSightTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val people = listOf(
        "Ana Castillo", "Ben Osei", "Dana Whitcomb", "Eli Park", "Grace Lin", "Hugo Marsh",
        "Ines Duarte", "Jo Kaplan", "Lena Fox", "Marcus Bell", "Nora Quinn", "Priya Nair",
    )

    private fun inbox(names: List<String>, unread: String? = null) = server.answer(
        OPEN_TEXTS,
        names.joinToString(",", """{"data":[""", """],"next_cursor":null}""") { name ->
            val id = name.hashCode()
            val said = if (name == unread) "Water is coming through the ceiling" else "Can you come by Tuesday?"
            """{"id":"c$id","company_id":"co_1","contact_id":"p$id","phone_number_id":"n1","status":"open","is_spam":false,
                "last_message_at":"2026-07-15T12:00:00Z","created_at":"2026-06-02T12:00:00Z","updated_at":"2026-07-15T12:00:00Z",
                "contact":{"id":"p$id","name":"$name","phone_e164":"+14155550110"},"tags":[],"unread":${name == unread},
                "last_message":{"id":"m$id","direction":"inbound","body":"$said","created_at":"2026-07-15T12:00:00Z","has_attachments":false}}"""
        },
    )

    @Test
    fun `a new text shows at the top of the inbox`() {
        inbox(people)
        compose.setContent {
            LoonextTheme {
                MainShell(
                    counts = ShellCounts(), unreadNotifications = 0, tab = ShellTab.Inbox, onTabChange = {}, onCompose = {},
                    onOpenAccountSheet = {},
                ) { shown, modifier ->
                    if (shown == ShellTab.Inbox) {
                        InboxTab(
                            graph = server.graph, companyId = "co_1", me = previewMe(), destination = null,
                            onDestinationConsumed = {}, onOpenThread = { _, _, _ -> }, onOpenTask = {}, onComposeNew = {}, onOpenContact = {},
                            onOpenTeam = {}, modifier = modifier,
                        )
                    }
                }
            }
        }
        compose.waitUntilAtLeastOneExists(hasText("Ana Castillo"), 10_000)
        val asked = server.asked.count { it == OPEN_TEXTS }

        inbox(listOf("Zoe Blake") + people, unread = "Zoe Blake")
        compose.activityRule.scenario.moveToState(Lifecycle.State.STARTED)
        ShadowSystemClock.advanceBy(Duration.ofSeconds(31))
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        compose.waitUntil(10_000) { server.asked.count { it == OPEN_TEXTS } > asked }
        compose.waitUntilAtLeastOneExists(hasText("Zoe Blake"), 10_000)
        compose.keepPicture("a new text in the inbox")
        compose.onNodeWithText("Zoe Blake").assertIsDisplayed()
        compose.onNodeWithText("Ana Castillo").assertIsDisplayed()
    }

    private companion object {
        const val OPEN_TEXTS = "GET /v1/conversations?status=open&pinned=exclude&limit=25"
    }
}
