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
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.assertCountEquals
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

    private fun shootPage(name: String) {
        compose.waitForIdle()
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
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
        waitFor("Dana (you)")
    }

    private fun isShown(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(text: String) = compose.waitUntil(30_000) { compose.waitForIdle(); isShown(text) }

    // The window is tall enough to hold the whole page, so nothing has to scroll.
    private fun press(text: String) {
        compose.onNode(hasText(text) and hasClickAction()).performClick()
        compose.waitForIdle()
    }

    /** Picks a role in the sheet that is open. */
    private fun pickRole(from: String, to: String) {
        compose.onAllNodes(hasText(from) and hasClickAction()).onLast().performClick()
        compose.waitForIdle()
        compose.onAllNodes(hasText(to, substring = true) and hasClickAction()).onLast().performClick()
        compose.waitForIdle()
    }

    private fun invites(vararg invites: String) =
        server.answer("GET /v1/invites", """{"data":[${invites.joinToString()}],"next_cursor":null}""")

    private fun waitToSend() = compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.isNotEmpty() }

    @Test
    fun `pressing a teammate opens what can be changed, and the owner opens nothing`() {
        show()
        compose.onNode(hasText("Dana (you)") and hasClickAction()).assertDoesNotExist()
        press("Sam")
        press("Remove from team")
        shoot("team-removing")
        waitFor("Remove Sam?")
        assertTrue("one window at a time", !isShown("Role"))
    }

    @Test
    fun `an admin who gives up their own role is asked first`() {
        team(person("m1", "Dana", "admin", userId = viewer.user_id), person("m2", "Sam", "owner"))
        ownership(""""i_am_owner":false""")
        show(role = "admin")
        press("Dana (you)")
        assertTrue(!isShown("Remove from team"))
        pickRole(from = "Admin", to = "View only")
        waitFor("Change to View only")
        assertTrue(server.sent.isEmpty())
    }

    @Test
    fun `a role that can't answer customers asks who takes over, and a refusal stays in the window`() {
        server.answer("GET /v1/members/m2/holdings", """{"conversations":2,"tasks":1}""")
        show()
        press("Sam")
        pickRole(from = "Member", to = "View only")
        waitFor("Who takes over 2 conversations and 1 task?")
        shoot("team-new-role")
        press("Change role")
        waitToSend()
        waitFor("Change Sam to View only?")
    }

    @Test
    fun `a member who cannot manage the team has nothing to press`() {
        ownership(""""i_am_owner":false""")
        show(role = "member")
        waitFor("Only owners and admins can invite or remove teammates.")
        compose.onAllNodes(hasClickAction()).assertCountEquals(1)
        assertTrue(isShown("Removed (1)"))
        assertTrue(!isShown("Ownership"))
    }

    @Test
    fun `people who left stay folded away until asked for`() {
        show()
        assertTrue(!isShown("Alex"))
        press("Removed (1)")
        assertTrue(isShown("Alex"))
    }

    @Test
    fun `a full team is offered a bigger plan in place of inviting`() {
        show(plan = "starter", seats = 2)
        waitFor("All 2 seats are in use.")
        assertTrue(!isShown("Invite a teammate"))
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
    fun `an expired invite can be sent again and a waiting one cancelled`() {
        invites(invite("i1", "casey@example.com", 5), invite("i2", "books@example.com", -1))
        server.answer("POST /v1/invites/i2/resend", invite("i2", "books@example.com", 7))
        show()
        waitFor("Expired")
        shootPage("team-list")
        press("books@example.com")
        assertTrue(!isShown("Copy link"))
        press("Send again")
        compose.waitUntil(10_000) { compose.waitForIdle(); "Invite sent again." in messages }
        assertEquals("POST /v1/invites/i2/resend", server.sent.single().substringBefore(" {"))

        press("casey@example.com")
        press("Cancel invite")
        compose.waitUntil(10_000) { compose.waitForIdle(); "Invite cancelled." in messages }
        assertEquals("DELETE /v1/invites/i1", server.sent.last())
    }

    @Test
    fun `a link is shared in one press, and a lost one gets a new link`() {
        val link = "https://app.example.test/invite/" + "A".repeat(43)
        val made = invite("i3", "", 7).dropLast(1) + ""","kind":"link","name":"Jake","email_sent":false,"link":"$link"}"""
        server.answer("POST /v1/invites", made)
        server.answer("GET /v1/numbers/access/newcomer", numbers("n1" to "text", "n2" to "text"))
        invites(invite("i3", "", 7).dropLast(1) + ""","kind":"link","name":"Jake"}""")
        show()
        waitFor("Jake")
        press("Invite a teammate")
        waitFor("Numbers they can use")
        press("Share a link")
        waitFor("Enter their name.")
        assertTrue(server.sent.isEmpty())
        compose.onNode(hasText("Name") and hasSetTextAction()).performTextInput("Jake")
        compose.onNodeWithText("Enter their name.").assertDoesNotExist()
        shoot("team-invite")
        press("Share a link")
        var sheet: Intent? = null
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            sheet = sheet ?: shadowOf(compose.activity).nextStartedActivity
            sheet != null
        }
        val sent = sheet?.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
        assertEquals("Join Plumbing on Loonext: $link", sent?.getStringExtra(Intent.EXTRA_TEXT))
        assertTrue(server.sent.first(), """"name":"Jake"""" in server.sent.first() && "email" !in server.sent.first())

        server.answer("POST /v1/invites/i3/resend", made)
        press("Jake")
        assertTrue(!isShown("Copy link"))
        waitFor("Main office")
        shoot("team-invite-waiting")
        press("Share a new link")
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.any { "i3/resend" in it } }
    }

    @Test
    fun `the role can change before they join`() {
        invites(invite("i1", "casey@example.com", 5))
        server.answer("PATCH /v1/invites/i1", invite("i1", "casey@example.com", 5))
        show()
        waitFor("casey@example.com")
        press("casey@example.com")
        pickRole(from = "Member", to = "Bookkeeper")
        waitToSend()
        assertEquals("""PATCH /v1/invites/i1 {"role":"bookkeeper"}""", server.sent.single())
    }

    @Test
    fun `one person's number changes as it is chosen, and goes back when it can't be saved`() {
        server.answer("GET /v1/numbers/access/explain/u-m2", numbers("n1" to "text", "n2" to "none"))
        val path = "/v1/numbers/n1/access/people/u-m2"
        server.answer("PUT $path", """{"phone_number_id":"n1","user_id":"u-m2","level":"note"}""")
        show()
        press("Sam")
        waitFor("Main office")
        choose("Main office, (415) 556-0101", from = "Can text", to = "Read and notes only")
        waitToSend()
        assertEquals("""PUT $path {"level":"note"}""", server.sent.single())
        shoot("person-numbers")

        server.refusal = MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"They can already use every number."}}""")
        choose("(415) 556-0102", from = "Hidden", to = "Can text")
        waitFor("They can already use every number.")
        compose.onNodeWithContentDescription("(415) 556-0102: Hidden").assertExists()
    }

    @Test
    fun `an invite by email goes with the numbers and the note written for it`() {
        server.answer("GET /v1/numbers/access/newcomer", numbers("n1" to "text", "n2" to "text"))
        server.answer("POST /v1/invites", invite("i4", "casey@example.com", 7))
        show()
        press("Invite a teammate")
        assertTrue("a link is texted, so it needs no note", !isShown("Add a note"))
        press("Invite by email")
        compose.onNode(hasText("Email") and hasSetTextAction()).performTextInput("casey@example.com")
        waitFor("Numbers they can use")
        choose("(415) 556-0102", from = "Can text", to = "Hidden")
        press("Add a note")
        assertTrue(isShown("They see it once, when they join."))
        compose.onNode(hasText("Note") and hasSetTextAction()).performTextInput("Start at the Riverside house.")
        shoot("team-invite-email")
        press("Send invite")
        waitToSend()
        val sent = server.sent.first()
        assertTrue(sent, """"numbers":{"n2":"none"}""" in sent && "Riverside" in sent)
    }

    @Test
    fun `an admin is invited by email only`() {
        show()
        press("Invite a teammate")
        pickRole(from = "Member", to = "Admin")
        compose.onNodeWithText("Use a link instead").assertDoesNotExist()
        press("Send invite")
        waitFor("Enter the teammate's email address.")
        assertTrue(server.sent.isEmpty())
    }

    @Test
    fun `the numbers of an open invite can still change, and a bookkeeper has none to choose`() {
        val casey = invite("i1", "casey@example.com", 5).dropLast(1) + ""","numbers":{"n2":"none"}}"""
        invites(casey, invite("i2", "books@example.com", 5).replace("member", "bookkeeper"))
        server.answer("GET /v1/numbers/access/newcomer", numbers("n1" to "text", "n2" to "text"))
        server.answer("PATCH /v1/invites/i1", casey)
        show()
        waitFor("casey@example.com")
        press("books@example.com")
        assertTrue(!isShown("Numbers they can use"))
        press("Copy link")
        press("casey@example.com")
        waitFor("Main office")
        choose("Main office, (415) 556-0101", from = "Can text", to = "Read and notes only")
        waitToSend()
        assertEquals("""PATCH /v1/invites/i1 {"numbers":{"n2":"none","n1":"note"}}""", server.sent.single())
    }

    @Test
    fun `the backup owner is chosen in a sheet`() {
        server.answer("POST /v1/company/ownership/backup", """{"owner_member_id":"m1","backup_member_id":"m2","i_am_owner":true}""")
        show()
        press("Backup owner")
        shoot("team-backup")
        compose.onNodeWithContentDescription("Backup owner: Nobody").performClick()
        compose.waitForIdle()
        compose.onAllNodes(hasText("Sam") and hasClickAction()).onLast().performClick()
        waitToSend()
        assertTrue(server.sent.single(), "m2" in server.sent.single())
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
    fun `the owner shows results for each person, and a refusal puts the switch back`() {
        show()
        val results = compose.onNode(isToggleable() and hasText("Show results for each person"))
        results.assertIsOff().performClick()
        waitToSend()
        assertEquals("""PATCH /v1/company {"response_stats_per_member":true}""", server.sent.single())
        compose.waitUntil(10_000) { compose.waitForIdle(); messages.isNotEmpty() }
        results.assertIsOff()
    }

    @Test
    fun `a crew of one has nobody to compare, and only the owner decides`() {
        team(person("m1", "Dana", "owner", userId = viewer.user_id), person("m3", "Alex", "member", gone = "2026-06-01T00:00:00Z"))
        show()
        assertTrue(!isShown("Show results for each person"))
    }

    @Test
    fun `an admin is not offered the results of each person`() {
        show(role = "admin")
        assertTrue(!isShown("Show results for each person"))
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
        val members = compose.onNodeWithText("Dana (you)").fetchSemanticsNode().boundsInRoot.top
        assertTrue("the handover comes before the members", notice < members)
    }
}
