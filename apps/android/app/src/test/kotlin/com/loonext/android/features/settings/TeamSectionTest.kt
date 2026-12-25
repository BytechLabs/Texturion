package com.loonext.android.features.settings

import android.content.Intent
import org.robolectric.annotation.GraphicsMode
import mockwebserver3.MockResponse
import java.io.File
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.graphics.asAndroidBitmap
import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Instant
import java.time.temporal.ChronoUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h2400dp")
class TeamSectionTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val viewer = previewMe()
    private val messages = mutableListOf<String>()
    private var plansOpened = 0

    private fun person(id: String, name: String, role: String, userId: String = "u-$id", gone: String? = null) =
        """{"id":"$id","user_id":"$userId","role":"$role","display_name":"$name","created_at":"2026-01-01T00:00:00Z",
            "deactivated_at":${gone?.let { "\"$it\"" }}}"""

    private fun team(vararg people: String) =
        server.answer("GET /v1/members", """{"data":[${people.joinToString()}],"next_cursor":null}""")

    private fun invite(id: String, email: String, daysLeft: Long) =
        """{"id":"$id","company_id":"co_1","invited_by":"u1","email":"$email","role":"member","expires_at":"${Instant.now().plus(daysLeft, ChronoUnit.DAYS)}",
            "created_at":"2026-01-01T00:00:00Z","allowed_actions":["revoke","resend"]}"""

    private fun numbers(vararg levels: Pair<String, String>) = levels.joinToString(",", """{"user_id":"u-m2","numbers":[""", "]}") { (id, level) ->
        """{"phone_number_id":"$id","number_e164":"+1415556010${id.last()}","label":${if (id == "n1") "\"Main office\"" else "null"},"level":"$level","decided_by":"unruled","principal":null}"""
    }

    private fun shoot(name: String) {
        compose.waitForIdle()
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use {
            compose.onNode(isDialog()).captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun choose(number: String, from: String, to: String) {
        compose.onNodeWithContentDescription("$number: $from").performClick()
        compose.waitForIdle()
        press(to)
    }

    private fun ownership(vararg fields: String) = server.answer(
        "GET /v1/company/ownership",
        """{"owner_member_id":"m1"${fields.joinToString("") { ",$it" }}}""",
    )

    @Before
    fun people() {
        team(
            person("m1", "Dana", "owner", userId = viewer.user_id),
            person("m2", "Sam", "member"),
            person("m3", "Alex", "member", gone = "2026-06-01T00:00:00Z"),
        )
        ownership(""""i_am_owner":true""", """"can_offer":true""")
    }

    private fun show(role: String = "owner", plan: String = "pro", seats: Int = 10) {
        val scope = SettingsScope(
            server.graph, SettingsRepository(server.graph.api), "co_1", viewer, role,
            showMessage = { messages += it },
        )
        val company = CompanyView(
            id = "co_1",
            name = "Plumbing",
            country = "CA",
            us_texting_enabled = false,
            requested_area_code = "416",
            timezone = "America/Toronto",
            plan = plan,
            seat_limit = seats,
            subscription_status = SubscriptionStatus.ACTIVE,
            created_at = "2026-01-01T00:00:00Z",
            updated_at = "2026-01-01T00:00:00Z",
        )
        compose.setContent {
            LoonextTheme {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    TeamSection(scope, company, onRefreshCompany = {}, onOpenPlans = { plansOpened++ })
                }
            }
        }
        waitFor("Members")
    }

    private fun isShown(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(text: String) = compose.waitUntil(10_000) { compose.waitForIdle(); isShown(text) }

    // The window is tall enough to hold the whole page, so nothing has to scroll.
    private fun press(text: String) {
        compose.onNode(hasText(text) and hasClickAction()).performClick()
        compose.waitForIdle()
    }

    private fun openMenuOf(name: String) {
        compose.onNodeWithContentDescription("More actions for $name").performClick()
        compose.waitForIdle()
    }

    @Test
    fun `a teammate can be removed from their menu and the owner cannot`() {
        show()
        openMenuOf("Dana")
        assertTrue(isShown("Numbers they can use"))
        assertTrue(!isShown("Remove from team"))
        press("Numbers they can use")
        waitFor("Done")
        press("Done")

        openMenuOf("Sam")
        press("Remove from team")
        waitFor("Remove Sam?")
    }

    @Test
    fun `a member who cannot manage the team gets no menus`() {
        ownership(""""i_am_owner":false""")
        show(role = "member")
        waitFor("Only owners and admins can invite or remove teammates.")
        assertTrue(compose.onAllNodes(hasContentDescription("More actions", substring = true)).fetchSemanticsNodes().isEmpty())
        assertTrue(!isShown("Ownership"))
    }

    @Test
    fun `people who left stay folded away until asked for`() {
        show()
        assertTrue(!isShown("Alex"))
        press("Removed teammates")
        assertTrue(isShown("Alex"))
    }

    @Test
    fun `the note appears when somebody wants to write one`() {
        show()
        assertTrue(!isShown("They see it once, when they join."))
        press("Add a note")
        assertTrue(isShown("They see it once, when they join."))
        assertTrue(!isShown("Add a note"))
    }

    @Test
    fun `a full team is offered a bigger plan in place of the form`() {
        show(plan = "starter", seats = 2)
        waitFor("All 2 seats are in use.")
        assertTrue(!isShown("Email"))
        press("See plans")
        assertEquals(1, plansOpened)
    }

    @Test
    fun `a full team on the top plan is told what frees a seat`() {
        show(seats = 2)
        waitFor("All 2 seats are in use. Remove a teammate or cancel an invite first.")
        assertTrue(!isShown("See plans"))
    }

    @Test
    fun `an expired invite is resent from its row and a live one from its menu`() {
        server.answer(
            "GET /v1/invites",
            """{"data":[${invite("i1", "casey@example.com", 5)},${invite("i2", "books@example.com", -1)}],"next_cursor":null}""",
        )
        server.answer("POST /v1/invites/i2/resend", invite("i2", "books@example.com", 7))
        show()
        waitFor("Expired")
        press("Resend")
        compose.waitUntil(10_000) { compose.waitForIdle(); "Invite resent." in messages }
        assertEquals("POST /v1/invites/i2/resend", server.sent.single().substringBefore(" {"))

        openMenuOf("casey@example.com")
        press("Cancel invite")
        compose.waitUntil(10_000) { compose.waitForIdle(); "Invite cancelled." in messages }
        assertEquals("DELETE /v1/invites/i1", server.sent.last())
    }

    @Test
    fun `with no email the phone shares a link, and an admin still needs one`() {
        val link = "https://app.example.test/invite/" + "A".repeat(43)
        val made = invite("i3", "", 7).dropLast(1) + ""","kind":"link","email_sent":false,"link":"$link"}"""
        server.answer("POST /v1/invites", made)
        server.answer("GET /v1/invites", """{"data":[${invite("i3", "", 7).dropLast(1)},"kind":"link"}],"next_cursor":null}""")
        show()
        waitFor("New link".takeIf { isShown(it) } ?: "Invite link")
        press("Share a link")
        var sheet: Intent? = null
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            sheet = sheet ?: shadowOf(compose.activity).nextStartedActivity
            sheet != null
        }
        val sent = sheet?.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
        assertEquals("Join Plumbing on Loonext: $link", sent?.getStringExtra(Intent.EXTRA_TEXT))
        assertTrue(server.sent.first(), !server.sent.first().contains("email"))

        server.answer("POST /v1/invites/i3/resend", made)
        openMenuOf("Invite link")
        assertTrue(!isShown("Copy link"))
        press("New link")
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.any { "i3/resend" in it } }
    }

    @Test
    fun `the role can change before they join`() {
        server.answer("GET /v1/invites", """{"data":[${invite("i1", "casey@example.com", 5)}],"next_cursor":null}""")
        server.answer("PATCH /v1/invites/i1", invite("i1", "casey@example.com", 5))
        show()
        waitFor("casey@example.com")
        // The members list, the form and the invite each have one; the invite's is last.
        compose.onAllNodes(hasText("Member") and hasClickAction()).onLast().performClick()
        compose.waitForIdle()
        compose.onAllNodes(hasText("Bookkeeper", substring = true) and hasClickAction()).onLast().performClick()
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.isNotEmpty() }
        assertEquals("""PATCH /v1/invites/i1 {"role":"bookkeeper"}""", server.sent.single())
    }

    @Test
    fun `one person's number changes as it is chosen, and goes back when it can't be saved`() {
        server.answer("GET /v1/numbers/access/explain/u-m2", numbers("n1" to "text", "n2" to "none"))
        val path = "/v1/numbers/n1/access/people/u-m2"
        server.answer("PUT $path", """{"phone_number_id":"n1","user_id":"u-m2","level":"note"}""")
        show()
        openMenuOf("Sam")
        press("Numbers they can use")
        waitFor("Main office")
        choose("Main office, (415) 556-0101", from = "Can text", to = "Read and notes only")
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.isNotEmpty() }
        assertEquals("""PUT $path {"level":"note"}""", server.sent.single())
        shoot("person-numbers")

        server.refusal = MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"They can already use every number."}}""")
        choose("(415) 556-0102", from = "Hidden", to = "Can text")
        waitFor("They can already use every number.")
        compose.onNodeWithContentDescription("(415) 556-0102: Hidden").assertExists()
    }

    @Test
    fun `an invite goes with the numbers chosen for it`() {
        server.answer("GET /v1/numbers/access/newcomer", numbers("n1" to "text", "n2" to "text"))
        server.answer("POST /v1/invites", invite("i4", "casey@example.com", 7))
        show()
        waitFor("Choose numbers")
        press("Choose numbers")
        choose("(415) 556-0102", from = "Can text", to = "Hidden")
        compose.onNode(hasText("Email") and hasSetTextAction()).performTextInput("casey@example.com")
        press("Invite")
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.isNotEmpty() }
        assertTrue(server.sent.first(), """"numbers":{"n2":"none"}""" in server.sent.first())
    }

    @Test
    fun `the numbers of an open invite can still change, and a bookkeeper has none to choose`() {
        val casey = invite("i1", "casey@example.com", 5).dropLast(1) + ""","numbers":{"n2":"none"}}"""
        server.answer("GET /v1/invites", """{"data":[$casey,${invite("i2", "books@example.com", 5).replace("member", "bookkeeper")}],"next_cursor":null}""")
        server.answer("GET /v1/numbers/access/newcomer", numbers("n1" to "text", "n2" to "text"))
        server.answer("PATCH /v1/invites/i1", casey)
        show()
        waitFor("casey@example.com")
        openMenuOf("books@example.com")
        assertTrue(!isShown("Numbers they can use"))
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        openMenuOf("casey@example.com")
        press("Numbers they can use")
        waitFor("Main office")
        choose("Main office, (415) 556-0101", from = "Can text", to = "Read and notes only")
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.isNotEmpty() }
        assertEquals("""PATCH /v1/invites/i1 {"numbers":{"n2":"none","n1":"note"}}""", server.sent.single())
    }

    @Test
    fun `handing over picks the only teammate`() {
        show()
        press("Hand over this workspace")
        press("Send the offer")
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.isNotEmpty() }
        assertTrue(server.sent.first(), server.sent.first().contains("m2"))
    }

    @Test
    fun `handing over with a choice waits for one`() {
        team(
            person("m1", "Dana", "owner", userId = viewer.user_id),
            person("m2", "Sam", "member"),
            person("m4", "Jo", "member"),
        )
        show()
        press("Hand over this workspace")
        compose.onNodeWithText("Send the offer").assertIsNotEnabled()
    }

    @Test
    fun `a workspace changing hands says so first`() {
        ownership(
            """"i_am_owner":true""",
            """"can_cancel":true""",
            """"pending":{"kind":"offer","to_member_id":"m2","ready":true,"mine":false,"created_at":"2026-01-01T00:00:00Z",
                "ripens_at":"2026-01-01T00:00:00Z","expires_at":"2099-01-01T00:00:00Z"}""",
        )
        show()
        val notice = compose.onNodeWithText("Ownership").fetchSemanticsNode().boundsInRoot.top
        val members = compose.onNodeWithText("Members").fetchSemanticsNode().boundsInRoot.top
        assertTrue("the handover comes before the members", notice < members)
    }
}
