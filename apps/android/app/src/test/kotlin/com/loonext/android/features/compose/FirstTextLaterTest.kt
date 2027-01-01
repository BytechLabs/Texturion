package com.loonext.android.features.compose

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.ScheduledMedia
import com.loonext.android.core.model.ScheduledMessage
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.features.thread.ScheduledStrip
import com.loonext.android.ui.theme.LoonextTheme
import com.loonext.android.ui.common.pictureOfAllWindows
import java.io.File
import java.time.Instant
import java.time.ZoneId
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The first text to a new customer, sent later (D232). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class FirstTextLaterTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var opened: String? = null

    private fun show(dark: Boolean = false, locale: String = "en") {
        server.answer(
            "GET /v1/me",
            """{"user_id":"usr_1","display_name":"Jordan Lee","memberships":[],"company":{
              "id":"co_1","name":"Example Plumbing","country":"CA","us_texting_enabled":false,"requested_area_code":"416",
              "timezone":"America/Toronto","subscription_status":"active","created_at":"2026-01-01T00:00:00Z",
              "updated_at":"2026-01-01T00:00:00Z","numbers":[
                {"id":"n1","status":"active","country":"CA","number_e164":"+14165550100","created_at":"2026-01-01T00:00:00Z"}]}}""",
        )
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                CompositionLocalProvider(LocalAppLocale provides locale) {
                    Surface(color = MaterialTheme.colorScheme.background) {
                        NewConversationScreen(
                            graph = server.graph,
                            companyId = "co_1",
                            me = Me("usr_1", "Jordan Lee", emptyList()),
                            prefillContactId = null,
                            onCreated = { opened = it },
                            onBack = {},
                            prefillPhone = "+16045550142",
                        )
                    }
                }
            }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty()
    }

    private fun shoot(name: String) {
        compose.waitForIdle()
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun shootSheet(name: String) {
        compose.waitForIdle()
        File("build/screenshots/evidence/$name.png").outputStream().use {
            compose.pictureOfAllWindows().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun write(send: String = "Send text") {
        waitFor(send)
        compose.onAllNodes(hasSetTextAction())[1].performTextReplacement("Hi, it's Jordan. When could we look at the porch?")
    }

    private val composed get() = server.sent.filter { it.startsWith("POST /v1/conversations ") }
        .map { Json.parseToJsonElement(it.substringAfter("conversations ")).jsonObject }

    private fun conversation() = """{"id":"c9","company_id":"co_1","contact_id":"p9","phone_number_id":"n1","status":"open",
        "is_spam":false,"last_message_at":"2026-12-25T12:00:00Z","created_at":"2026-12-25T12:00:00Z","updated_at":"2026-12-25T12:00:00Z"}"""

    @Test
    fun `a morning is picked on the customer's clock, and a late hour is asked about once`() {
        server.answers["POST /v1/conversations"] = MockResponse(
            code = 409,
            body = """{"error":{"code":"quiet_hours_confirmation_required","message":"late",
                "message_key":"apiRefusals.scheduledTextQuietHours","message_vars":{"hour":"06"}}}""",
        )
        show()
        write()
        shoot("first-text-later")
        compose.onNodeWithText("Send later").performClick()
        waitFor("Tomorrow")
        shootSheet("first-text-later-times")
        compose.onNodeWithText("Tomorrow", substring = true).performClick()

        waitFor("Schedule it anyway")
        val at = Instant.parse(composed.single().getValue("send_at").jsonPrimitive.content)
        assertEquals(8, at.atZone(ZoneId.of("America/Vancouver")).hour)
        assertNull(composed.single()["quiet_hours_confirmed"])

        server.answer("POST /v1/conversations", """{"conversation":${conversation()},"scheduled_message":{"id":"s1"}}""")
        compose.onNodeWithText("Schedule it anyway").performClick()
        compose.waitUntil(5_000) { opened == "c9" }
        assertEquals("$at", composed.last().getValue("send_at").jsonPrimitive.content)
        assertEquals("true", composed.last().getValue("quiet_hours_confirmed").jsonPrimitive.content)
    }

    @Test
    fun `it reads well in French, in the dark`() {
        show(dark = true, locale = "fr-CA")
        write("Envoyer")
        waitFor("Envoyer plus tard")
        shoot("first-text-later-dark-fr")
    }

    @Test
    fun `a waiting text says what goes with it`() {
        val photos = List(2) { ScheduledMedia("image/jpeg") }
        fun text(id: String, body: String) = ScheduledMessage(
            id = id,
            conversation_id = "c1",
            body = body,
            send_at = "2027-01-15T13:00:00Z",
            clock_timezone = "America/Toronto",
            clock_source = "contact",
            status = "pending",
            media = photos,
        )
        compose.setContent {
            LoonextTheme {
                Surface(color = MaterialTheme.colorScheme.background) {
                    Column {
                        ScheduledStrip(
                            rows = listOf(text("a", "Here is the finished porch."), text("b", "")),
                            clock = null,
                            onSend = {},
                            onUpdate = { _, _ -> ScheduleOutcome.Failed },
                            onCancel = {},
                        )
                    }
                }
            }
        }
        assertTrue(compose.onAllNodes(hasText("2 photos")).fetchSemanticsNodes().size == 2)
        shoot("scheduled-with-photos")
    }
}
