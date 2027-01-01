package com.loonext.android.features.calls

import android.Manifest
import android.app.Application
import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.features.tasks.TaskNoticeHost
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import mockwebserver3.MockResponse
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
import org.robolectric.annotation.GraphicsMode

/** What somebody can do about a call from the call's own page. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class CallDetailTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val opened = mutableListOf<String>()

    /** The phone is made once per app, and an earlier test's talks to a server that has gone. */
    @Before
    fun freshPhone() {
        SoftphoneManager::class.java.getDeclaredField("instance").apply { isAccessible = true }.set(null, null)
    }

    private fun show(
        vararg fields: String,
        role: String = "owner",
        dark: Boolean = false,
        locale: String = "en",
        fontScale: Float = 1f,
        waitFor: String = "(415) 555-0177",
    ) {
        val all = listOf(
            """"id":"k1","call_session_id":"s1","caller_e164":"+14155550177","direction":"inbound"""",
            """"outcome":"missed","ended_reason":"no_answer_in_time","started_at":"2026-07-15T11:05:00Z"""",
        ) + fields
        server.answer("GET /v1/calls/s1", all.joinToString(",", "{", "}"))
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                CompositionLocalProvider(
                    LocalAppLocale provides locale,
                    LocalDensity provides Density(LocalDensity.current.density, fontScale),
                ) {
                    Surface(color = MaterialTheme.colorScheme.background) {
                        Column(Modifier.fillMaxSize()) {
                            CallDetailScreen(
                                graph = server.graph,
                                companyId = "co_1",
                                me = previewMe().let { me -> me.copy(memberships = me.memberships.map { it.copy(role = role) }) },
                                sessionId = "s1",
                                modifier = Modifier.weight(1f),
                                onOpenConversation = { opened += "conversation $it" },
                                onComposeTo = { opened += "text $it" },
                                onOpenContact = { opened += "contact $it" },
                                onDeleted = { opened += "closed" },
                            )
                            TaskNoticeHost(server.graph, "co_1", onOpenTask = {})
                        }
                    }
                }
            }
        }
        waitForText(waitFor)
        waitUntil { server.asked.any { it.startsWith("GET /v1/blocked-senders") } }
    }

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    private fun waitForText(text: String) = waitUntil { shows(text) }

    private fun shows(text: String) =
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()

    private fun press(text: String) = compose.onNode(hasText(text) and hasClickAction()).performClick()

    private fun openMenu(name: String = "(415) 555-0177") =
        compose.onNodeWithContentDescription("More actions for $name").performClick()

    private fun answerBlockList(vararg numbers: String) = server.answer(
        "GET /v1/blocked-senders",
        numbers.joinToString(",", """{"data":[""", """],"next_cursor":null}""") { """{"id":"b1","phone_e164":"$it"}""" },
    )

    @Test
    fun `a number nobody saved can be texted from its call`() {
        show()
        assertTrue(shows("Call back"))
        assertFalse(shows("Voicemail"))
        openMenu()
        assertTrue(shows("Add contact"))
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        press("Text")
        assertEquals(listOf("text +14155550177"), opened)
    }

    @Test
    fun `a saved caller opens their conversation and their contact`() {
        show(""""conversation_id":"c1","contact_id":"p1","contact_name":"Dana Whitcomb"""", waitFor = "Dana Whitcomb")
        press("Text")
        press("Dana Whitcomb")
        assertEquals(listOf("conversation c1", "contact p1"), opened)
        assertFalse(shows("Add contact"))
    }

    @Test
    fun `calling back rings the number`() {
        shadowOf(ApplicationProvider.getApplicationContext<Application>())
            .grantPermissions(Manifest.permission.RECORD_AUDIO)
        show()
        press("Call back")
        waitUntil { server.sent.any { it.startsWith("POST /v1/calls") && "+14155550177" in it } }
    }

    @Test
    fun `blocking a caller asks first, then says so`() {
        server.answer("POST /v1/blocked-senders", """{"id":"b1","phone_e164":"+14155550177"}""")
        show()
        openMenu()
        press("Block number")
        assertTrue(server.sent.isEmpty())
        press("Block")
        waitForText("Number blocked")
        assertTrue(server.sent.single().startsWith("POST /v1/blocked-senders"))
        openMenu()
        assertTrue(shows("Unblock number"))
    }

    @Test
    fun `a blocked caller is let through again at once`() {
        answerBlockList("+14155550177")
        show()
        waitForText("Blocked")
        openMenu()
        waitForText("Unblock number")
        press("Unblock number")
        waitForText("Number unblocked")
        assertFalse(shows("Blocked"))
        assertEquals("DELETE /v1/blocked-senders/b1", server.sent.single())
    }

    @Test
    fun `a block that fails says so`() {
        server.refusal = MockResponse(code = 500, body = """{"error":{"code":"internal_error","message":"It could not be saved."}}""")
        show()
        openMenu()
        press("Block number")
        press("Block")
        waitUntil { server.sent.isNotEmpty() }
        openMenu()
        assertTrue(shows("Block number"))
    }

    @Test
    fun `someone who can only read is offered nothing to change`() {
        show(role = "read_only")
        assertTrue(compose.onAllNodesWithText("Block number").fetchSemanticsNodes().isEmpty())
        assertFalse(shows("Delete call"))
    }

    @Test
    fun `deleting the call closes its page`() {
        server.answer("DELETE /v1/calls/k1", """{"kind":"call","id":"k1","linked_tasks":[]}""")
        show()
        openMenu()
        press("Delete call")
        // It waits to know whether a task was made from the call.
        waitUntil {
            compose.onAllNodes(hasText("Move to Trash") and hasClickAction() and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }
        press("Move to Trash")
        waitUntil { "closed" in opened }
        waitForText("Call deleted")
    }

    @Test
    fun `picture light`() = picture("light")

    @Test
    fun `picture of a blocked caller`() {
        answerBlockList("+14155550177")
        picture("blocked", waitFor = "Blocked")
    }

    @Test
    fun `picture of a customer's voicemail`() = picture(
        "voicemail",
        """"conversation_id":"c1","contact_id":"p1","contact_name":"Dana Whitcomb","outcome":"voicemail"""",
        """"has_voicemail":true,"voicemail_seconds":18,"voicemail_transcript":"Hi, it's Dana. The hallway paint is peeling again. Could you come by on Thursday?","voicemail_task":{"call_id":"k1","title":"Hallway paint is peeling"}""",
        waitFor = "Dana Whitcomb",
    )

    @Test
    fun `picture dark`() {
        answerBlockList("+14155550177")
        picture("dark", dark = true, waitFor = "Blocked")
    }

    @Test
    @Config(qualifiers = "w320dp-h844dp-xhdpi")
    fun `picture small in French with large text`() {
        answerBlockList("+14155550177")
        picture("fr-320", locale = "fr-CA", fontScale = 1.6f, waitFor = "Bloqué")
    }

    private fun picture(
        name: String,
        vararg fields: String,
        dark: Boolean = false,
        locale: String = "en",
        fontScale: Float = 1f,
        waitFor: String = "Call back",
    ) {
        show(*fields, dark = dark, locale = locale, fontScale = fontScale, waitFor = waitFor)
        val folder = File("build/screenshots/evidence").apply { mkdirs() }
        File(folder, "call-page-$name.png").outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }
}
