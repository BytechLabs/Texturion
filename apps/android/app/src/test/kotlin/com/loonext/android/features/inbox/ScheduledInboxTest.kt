package com.loonext.android.features.inbox

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.features.shell.ConversationsHeader
import com.loonext.android.features.shell.ShellTab
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ScheduledInboxTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun openingScheduledReloadsTheSelectedLineAndCancelReturnsToTheFrenchEmptyState() {
        val body = "Follow up about the kitchen sink"
        val queued = AtomicReference("""{"scheduled_messages":[]}""")
        val requestedLines = CopyOnWriteArrayList<String>()

        MockWebServer().use { server ->
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse = when (request.url.encodedPath) {
                    "/v1/scheduled-messages" -> {
                        val response = queued.get()
                        requestedLines.add(request.url.queryParameter("phone_number_id").orEmpty())
                        MockResponse(body = response)
                    }
                    "/v1/scheduled-messages/scheduled" -> {
                        check(request.method == "DELETE")
                        queued.set("""{"scheduled_messages":[]}""")
                        MockResponse(code = 204)
                    }
                    "/v1/conversations", "/v1/members", "/v1/tags" -> MockResponse(body = """{"data":[]}""")
                    else -> MockResponse(code = 404)
                }
            }
            server.start()
            val origin = server.url("/").toString().trimEnd('/')
            val graph = AppGraph(ApplicationProvider.getApplicationContext(), supabaseUrl = origin, apiUrl = origin)
            try {
                runBlocking {
                    graph.sessionStore.save(
                        Session(
                            accessToken = "test-token",
                            refreshToken = "test-refresh",
                            expiresAt = System.currentTimeMillis() / 1000 + 3600,
                            userId = "member",
                            email = "tester@loonext.test",
                        ),
                    )
                }
                compose.setContent {
                    MaterialTheme {
                        CompositionLocalProvider(LocalAppLocale provides MessageLocale.FR_CA) {
                            var tab by remember { mutableStateOf(ShellTab.Inbox) }
                            var scheduledOpen by remember { mutableStateOf(false) }
                            Column {
                                ConversationsHeader(
                                    emptyList(), null, {}, tab, { tab = it },
                                    scheduledOpen = scheduledOpen,
                                    onOpenScheduled = { scheduledOpen = true },
                                )
                                InboxTab(
                                    graph = graph,
                                    companyId = "workspace",
                                    me = Me(user_id = "member", display_name = "Dana", memberships = emptyList()),
                                    destination = null,
                                    onDestinationConsumed = {},
                                    onOpenThread = { _, _, _ -> },
                                    onOpenTask = {},
                                    onComposeNew = {}, onOpenContact = {},
                                    onOpenTeam = {},
                                    phoneLineId = "line-a",
                                    scheduledOpen = scheduledOpen,
                                    onCloseScheduled = { scheduledOpen = false },
                                )
                            }
                        }
                    }
                }
                compose.waitUntil(timeoutMillis = 5000) { requestedLines.isNotEmpty() }
                val readsBeforeOpen = requestedLines.size
                queued.set(
                    """
                    {"scheduled_messages":[{
                      "id":"scheduled",
                      "conversation_id":"thread",
                      "body":"$body",
                      "send_at":"2030-12-01T16:00:00Z",
                      "clock_timezone":"America/Toronto",
                      "status":"pending"
                    }]}
                    """.trimIndent(),
                )

                compose.onNodeWithText("Programmés").performClick()

                compose.waitUntil(timeoutMillis = 5000) {
                    compose.onAllNodesWithText(body).fetchSemanticsNodes().isNotEmpty()
                }
                assertEquals(List(readsBeforeOpen + 1) { "line-a" }, requestedLines.toList())

                compose.onNodeWithText(body).performTouchInput { longClick() }
                compose.onNodeWithText("Annuler le texto planifié").performClick()
                compose.waitUntil(timeoutMillis = 5000) {
                    compose.onAllNodesWithText(
                        "Rien n'est en attente d'envoi. Tout ce que vous programmez apparaît ici.",
                    ).fetchSemanticsNodes().isNotEmpty()
                }
                // The row goes before the server answers; this note comes after.
                compose.waitUntil(timeoutMillis = 5000) {
                    compose.onAllNodesWithText("Annulé. Ce texto ne partira pas.").fetchSemanticsNodes().isNotEmpty()
                }
                assertEquals("""{"scheduled_messages":[]}""", queued.get())
            } finally {
                graph.appScope.cancel()
            }
        }
    }
}
