package com.loonext.android.features.inbox

import android.content.ClipboardManager
import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Me
import com.loonext.android.ui.common.previewCompany
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.HttpUrl
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class InboxLineScopeTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun clearingOptionalFiltersKeepsMessagesOnTheSelectedPhoneLine() = inbox("line-a") { requests ->
        compose.waitUntil(timeoutMillis = 5000) { requests.size >= 2 }

        compose.onNodeWithContentDescription("Remove Line filter").assertDoesNotExist()
        compose.onNodeWithText("Clear all").assertDoesNotExist()
        waitForEmptyState("Nothing waiting on you.")

        compose.onNodeWithContentDescription("Filter").performClick()
        compose.onNodeWithText("Unread only").performScrollTo().performClick()
        compose.onNodeWithText("Show conversations").performScrollTo().performClick()

        compose.onNodeWithContentDescription("Filters: 1 on").assertIsDisplayed()
        compose.onNodeWithContentDescription("Remove Unread only filter").assertIsDisplayed()
        waitForEmptyState("Nothing matches these filters.")
        compose.onNodeWithText("Clear all").performClick()

        waitForEmptyState("Nothing waiting on you.")
        compose.onNodeWithContentDescription("Filter").assertIsDisplayed()
        compose.onNodeWithText("Clear all").assertDoesNotExist()
        assertEquals(setOf("line-a"), requests.map { it.queryParameter("phone_number_id") }.toSet())
    }

    @Test
    fun aSavedViewNamesTheListOnAnyLineAndAQueueLeavesIt() = inbox(
        line = "11111111-1111-4111-8111-111111111111",
        views = """{"data":[{"id":"v1","surface":"conversations","name":"Not read yet",
            "filters":{"unread":true,"phone_number_id":"22222222-2222-4222-8222-222222222222"}}]}""",
    ) { requests ->
        compose.onNodeWithContentDescription("Inbox: Open").performClick()
        compose.waitUntil(timeoutMillis = 5000) { compose.onAllNodesWithText("Not read yet").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Save these filters").assertDoesNotExist()
        compose.onNodeWithText("Not read yet").performClick()

        compose.onNodeWithContentDescription("Inbox: Not read yet").assertIsDisplayed()
        compose.onNodeWithContentDescription("Remove Unread only filter").assertDoesNotExist()
        compose.waitUntil(timeoutMillis = 5000) { requests.any { it.queryParameter("unread") == "true" } }

        compose.onNodeWithContentDescription("Inbox: Not read yet").performClick()
        compose.onNodeWithText("Closed").performClick()
        compose.onNodeWithContentDescription("Inbox: Closed").assertIsDisplayed()
        compose.onNodeWithContentDescription("Filter").assertIsDisplayed()
        compose.waitUntil(timeoutMillis = 5000) { requests.any { it.queryParameter("status") == "closed" } }
        assertEquals(null, requests.last { it.queryParameter("status") == "closed" }.queryParameter("unread"))
    }

    @Test
    fun theOnlyNumberIsCopiedFromTheMenu() = inbox("num_1", company = previewCompany()) {
        compose.onNodeWithContentDescription("Display options: Preview").performClick()
        compose.onNodeWithText("(415) 555-0134").assertIsDisplayed()
        compose.onNodeWithText("Copy number").performClick()
        compose.runOnIdle {
            val clipboard = compose.activity.getSystemService(ClipboardManager::class.java)
            assertEquals("+14155550134", clipboard?.primaryClip?.getItemAt(0)?.text?.toString())
        }
    }

    private fun inbox(line: String, company: CompanyView? = null, views: String = """{"data":[]}""", test: (List<HttpUrl>) -> Unit) {
        val requests = CopyOnWriteArrayList<HttpUrl>()
        MockWebServer().use { server ->
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse = when (request.url.encodedPath) {
                    "/v1/conversations" -> {
                        requests.add(request.url)
                        MockResponse(body = """{"data":[]}""")
                    }
                    "/v1/members", "/v1/tags" -> MockResponse(body = """{"data":[]}""")
                    "/v1/saved-views" -> MockResponse(body = views)
                    "/v1/scheduled-messages" -> MockResponse(body = """{"scheduled_messages":[]}""")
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
                        InboxTab(
                            graph = graph,
                            companyId = "workspace",
                            me = Me(user_id = "member", display_name = "Dana", memberships = emptyList(), company = company),
                            destination = null,
                            onDestinationConsumed = {},
                            onOpenThread = { _, _, _ -> },
                            onOpenTask = {},
                            onComposeNew = {}, onOpenContact = {},
                            onOpenTeam = {},
                            phoneLineId = line,
                        )
                    }
                }
                test(requests)
            } finally {
                graph.appScope.cancel()
            }
        }
    }

    private fun waitForEmptyState(text: String) {
        compose.waitUntil(timeoutMillis = 5000) {
            compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText(text).assertIsDisplayed()
    }
}
