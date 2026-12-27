package com.loonext.android.features.calls

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTouchHeightIsEqualTo
import androidx.compose.ui.test.assertTouchWidthIsEqualTo
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.unit.dp
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Me
import com.loonext.android.features.contacts.ContactDetailScreen
import com.loonext.android.features.contacts.ContactMutations
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.common.previewCompany
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlinx.serialization.json.Json
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val PRIYA_SAID = "Hi, it's Priya. The kitchen tap is dripping again and the cupboard under it is wet. Could somebody come by on Tuesday?"
private const val HEARD_WORDS = "Hello, I found you online. I would like a price for painting two bedrooms and a hallway before the end of the month."

private const val OFFER = "Text back missed calls"
private const val HINT = "Missed calls text the customer back automatically"

/** The calls list with a busy day on it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class CallsListTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val opened = mutableListOf<String>()
    private var visit by mutableIntStateOf(0)

    /** One that can text back a caller, and hasn't been asked. */
    private val canTextBack = previewMe().copy(company = previewCompany().copy(country = "CA"))

    /** The phone is made once per app, and an earlier test's talks to a server that has gone. */
    @Before
    fun freshPhone() {
        SoftphoneManager::class.java.getDeclaredField("instance").apply { isAccessible = true }.set(null, null)
    }

    private fun call(id: String, time: String, vararg fields: String): String {
        val at = LocalDate.now().minusDays(1).atTime(LocalTime.parse(time)).atZone(ZoneId.systemDefault()).toInstant()
        val all = listOf(""""id":"$id","call_session_id":"$id","started_at":"$at"""") + fields
        return all.joinToString(",", "{", "}")
    }

    private val maria = """"direction":"inbound","outcome":"missed","contact_id":"p1","contact_name":"Maria Alvarez","caller_e164":"+14155550101""""
    private val jake = """"direction":"outbound","outcome":"missed","contact_id":"p3","contact_name":"Jake Turner","caller_e164":"+14155550103""""

    private fun show(locale: String = "en", waitFor: String = "Maria Alvarez", me: Me = previewMe()) {
        val rows = listOf(
            call("maria-3", "16:42", maria),
            call("maria-2", "16:40", maria),
            call("maria-1", "16:31", maria),
            call(
                "priya", "15:05",
                """"direction":"inbound","outcome":"voicemail","contact_id":"p2","contact_name":"Priya Natarajan","caller_e164":"+14155550102"""",
                """"voicemail_seconds":24,"voicemail_transcript":"$PRIYA_SAID","voicemail_heard":false""",
            ),
            call(
                "heard", "13:20",
                """"direction":"inbound","outcome":"voicemail","caller_e164":"+14155550188"""",
                """"voicemail_seconds":31,"voicemail_transcript":"$HEARD_WORDS","voicemail_heard":true""",
            ),
            call("jake-2", "11:48", jake),
            call("jake-1", "11:15", jake),
            call(
                "sam", "10:02",
                """"direction":"inbound","outcome":"answered","contact_id":"p4","contact_name":"Dana Whitcomb","caller_e164":"+14155550134"""",
                """"forward_seconds":272,"answered_by_name":"Sam Okafor"""",
            ),
            call("spam", "09:14", """"direction":"inbound","outcome":"missed","caller_e164":"+14155550166","screening_result":"spam_likely""""),
        )
        server.answer("GET /v1/calls", rows.joinToString(",", """{"data":[""", """],"next_cursor":null}"""))
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalAppLocale provides locale) {
                    Surface(color = MaterialTheme.colorScheme.background) {
                        key(visit) { CallsScreen(server.graph, "co_1", me, onOpenCall = { opened += it }) }
                    }
                }
            }
        }
        compose.waitUntil(30_000) {
            compose.onAllNodesWithText(waitFor).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun players() = compose.onAllNodesWithContentDescription("Play voicemail")

    @Test
    fun `one caller is one row, and only a new voicemail plays in the list`() {
        show()
        compose.onAllNodesWithText("Maria Alvarez").assertCountEquals(1)
        compose.onNodeWithText("Missed 3 times").assertExists()
        compose.onAllNodesWithText("Jake Turner").assertCountEquals(1)
        compose.onNodeWithText("Called 2 times, no answer").assertExists()

        players().assertCountEquals(1)
        compose.onAllNodesWithText("New voicemail").assertCountEquals(1)
        compose.onNodeWithText(HEARD_WORDS).assertExists()

        // The words are part of the row, new or heard.
        compose.onNodeWithText(PRIYA_SAID).performClick()
        compose.onNodeWithText(HEARD_WORDS, useUnmergedTree = true).performClick()
        assertEquals(listOf("priya", "heard"), opened)
    }

    @Test
    fun `playing it makes it heard, and the player stays`() {
        show()
        editCallLogs(server.graph.storeCache, "co_1") { calls -> calls.map { it.copy(voicemail_heard = true) } }
        compose.waitUntil(30_000) { compose.onAllNodesWithText("New voicemail").fetchSemanticsNodes().isEmpty() }
        players().assertCountEquals(1)
        compose.onNodeWithText(PRIYA_SAID).assertExists()
    }

    private fun shown(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    /** The phone asks for its own token too. */
    private fun companyChanges() = server.sent.filter { "/v1/company" in it }

    private fun showsTheHint(): Boolean = runCatching {
        compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText(HINT))
    }.isSuccess

    @Test
    fun `turning on the text back shows its words first, and the offer goes once it is on`() {
        show(me = canTextBack)
        assertFalse(showsTheHint())
        compose.onNodeWithText(OFFER).assertTouchHeightIsEqualTo(48.dp).performClick()
        compose.onNodeWithText("When nobody answers, the caller gets this text.").assertExists()
        compose.onNodeWithText("This is Northside Plumbing.", substring = true).assertExists()
        assertEquals(emptyList<String>(), companyChanges())

        server.refusal = MockResponse(code = 500, body = "{}")
        compose.onNodeWithText("Turn on").performClick()
        compose.waitUntil(30_000) { shown("Turn on") && companyChanges().size == 1 }
        compose.onNodeWithText("When nobody answers, the caller gets this text.").assertExists()
        picture("text-back-failed")

        server.refusal = null
        val on = previewCompany().copy(country = "CA", mctb_enabled = true, numbers = emptyList())
        server.answer("PATCH /v1/company", Json.encodeToString(on))
        compose.onNodeWithText("Turn on").performClick()
        compose.waitUntil(30_000) { shown("Missed calls get a text now") }
        assertEquals(List(2) { """PATCH /v1/company {"mctb_enabled":true}""" }, companyChanges())
        picture("text-back-on")
        compose.onNodeWithText("When nobody answers, the caller gets this text.").assertDoesNotExist()
        compose.onNodeWithText(OFFER).assertDoesNotExist()
        assertTrue(showsTheHint())
        // The answer leaves the numbers out, and Settings reads the same copy.
        val kept = server.graph.storeCache.flowOf<CompanyView>(CacheKeys.settingsHome("co_1")).value
        assertEquals(previewCompany().numbers, kept?.numbers)
    }

    @Test
    fun `put away, the offer stays away`() {
        show(me = canTextBack)
        compose.onNodeWithContentDescription("Not now").assertTouchWidthIsEqualTo(48.dp).performClick()
        compose.onNodeWithText(OFFER).assertDoesNotExist()
        visit++
        compose.waitForIdle()
        compose.waitUntil(30_000) { shown("Maria Alvarez") }
        compose.onNodeWithText(OFFER).assertDoesNotExist()
    }

    @Test
    fun `picture of the offer to text back`() {
        show(me = canTextBack)
        picture("text-back-offer")
        compose.onNodeWithText(OFFER).performClick()
        picture("text-back-words")
    }

    @Test
    fun `picture of the offer to text back in French`() {
        show(locale = "fr-CA", waitFor = "Nouveau message vocal", me = canTextBack)
        picture("text-back-offer-fr")
    }

    @Test
    fun `picture light`() {
        show()
        picture("light")
    }

    @Test
    fun `picture in French`() {
        show(locale = "fr-CA", waitFor = "Nouveau message vocal")
        picture("fr")
    }

    @Test
    fun `picture of one customer's calls`() {
        val priya = """"direction":"inbound","contact_id":"p2","contact_name":"Priya Natarajan","caller_e164":"+14155550102""""
        val rows = listOf(
            call("v2", "15:05", priya, """"outcome":"voicemail","voicemail_seconds":24,"voicemail_transcript":"$PRIYA_SAID","voicemail_heard":false"""),
            call("m2", "14:50", priya, """"outcome":"missed""""),
            call("m1", "14:48", priya, """"outcome":"missed""""),
            call("t1", "11:20", priya, """"outcome":"answered","forward_seconds":272,"answered_by_name":"Sam Okafor""""),
            call("v1", "09:10", priya, """"outcome":"voicemail","voicemail_seconds":31,"voicemail_transcript":"$HEARD_WORDS","voicemail_heard":true"""),
        )
        server.answer("GET /v1/calls", rows.joinToString(",", """{"data":[""", """],"next_cursor":null}"""))
        server.answer(
            "GET /v1/contacts/p2",
            """{"id":"p2","name":"Priya Natarajan","phone_e164":"+14155550102","opted_out":false,
              "created_at":"2026-06-01T00:00:00Z","updated_at":"2026-06-01T00:00:00Z"}""",
        )
        compose.setContent {
            LoonextTheme {
                Surface(color = MaterialTheme.colorScheme.background) {
                    ContactDetailScreen(
                        graph = server.graph,
                        mutations = ContactMutations(server.graph.api, server.url),
                        companyId = "co_1",
                        contactId = "p2",
                        role = "owner",
                        onBack = {},
                        onOpenConversation = {},
                        onComposeNew = {},
                        onOpenCall = { opened += it },
                    )
                }
            }
        }
        compose.waitUntil(30_000) { compose.onAllNodesWithText("Calls").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Calls").performScrollTo().performClick()
        compose.onNodeWithText("Missed 2 times").assertExists()
        picture("customer")
    }

    private fun picture(name: String) {
        compose.waitForIdle()
        val folder = File("build/screenshots/evidence").apply { mkdirs() }
        File(folder, "calls-list-$name.png").outputStream().use {
            compose.pictureOfAllWindows().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }
}
