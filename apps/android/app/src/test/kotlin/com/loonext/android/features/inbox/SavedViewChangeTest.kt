package com.loonext.android.features.inbox

import android.app.Application
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.features.thread.MessagingRepository
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** A change to a saved view that doesn't go through says why. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class SavedViewChangeTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    private fun inbox(locale: String = "en") = server.graph.let { graph ->
        InboxController(MessagingRepository(graph.api), graph.storeCache, "co_1", "usr_1", graph.appScope, locale, null)
    }

    private fun waitFor(condition: () -> Boolean) {
        val end = System.currentTimeMillis() + 10_000
        while (!condition()) {
            check(System.currentTimeMillis() < end) { "Nothing happened." }
            ShadowLooper.idleMainLooper()
            Thread.sleep(10)
        }
    }

    @Test
    fun `renaming, sharing, deleting and picking the default all say why`() {
        val refused = "Views are full."
        server.refusal = MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"$refused"}}""")
        val changes = listOf<InboxController.() -> Unit>(
            { renameView("v1", "Today") },
            { shareView("v1", true) },
            { deleteView("v1") },
            { setDefaultView("v1") },
        )
        for (change in changes) {
            val inbox = inbox()
            inbox.change()
            waitFor { inbox.notice != null }
            assertEquals(refused, inbox.notice?.text)
            assertNull(inbox.defaultViewId)
        }
    }

    @Test
    fun `saving what is shown says why in the reader's language`() {
        server.refusal = MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"Views are full."}}""")
        for ((locale, reason) in listOf("en" to "Views are full.", "fr-CA" to AppStrings.translate("fr-CA", "apiErrors.conflict"))) {
            var said: String? = null
            inbox(locale).saveCurrentView("Today", shared = false) { said = it }
            waitFor { said != null }
            assertEquals(reason, said)
        }
    }

    @Test
    fun `the default changes once it is saved`() {
        server.answer("PUT /v1/saved-views/default", """{"surface":"conversations","view_id":"v1"}""")
        val inbox = inbox()
        inbox.setDefaultView("v1")
        waitFor { inbox.defaultViewId == "v1" }
        assertTrue(server.sent.single().contains("v1"))
        assertNull(inbox.notice)
    }
}
