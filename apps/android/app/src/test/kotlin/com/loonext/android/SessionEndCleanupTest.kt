package com.loonext.android

import android.app.Application
import android.app.NotificationManager
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionEnded
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.realtime.RealtimeState
import com.loonext.android.features.compose.ComposerDrafts
import com.loonext.android.features.compose.ComposerMode
import com.loonext.android.features.compose.DataStoreComposerDrafts
import com.loonext.android.features.compose.newCapture
import com.loonext.android.push.PushPrefs
import com.loonext.android.push.ensureChannels
import com.loonext.android.push.parsePush
import com.loonext.android.push.postPushNotification
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class SessionEndCleanupTest {
    @get:Rule
    val sessionPreferences = SessionPreferencesRule()

    private val app: Application = ApplicationProvider.getApplicationContext()
    private val thread = "c0000000-0000-4000-8000-000000000003"
    private lateinit var graph: AppGraph

    @Before
    fun setUp() {
        SessionEnded.reset()
        graph = AppGraph(
            app,
            supabaseUrl = "http://localhost:9",
            apiUrl = "http://localhost:9",
            sessionPreferences = sessionPreferences.dataStore,
        )
        runBlocking {
            graph.sessionStore.save(
                Session("access", "refresh", System.currentTimeMillis() / 1000 + 3600, "u1", "tester@loonext.test"),
            )
        }
    }

    @After
    fun tearDown() {
        graph.appScope.cancel()
        SessionEnded.reset()
    }

    @Test
    fun `ending the session clears drafts, notifications, the push registration and the live connection`() {
        val drafts = ComposerDrafts(app)
        val notifications = app.getSystemService(NotificationManager::class.java)
        runBlocking { drafts.saveWithMode(thread, "On my way", ComposerMode.Text) }
        val film = newCapture(app, "video.mp4")!!
        ensureChannels(app)
        postPushNotification(app, parsePush(mapOf("title" to "Dana", "body" to "Hello", "url" to "/inbox/$thread")))
        PushPrefs.saveCompanyId(app, "c1")
        graph.realtime.connect("c1", "access", emptyList(), "u1")
        assertNotNull(notifications.activeNotifications.singleOrNull())

        runBlocking { graph.sessionStore.clear() }

        waitUntil { PushPrefs.companyId(app) == null && notifications.activeNotifications.isEmpty() }
        assertEquals("", runBlocking { drafts.load(thread) })
        assertFalse("a recording stays on no signed-out phone", film.exists())
        assertEquals(RealtimeState.Disconnected, graph.realtime.state.value)
        assertNull(runBlocking { graph.sessionStore.current() })
    }

    @Test
    fun `a composer that closes after the session ended leaves no draft`() = runBlocking {
        val drafts = DataStoreComposerDrafts(app) { graph.sessionStore.current() != null }
        drafts.saveWithMode(thread, "On my way", ComposerMode.Text)
        assertEquals("On my way", drafts.load(thread))

        graph.sessionStore.clear()
        drafts.clearAll()
        drafts.saveWithMode(thread, "On my way there", ComposerMode.Text)
        drafts.save(thread, "On my way there")

        assertEquals("", drafts.load(thread))
    }

    @Test
    fun `what an interrupted sign-out left behind goes at the next start`() {
        val drafts = ComposerDrafts(app)
        runBlocking { drafts.save(thread, "On my way") }
        PushPrefs.saveCompanyId(app, "c1")

        runBlocking { graph.clearLeftoversWhenSignedOut().join() }
        assertEquals("a signed-in phone keeps its drafts", "On my way", runBlocking { drafts.load(thread) })
        assertEquals("c1", PushPrefs.companyId(app))

        SessionEnded.reset()
        runBlocking {
            graph.sessionStore.clear()
            graph.clearLeftoversWhenSignedOut().join()
        }
        assertEquals("", runBlocking { drafts.load(thread) })
        assertNull(PushPrefs.companyId(app))
    }

    private fun waitUntil(done: () -> Boolean) {
        val deadline = System.currentTimeMillis() + 10_000
        while (!done()) {
            check(System.currentTimeMillis() < deadline) { "timed out" }
            Thread.sleep(10)
        }
    }
}
