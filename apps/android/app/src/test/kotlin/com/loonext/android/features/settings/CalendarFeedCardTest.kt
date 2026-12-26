package com.loonext.android.features.settings

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.CalendarFeedStrings
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import java.io.File
import java.time.Instant
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val FEED = "/v1/calendar/feed"
private const val LINK_PATH = "/calendar/shown-once/schedule.ics"

/** Words only a phone says: the website adds the calendar itself. */
private val PHONE_ONLY = setOf("calendarFeed.onComputer", "calendarFeed.sendToComputer")

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class CalendarFeedCardTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val link get() = server.url + LINK_PATH

    private fun open(status: String, role: String = MemberRole.MEMBER) {
        server.answer("GET $FEED", status)
        server.answer("POST $FEED", """{"url":"$link"}""")
        server.answer("GET $LINK_PATH", "BEGIN:VCALENDAR")
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = role,
            showMessage = {},
        )
        compose.setContent { MaterialTheme { Column { CalendarFeedCard(scope) } } }
    }

    private fun openWorking() {
        open("""{"active":true,"created_at":"2026-08-01T09:00:00Z","last_read_at":null}""")
        pressRow("On")
        waitFor(en("neverRead"))
    }

    private fun openOff() {
        open("""{"active":false}""")
        pressRow("Off")
        waitFor(en("create"))
    }

    /** Presses the card's one row once it says [state]. */
    private fun pressRow(state: String) {
        waitFor(state)
        press(en("linkTitle"))
    }

    private fun waitFor(text: String) = waitUntil { count(text) > 0 }

    private fun waitUntil(isTrue: () -> Boolean) = compose.waitUntil(20_000) {
        compose.waitForIdle()
        isTrue()
    }

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    private fun press(text: String) = compose.onNodeWithText(text).performClick()

    private fun confirm(text: String) =
        compose.onNode(hasText(text) and hasAnyAncestor(isDialog())).performClick()

    private fun en(key: String, vars: Map<String, String> = emptyMap()) =
        AppStrings.translate(MessageLocale.EN, "calendarFeed.$key", vars)

    @Test
    fun `a new link is sent to a computer as the page that adds it`() {
        openOff()
        press(en("create"))
        waitFor(en("onComputer"))
        compose.onNodeWithText(en("linkPrivate")).assertExists()

        press(en("sendToComputer"))
        val chooser = shadowOf(compose.activity).nextStartedActivity
        assertEquals(Intent.ACTION_CHOOSER, chooser.action)
        val sent = chooser.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)!!
        assertEquals(googleCalendarAddress(link), sent.getStringExtra(Intent.EXTRA_TEXT))

        press(en("copy"))
        val clipboard = compose.activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        assertEquals(link, clipboard.primaryClip!!.getItemAt(0).text)
        compose.onNodeWithText(en("copied")).assertExists()
        assertEquals(listOf("POST $FEED {}"), server.sent.toList())

        waitUntil { "GET $LINK_PATH" in server.asked }
        assertEquals(0, count(en("linkCheckAgain")))
    }

    @Test
    fun `Google gets the link in the form a calendar opens`() {
        assertEquals(
            "https://www.google.com/calendar/render?cid=" +
                "webcal%3A%2F%2Fapi.example.test%2Fcalendar%2Fshown-once%2Fschedule.ics",
            googleCalendarAddress("https://api.example.test$LINK_PATH"),
        )
    }

    @Test
    fun `a new link that does not work says so until it does`() {
        openOff()
        server.answers["GET $LINK_PATH"] = MockResponse(code = 404, body = "")
        press(en("create"))
        waitFor(en("linkBroken", mapOf("status" to "404")))

        server.answer("GET $LINK_PATH", "BEGIN:VCALENDAR")
        press(en("linkCheckAgain"))
        waitUntil { count(en("linkCheckAgain")) == 0 }
        compose.onNodeWithText(en("sendToComputer")).assertExists()
    }

    @Test
    fun `getting a new link asks first`() {
        openWorking()
        press(en("rotate"))
        compose.onNodeWithText(en("rotateBody")).assertExists()
        assertEquals(emptyList<String>(), server.sent.toList())

        confirm(en("rotate"))
        waitFor(en("onComputer"))
        assertEquals(0, count(en("rotateBody")))
        assertEquals(listOf("POST $FEED {}"), server.sent.toList())
    }

    @Test
    fun `turning it off asks first`() {
        openWorking()
        press(en("revoke"))
        compose.onNodeWithText(en("revokeBody")).assertExists()
        assertEquals(emptyList<String>(), server.sent.toList())

        server.answer("GET $FEED", """{"active":false}""")
        confirm(en("revoke"))
        waitFor("Off")
        assertEquals(0, count(en("revokeBody")))
        assertEquals(listOf("DELETE $FEED"), server.sent.toList())
    }

    @Test
    fun `a failure is said in the dialog that asked`() {
        openWorking()
        server.refusal = MockResponse(
            code = 409,
            body = """{"error":{"code":"conflict","message":"Try again in a minute."}}""",
        )
        press(en("rotate"))
        confirm(en("rotate"))
        waitUntil {
            compose.onAllNodes(hasText("Try again in a minute.", substring = true) and hasAnyAncestor(isDialog()))
                .fetchSemanticsNodes().size == 1
        }
        compose.onNodeWithText(en("rotateBody")).assertExists()
    }

    @Test
    fun `a working calendar says when it last checked`() {
        val sixMinutesAgo = Instant.now().minusSeconds(6 * 60).toString()
        open("""{"active":true,"created_at":"2026-08-01T09:00:00Z","last_read_at":"$sixMinutesAgo"}""")
        pressRow("On")
        val spoken = en("lastRead", mapOf("when" to TimestampFormat.spoken(sixMinutesAgo, MessageLocale.EN)))
        waitUntil { compose.onAllNodesWithContentDescription(spoken).fetchSemanticsNodes().isNotEmpty() }
        assertEquals(0, count(en("neverRead")))
    }

    @Test
    fun `a bookkeeper is not offered one, and nothing is asked of the server`() {
        assertFalse(MemberRole.has(MemberRole.BOOKKEEPER, Capability.CONVERSATIONS_READ))
        open("""{"active":false}""", role = MemberRole.BOOKKEEPER)
        compose.waitForIdle()
        Thread.sleep(500)
        compose.waitForIdle()
        assertEquals(0, count(en("sectionTitle")))
        assertEquals(emptyList<String>(), server.asked.toList())
    }

    @Test
    fun `the words are the website's, in both languages`() {
        for ((half, table) in listOf("En" to CalendarFeedStrings.en, "Fr" to CalendarFeedStrings.frCA)) {
            val source = webSection(half)
            assertTrue("the $half half of calendarFeed.ts is empty", source.length > 200)
            val different = (table - PHONE_ONLY).filterNot { (key, text) ->
                source.contains(Regex("""\b${key.substringAfter('.')}:\s*"${Regex.escape(text)}""""))
            }
            assertEquals("words that differ from the website's $half", emptyMap<String, String>(), different)
        }
    }

    /** One language's half of calendarFeed.ts, so a sentence can't pass by being in the other one. */
    private fun webSection(half: String): String {
        var dir: File? = File("").absoluteFile
        while (dir != null) {
            val candidate = File(dir, "apps/web/src/i18n/sections/calendarFeed.ts")
            if (candidate.exists()) {
                val text = candidate.readText()
                return if (half == "En") {
                    text.substringAfter("export const calendarFeedEn")
                        .substringBefore("export const calendarFeedFr")
                } else {
                    text.substringAfter("export const calendarFeedFr")
                }
            }
            dir = dir.parentFile
        }
        throw AssertionError(
            "apps/web/src/i18n/sections/calendarFeed.ts not found walking up from " +
                File("").absolutePath,
        )
    }
}
