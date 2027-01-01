package com.loonext.android.features.contacts

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactFieldDef
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** What is typed about a customer while nothing gets through is never dropped without a word. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ContactEditOfflineTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val failed = "Couldn't save. Check your connection."
    private val saved = CopyOnWriteArrayList<String>()
    private val notices = CopyOnWriteArrayList<String>()
    private val isOpen = mutableStateOf(true)
    @Volatile private var gotThrough = false
    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (!gotThrough) return MockResponse(code = 503)
                saved += request.body?.utf8().orEmpty()
                return MockResponse(
                    body = """{"id":"contact","phone_e164":"+14165550100","created_at":"2026-11-18","updated_at":"2026-11-18"}""",
                )
            }
        }
        server.start()
        val url = server.url("/").toString().trimEnd('/')
        graph = AppGraph(ApplicationProvider.getApplicationContext(), supabaseUrl = url, apiUrl = url)
        runBlocking {
            graph.sessionStore.save(
                Session("test-token", "test-refresh", System.currentTimeMillis() / 1000 + 3600, "member", "tester@loonext.test"),
            )
        }
        compose.setContent {
            MaterialTheme {
                if (isOpen.value) {
                    ContactEditScreen(
                        appScope = graph.appScope,
                        mutations = ContactMutations(graph.api, url),
                        companyId = "company",
                        contact = Contact(id = "contact", phone_e164 = "+14165550100", created_at = "2026-11-18", updated_at = "2026-11-18", custom_fields = mapOf("dog" to "Rex")),
                        fields = listOf(
                            ContactFieldDef(key = "gate", label = "Gate code", kind = "text"),
                            ContactFieldDef(key = "dog", label = "Dog", kind = "text"),
                        ),
                        workspaceTags = emptyList(),
                        companyLocale = "en",
                        consent = null,
                        onSaved = {},
                        onNewTag = {},
                        onNotice = { notices += it },
                        onDone = { isOpen.value = false },
                    )
                }
            }
        }
    }

    @After
    fun tearDown() {
        graph.appScope.cancel()
        server.close()
    }

    private fun type(label: String, text: String) {
        compose.onNode(hasSetTextAction() and hasText(label)).performScrollTo().performTextReplacement(text)
    }

    private fun waitFor(condition: () -> Boolean) = compose.waitUntil(timeoutMillis = 10_000) {
        shadowOf(Looper.getMainLooper()).idle()
        condition()
    }

    @Test
    fun doneStaysWhileSomethingIsNotSaved() {
        type("Business", "Maple Property Care")
        compose.onNodeWithText("Done").performClick()
        waitFor { compose.onAllNodesWithText(failed).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText(failed).assertIsDisplayed()
        assertTrue(isOpen.value)

        gotThrough = true
        compose.onNodeWithText("Done").performClick()
        waitFor { !isOpen.value }
        assertEquals(listOf("""{"business_name":"Maple Property Care"}"""), saved.toList())
        assertTrue(notices.isEmpty())
    }

    @Test
    fun doneWaitsForAWorkspaceFieldToo() {
        type("Gate code", "0110")
        compose.onNodeWithText("Done").performClick()
        waitFor { server.requestCount > 0 && compose.onAllNodes(hasText("Done") and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        assertTrue(isOpen.value)

        gotThrough = true
        compose.onNodeWithText("Done").performClick()
        waitFor { !isOpen.value }
        // The other answer stays out of it, because a colleague may have changed it since.
        assertEquals("""{"custom_fields":{"gate":"0110"}}""", saved.last())
    }

    @Test
    fun leavingSaysWhatWasLostOnce() {
        type("Notes", "Side door")
        type("Business", "Maple Property Care")
        compose.runOnIdle { isOpen.value = false }
        waitFor { notices.isNotEmpty() }
        compose.waitForIdle()
        assertEquals(listOf(failed), notices.toList())
        assertFalse(isOpen.value)
    }
}
