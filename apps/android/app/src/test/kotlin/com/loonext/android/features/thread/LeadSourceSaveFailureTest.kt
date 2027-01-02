package com.loonext.android.features.thread

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ConversationDetail
import com.loonext.android.core.model.ConversationDetailContact
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.Page
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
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

private const val CREATED_AT = "2026-07-08T15:00:00Z"
private const val REFUSAL = "That source is gone."
private const val NO_ACCESS = "You can't change this customer."

/** What does not save in the customer's details must say so. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class LeadSourceSaveFailureTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @get:Rule
    val sessionPreferences = SessionPreferencesRule()

    @Test
    fun `a save that fails is said beside the choices, which stay usable`() = withDetails { _ ->
        awaitText("Yard sign")
        compose.onNodeWithText("Yard sign").performScrollTo().performClick()
        awaitText(REFUSAL)
        compose.onNodeWithText("Yard sign").assertIsEnabled()
    }

    @Test
    fun `a language that does not save says so and can be picked again`() = withDetails { _ ->
        // The sources load on their own and push what is under them down, away from the press.
        awaitText("Yard sign")
        compose.onNodeWithText("Preferences").performScrollTo().performClick()
        awaitText("Français (Canada)")
        compose.onNodeWithText("Français (Canada)").performScrollTo().performClick()
        awaitText(NO_ACCESS)
        compose.onNodeWithText("Français (Canada)").assertIsEnabled()
    }

    @Test
    fun `an alert somebody else took is said in French`() = withDetails { controller ->
        controller().locale = MessageLocale.FR_CA
        controller().acknowledgeAlert("a1")
        compose.waitUntil(timeoutMillis = 30_000) { controller().notice != null }
        assertEquals("Quelqu'un d'autre s'en occupe", controller().notice?.text)
    }

    private fun withDetails(check: (controller: () -> ThreadController) -> Unit) {
        val app = ApplicationProvider.getApplicationContext<Application>()
        val contact = Contact(
            id = "ct-1",
            phone_e164 = "+14165550100",
            name = "Jake",
            created_at = CREATED_AT,
            updated_at = CREATED_AT,
        )
        val detail = ConversationDetail(
            id = "cv-1",
            company_id = "c1",
            contact_id = contact.id,
            phone_number_id = "line",
            status = "open",
            is_spam = false,
            last_message_at = CREATED_AT,
            created_at = CREATED_AT,
            updated_at = CREATED_AT,
            contact = ConversationDetailContact(
                id = contact.id,
                name = contact.name,
                phone_e164 = contact.phone_e164,
            ),
            messages = Page(data = emptyList()),
        )
        MockWebServer().use { server ->
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse =
                    when ("${request.method} ${request.url.encodedPath}") {
                        "GET /v1/conversations/cv-1" -> MockResponse(body = Json.encodeToString(detail))
                        "GET /v1/contacts/ct-1" -> MockResponse(body = Json.encodeToString(contact))
                        "GET /v1/lead-sources" ->
                            MockResponse(body = """{"data":[{"id":"s1","name":"Yard sign"}],"next_cursor":null}""")
                        "PATCH /v1/conversations/cv-1" ->
                            MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"$REFUSAL"}}""")
                        "PATCH /v1/contacts/ct-1" ->
                            MockResponse(code = 403, body = """{"error":{"code":"forbidden","message":"$NO_ACCESS"}}""")
                        "POST /v1/on-call/alerts/a1/acknowledge" -> MockResponse(body = """{"outcome":"already_acknowledged"}""")
                        else -> MockResponse(code = 404)
                    }
            }
            server.start()
            val origin = server.url("/").toString().trimEnd('/')
            val graph = AppGraph(app, origin, origin, sessionPreferences.dataStore)
            try {
                runBlocking {
                    graph.sessionStore.save(
                        Session(
                            accessToken = "test-token",
                            refreshToken = "test-refresh",
                            expiresAt = System.currentTimeMillis() / 1000 + 3600,
                            userId = "u1",
                            email = "tester@loonext.test",
                        ),
                    )
                }
                lateinit var shown: ThreadController
                compose.setContent {
                    val controller = remember {
                        ThreadController(
                            repo = MessagingRepository(graph.api),
                            meRepo = graph.meRepo,
                            appContext = app,
                            cache = graph.storeCache,
                            companyId = "c1",
                            conversationId = "cv-1",
                            meUserId = "u1",
                            scope = graph.appScope,
                            outboxCoordinator = graph.outbox,
                        )
                    }
                    shown = controller
                    LaunchedEffect(controller) { controller.start() }
                    if (controller.contact != null) {
                        MaterialTheme {
                            ContactPanelSheet(
                                graph = graph,
                                controller = controller,
                                members = emptyList(),
                                onOpenConversation = null,
                                onManageTags = {},
                                onOpenContact = null,
                                onDismiss = {},
                            )
                        }
                    }
                }
                compose.waitForIdle()
                check { shown }
            } finally {
                graph.appScope.cancel()
            }
        }
    }

    private fun awaitText(text: String) = compose.waitUntil(timeoutMillis = 30_000) {
        compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    }
}
