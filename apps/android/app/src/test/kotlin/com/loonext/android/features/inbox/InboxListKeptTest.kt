package com.loonext.android.features.inbox

import android.app.Application
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.LoadState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** The inbox is as it was left, and never shows a list with a hole in it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class InboxListKeptTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    private fun inbox() = server.graph.let { graph ->
        InboxController(MessagingRepository(graph.api), graph.storeCache, "co_1", "usr_1", graph.appScope, "en", null)
    }

    private fun waitFor(condition: () -> Boolean) {
        val end = System.currentTimeMillis() + 10_000
        while (!condition()) {
            check(System.currentTimeMillis() < end) { "Nothing happened." }
            ShadowLooper.idleMainLooper()
            Thread.sleep(10)
        }
    }

    private fun page(minutes: IntRange, next: String?) = minutes.reversed().joinToString(
        prefix = """{"data":[""",
        postfix = """],"next_cursor":${next?.let { "\"$it\"" }}}""",
    ) { minute ->
        val at = "2026-08-03T10:${minute.toString().padStart(2, '0')}:00Z"
        """{"id":"c$minute","company_id":"co_1","contact_id":"p1","phone_number_id":"n1","status":"open","is_spam":false,
           "last_message_at":"$at","created_at":"$at","updated_at":"$at","contact":{"id":"p1","phone_e164":"+16135550100"}}"""
    }

    private fun answer(body: String) = server.answer("GET /v1/conversations", body)

    @Test
    fun `starts again from the newest when more is new than one page holds`() {
        answer(page(1..3, next = "older"))
        val inbox = inbox()
        inbox.reload(showLoading = true)
        waitFor { inbox.state is LoadState.Ready }

        answer(page(20..22, next = "between"))
        inbox.scheduleRealtimeRefresh()
        waitFor { inbox.rows.first().id == "c22" }

        assertEquals(listOf("c22", "c21", "c20"), inbox.rows.map { it.id })
        assertEquals("between", inbox.cursor)
    }

    @Test
    fun `keeps the pages it has when the newest one reaches them`() {
        answer(page(1..3, next = "older"))
        val inbox = inbox()
        inbox.reload(showLoading = true)
        waitFor { inbox.state is LoadState.Ready }

        answer(page(3..5, next = "between"))
        inbox.scheduleRealtimeRefresh()
        waitFor { inbox.rows.first().id == "c5" }

        assertEquals(listOf("c5", "c4", "c3", "c2", "c1"), inbox.rows.map { it.id })
        assertEquals("older", inbox.cursor)
    }

    @Test
    fun `what was picked goes with the list it was picked in`() {
        answer(page(1..3, next = null))
        val inbox = inbox()
        inbox.reload(showLoading = true)
        waitFor { inbox.state is LoadState.Ready }

        inbox.selectAllMatchingFilter()
        inbox.toggleUnread()

        assertTrue(inbox.selection.isEmpty())
    }

    @Test
    fun `another tab leaves the filters and the search as they were`() {
        val keeper = InboxKeeper()
        val inbox = keeper.controller(of = "co_1") { inbox() }
        inbox.toggleUnread()
        inbox.query = "faucet"

        inbox.leave()

        val back = keeper.controller(of = "co_1") { inbox() }
        assertSame(inbox, back)
        assertTrue(back.unreadOnly)
        assertEquals("faucet", back.query)
        assertTrue(keeper.controller(of = "co_2") { inbox() } !== inbox)
    }
}
