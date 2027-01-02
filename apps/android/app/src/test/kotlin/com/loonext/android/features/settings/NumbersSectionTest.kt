package com.loonext.android.features.settings

import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.NumberNeed
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.core.model.RejectionDomain
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.core.model.explainRejection
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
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

/** Settings > Numbers as an owner sees it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class NumbersSectionTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var openedPlans = false
    private var onHold = emptyList<PhoneNumberSummary>()

    @Before
    fun emptyAnswers() {
        listOf("port-requests", "text-enablements", "lead-sources").forEach { server.answer("GET /v1/$it", page()) }
        server.answer("GET /v1/registration", """{"brand":null,"campaign":null}""")
    }

    private fun page(vararg rows: String) = """{"data":[${rows.joinToString()}],"next_cursor":null}"""

    private fun number(
        e164: String,
        source: String = "provisioned",
        hasOwnSettings: Boolean = false,
        status: String = "active",
    ) =
        """{"id":"n$e164","status":"$status","country":"CA","number_e164":"$e164","source":"$source",
            "has_own_settings":$hasOwnSettings,"created_at":"2026-01-01T00:00:00Z"}"""

    private fun show(
        plan: String,
        vararg numbers: String,
        role: String = "owner",
        fromBanner: String? = null,
        textsUs: Boolean = false,
        buttonColor: String? = null,
        buttonSide: String? = null,
    ) {
        server.answer("GET /v1/numbers", page(*numbers))
        val company = CompanyView(
            id = "co_1",
            name = "Northside Plumbing",
            country = "CA",
            us_texting_enabled = textsUs,
            widget_color = buttonColor,
            widget_side = buttonSide,
            requested_area_code = "416",
            timezone = "America/Toronto",
            subscription_status = SubscriptionStatus.ACTIVE,
            plan = plan,
            billing_currency = "usd",
            created_at = "2026-01-01T00:00:00Z",
            updated_at = "2026-01-01T00:00:00Z",
            numbers = onHold,
            needs_you = fromBanner?.let { NumberNeed(kind = "transfer_rejected", number = it) },
        )
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = role,
            showMessage = {},
        )
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalSettingsAnchor provides fromBanner?.let { NEEDS_YOU_ANCHOR }) {
                    Column(Modifier.verticalScroll(rememberScrollState())) {
                        NumbersSection(
                            scope,
                            company,
                            onRefreshCompany = {},
                            onOpenPlans = { openedPlans = true },
                            onOpenHelp = {},
                        )
                    }
                }
            }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        compose.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()
    }

    /** Press the number, which opens what can be done with it. */
    private fun open(number: String) {
        waitFor(number)
        compose.onNode(hasText(number) and hasClickAction()).performScrollTo().performClick()
        compose.waitForIdle()
    }

    @Test
    fun `one number shows no settings that repeat the workspace's`() {
        show("starter", number("+14165550142"))
        open("(416) 555-0142")
        waitFor("Who can use this number")
        compose.onNodeWithText("How this number answers").assertDoesNotExist()
        compose.onNodeWithText("When this number is open").assertDoesNotExist()
    }

    @Test
    fun `an approved registration is one line`() {
        server.answer(
            "GET /v1/registration",
            """{"brand":{"kind":"brand","status":"approved"},
                "campaign":{"kind":"campaign","status":"approved","approved_at":"2026-11-22T16:00:00Z"}}""",
        )
        show("starter", number("+14165550142"), textsUs = true)
        waitFor("Approved Nov 22, 2026")
        compose.onNodeWithText("US texting registration").assertExists()
        compose.onNodeWithText("US carriers must approve", substring = true).assertDoesNotExist()
    }

    @Test
    fun `the website button is one row, and asks for its code when it is opened`() {
        server.answer("GET /v1/company/widget-key", """{"widget_key":"wk_1"}""")
        show("starter", number("+14165550142"), buttonColor = "#f57c00", buttonSide = "left")
        waitFor("Text us button for your website")
        assertFalse("GET /v1/company/widget-key" in server.asked)
        compose.onNodeWithText("Text us button for your website").performScrollTo().performClick()
        waitFor("Copy")
        compose.onNodeWithText("wk_1", substring = true).assertExists()
        // What was picked on the website comes with the line.
        compose.onNodeWithText("data-accent=\"#f57c00\" data-side=\"left\"", substring = true).assertExists()
        compose.onNodeWithText("Which number website messages land on").assertDoesNotExist()
        compose.keepPicture("website-button")

        // Most crews have somebody else for their website, who needs more than the bare line.
        compose.onNodeWithText("Share").performScrollTo().performClick()
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            shadowOf(compose.activity).peekNextStartedActivity() != null
        }
        val message = shadowOf(compose.activity).nextStartedActivity
            .getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)!!
            .getStringExtra(Intent.EXTRA_TEXT)!!
        assertTrue(message, message.startsWith("Can you add this code to our website"))
        assertTrue(message, "data-key=\"wk_1\"" in message)
    }

    @Test
    fun `the code people scan to text a number is shared as a picture`() {
        show("starter", number("+14165550142"), number("+14165550177"))
        waitFor("QR code to text you")
        compose.onNodeWithText("QR code to text you").performScrollTo().performClick()
        waitFor("Share picture")
        compose.onNodeWithContentDescription("QR code that starts a text to (416) 555-0142").assertExists()
        compose.keepPicture("text-code")
        compose.onNodeWithText("Share picture").performScrollTo().performClick()
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            shadowOf(compose.activity).peekNextStartedActivity() != null
        }
        val sent = shadowOf(compose.activity).nextStartedActivity
            .getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)!!
        assertEquals("image/png", sent.type)
        assertEquals("qr-code-4165550142.png", sent.clipData!!.getItemAt(0).uri.lastPathSegment)
    }

    @Test
    fun `the code people scan to text a number is shared as a picture`() {
        show("starter", number("+14165550142"), number("+14165550177"))
        waitFor("QR code to text you")
        compose.onNodeWithText("QR code to text you").performScrollTo().performClick()
        waitFor("Share picture")
        compose.onNodeWithContentDescription("QR code that starts a text to (416) 555-0142").assertExists()
        compose.keepPicture("text-code")
        compose.onNodeWithText("Share picture").performScrollTo().performClick()
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            shadowOf(compose.activity).peekNextStartedActivity() != null
        }
        val sent = shadowOf(compose.activity).nextStartedActivity
            .getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)!!
        assertEquals("image/png", sent.type)
        assertEquals("qr-code-4165550142.png", sent.clipData!!.getItemAt(0).uri.lastPathSegment)
    }

    @Test
    fun `one number keeps the settings it already has`() {
        show("starter", number("+14165550142", hasOwnSettings = true))
        open("(416) 555-0142")
        waitFor("How this number answers")
    }

    @Test
    fun `a landline is taken off texting, not released`() {
        show("pro", number("+14165550142"), number("+14165550143", source = "hosted"))
        open("(416) 555-0143")
        waitFor("Remove texting")
        compose.onNodeWithText("Release").assertDoesNotExist()
    }

    private fun answerSources(vararg rows: String) = server.answer("GET /v1/lead-sources", page(*rows))

    private fun source(id: String, name: String, onNumber: String? = null) =
        """{"id":"$id","name":"$name","created_at":"2026-01-01T00:00:00Z","archived_at":null,
            "number_ids":[${onNumber?.let { "\"n$it\"" }.orEmpty()}]}"""

    private val source = "Where its customers come from"

    @Test
    fun `a number says where its customers come from, and changes there`() {
        answerSources(source("s1", "Truck", onNumber = "+14165550142"), source("s2", "Google"))
        server.answer("PATCH /v1/numbers/n+14165550143/identity", "{}")
        show("pro", number("+14165550142"), number("+14165550143"))
        open("(416) 555-0143")
        waitFor("Not tracked")
        compose.onNodeWithText(source).performScrollTo().performClick()
        waitFor("Its calls and texts are counted for you.")
        answerSources(source("s1", "Truck"), source("s2", "Google", onNumber = "+14165550143"))
        compose.onNodeWithText("Google").performClick()
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.size == 1 }
        assertEquals(
            listOf("""PATCH /v1/numbers/n+14165550143/identity {"lead_source_id":"s2"}"""),
            server.sent.toList(),
        )
        // Back on the number, which now names it.
        waitFor("Who can use this number")
        compose.onNodeWithText("Google").assertExists()
    }

    @Test
    fun `a new place is added where a number needs it`() {
        server.answer("POST /v1/lead-sources", source("s1", "Truck"))
        server.answer("PATCH /v1/numbers/n+14165550142/identity", "{}")
        show("pro", number("+14165550142"), number("+14165550143"))
        open("(416) 555-0142")
        waitFor(source)
        compose.onNodeWithText(source).performScrollTo().performClick()
        waitFor("Truck")
        compose.onNodeWithText("Truck").performClick()
        compose.waitUntil(10_000) { compose.waitForIdle(); server.sent.size == 2 }
        assertEquals(
            """PATCH /v1/numbers/n+14165550142/identity {"lead_source_id":"s1"}""",
            server.sent.toList().last(),
        )
    }

    @Test
    fun `the only number isn't asked where its customers come from`() {
        answerSources(source("s1", "Truck"))
        show("starter", number("+14165550142"))
        waitFor("Truck")
        open("(416) 555-0142")
        waitFor("Who can use this number")
        compose.onNodeWithText(source).assertDoesNotExist()
    }

    private fun hold(e164: String) {
        onHold = listOf(
            PhoneNumberSummary(
                id = "n$e164", status = "suspended", country = "CA", number_e164 = e164,
                created_at = "2026-01-01T00:00:00Z",
            ),
        )
        server.answer(
            "GET /v1/billing/held-numbers",
            """{"plan":"starter","included":1,"paid_extras":0,"allowance":1,"max_total":2,
                "reason":"over_plan_allowance","held":[{"id":"n$e164","number_e164":"$e164"}],
                "extra_number_cents":500,"extra_number_currency":"usd","can_reinstate":true,"can_upgrade":true}""",
        )
    }

    @Test
    fun `a number on hold offers itself back first, and giving it up last`() {
        hold("+14165550145")
        show("starter", number("+14165550142"), number("+14165550145", status = "suspended"))
        waitFor("On hold")
        compose.waitUntil(10_000) { compose.waitForIdle(); "GET /v1/billing/held-numbers" in server.asked }
        open("(416) 555-0145")
        waitFor("Bring it back for \$5/mo")
        compose.onNodeWithText("Your plan covers fewer numbers", substring = true).assertExists()
        fun top(text: String) = compose.onNodeWithText(text).fetchSemanticsNode().positionInRoot.y
        assertTrue(top("Bring it back for \$5/mo") < top("Upgrade to Pro"))
        assertTrue(top("Upgrade to Pro") < top("Release"))
        compose.onNodeWithText("Bring it back for \$5/mo").performClick()
        waitFor("Bring (416) 555-0145 back?")
        compose.onNodeWithText("Release").assertDoesNotExist()
    }

    @Test
    fun `a member is told who can bring a number back`() {
        hold("+14165550145")
        show("starter", number("+14165550142"), number("+14165550145", status = "suspended"), role = "member")
        open("(416) 555-0145")
        compose.onNodeWithText("Ask an owner or admin to bring it back.", substring = true).assertExists()
        compose.onNodeWithText("See how to bring it back").assertDoesNotExist()
    }

    @Test
    fun `with a number free all three ways are offered`() {
        show("pro", number("+14165550142"))
        waitFor("Get a new number")
        compose.onNodeWithText("Bring your existing number").assertExists()
        compose.onNodeWithText("Add texting to a landline").assertExists()
        compose.onNodeWithText("See plans").assertDoesNotExist()
    }

    @Test
    fun `with none free the two that would be refused are not`() {
        show("starter", number("+14165550142"))
        waitFor("Get a new number")
        compose.onNodeWithText("Bring your existing number").assertDoesNotExist()
        compose.onNodeWithText("Add texting to a landline").assertDoesNotExist()
        compose.onNodeWithText("See plans").performScrollTo().performClick()
        assertTrue(openedPlans)
    }

    @Test
    fun `a finished transfer leaves only its number`() {
        server.answer(
            "GET /v1/port-requests",
            page(
                """{"id":"p1","phone_e164":"+14165550142","country":"CA","status":"ported",
                    "messaging_port_status":"ported"}""",
            ),
        )
        show("pro", number("+14165550142", source = "ported"))
        waitFor("(416) 555-0142")
        compose.onAllNodesWithText("(416) 555-0142").assertCountEquals(1)
        compose.onNodeWithText("Number switched").assertDoesNotExist()
    }

    private fun port(status: String, vararg more: String, e164: String = "+14165550144", documents: Boolean = true) {
        val row = listOf(
            """"id":"p$e164","phone_e164":"$e164","country":"CA","status":"$status"""",
            """"entity_name":"Northside Painting Ltd","auth_person_name":"Dana Chen"""",
            """"service_street":"12 King St W","service_locality":"Toronto"""",
            """"service_admin_area":"ON","service_postal_code":"M5H 1A1","has_account_number":true""",
            """"has_loa":$documents,"has_invoice":$documents""",
        ) + more
        server.answer("GET /v1/port-requests", page("{${row.joinToString()}}"))
    }

    private val stuck = """"rejection_reason":"ACCOUNT_NUMBER_MISMATCH""""

    @Test
    fun `a transfer under way says where it is, and the advice waits for its date`() {
        port("in-process")
        show("pro", number("+14165550142"))
        open("(416) 555-0144")
        compose.onNodeWithText("Keep your old service", substring = true).assertDoesNotExist()
    }

    @Test
    fun `a transfer with a date says when, and what to do until then`() {
        port("foc-date-confirmed", """"foc_date":"2026-12-29T17:00:00Z"""")
        show("pro", number("+14165550142"))
        waitFor("Tuesday, December 29")
        compose.onNodeWithText("Moving").assertExists()
        compose.onNodeWithText("Action needed").assertDoesNotExist()
        open("(416) 555-0144")
        compose.onNodeWithText("Keep your old service", substring = true).assertExists()
    }

    @Test
    fun `a stuck transfer says what is wrong, and is fixed in one form`() {
        port("exception", stuck)
        show("pro", number("+14165550142"))
        val reason = explainRejection(RejectionDomain.PORT, "ACCOUNT_NUMBER_MISMATCH")!!
        waitFor(reason.what)
        compose.onNodeWithText(reason.fix).assertDoesNotExist()
        open("(416) 555-0144")
        compose.onNodeWithText(reason.fix).assertExists()
        compose.onNodeWithText("Get help from us").assertDoesNotExist()
        compose.onNodeWithText("Fix and resubmit").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        val form = WindowReader(compose)
        form.waitUntil("the form") { form.shows("Resubmit") }
        assertFalse("only what was refused shows", form.shows("Recent bill", partly = true) || form.shows("City"))
        form.waitUntil("the cursor in the field that was wrong") { form.hasFocus(reason.fix) }
        assertFalse(form.shows("Cancel transfer"))
        form.press("Other details")
        assertTrue(form.shows("Recent bill", partly = true) && form.shows("City", partly = true))
        assertFalse(form.shows("leave blank", partly = true))
        assertFalse("nobody is choosing a file", form.shows("up to 10 MB", partly = true))
        assertFalse("the same wrong number would go out", form.canPress("Resubmit"))
    }

    @Test
    fun `a refused paper has to be sent again`() {
        port("exception", """"rejection_reason":"LOA_SIGNATURE_INVALID"""")
        show("pro", number("+14165550142"))
        open("(416) 555-0144")
        compose.onNodeWithText("Fix and resubmit").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        val form = WindowReader(compose)
        form.waitUntil("the form") { form.shows("Resubmit") }
        assertTrue(form.shows("No file chosen", partly = true))
        assertTrue(form.shows("up to 10 MB", partly = true))
        assertTrue(form.shows("Download the Canadian authorization template"))
        assertFalse(form.shows("Account number", partly = true))
        form.press("Other details")
        assertTrue("the account number wasn't refused", form.shows("leave blank", partly = true))
        assertFalse(form.canPress("Resubmit"))
    }

    @Test
    fun `cancelling closes the details and asks`() {
        port("exception", stuck, """"submission_count":2""")
        show("pro", number("+14165550142"))
        open("(416) 555-0144")
        compose.onNodeWithText("Get help from us").assertExists()
        compose.onNodeWithText("Cancel transfer").performScrollTo().performClick()
        waitFor("Cancel this transfer?")
        compose.onNodeWithText("Get help from us").assertDoesNotExist()
    }

    @Test
    fun `the banner's button opens the transfer it names`() {
        port("exception", stuck)
        show("pro", number("+14165550142"), fromBanner = "+14165550144")
        waitFor("Fix and resubmit")
    }

    @Test
    fun `a transfer not sent yet waits for its two files`() {
        port("draft", documents = false)
        show("pro", number("+14165550142"))
        open("(416) 555-0144")
        compose.onNodeWithText("Submit transfer").assertIsNotEnabled()
        compose.onNodeWithContentDescription("Choose file: Recent bill").assertExists()
    }

    private fun landline(status: String, vararg more: String, documents: Boolean = false) {
        val row = listOf(
            """"id":"o1","phone_e164":"+14165550177","country":"CA","status":"$status"""",
            """"has_loa":$documents,"has_bill":$documents""",
        ) + more
        server.answer("GET /v1/text-enablements", page("{${row.joinToString()}}"))
    }

    @Test
    fun `a landline that needs papers is one row, and opens what to send`() {
        landline("pending")
        show("pro", number("+14165550142"))
        waitFor("Add your authorization and a recent bill")
        compose.onNodeWithText("Action needed").assertExists()
        compose.onNodeWithText("Upload bill").assertDoesNotExist()
        compose.onNodeWithText("Stop adding texting").assertDoesNotExist()
        open("(416) 555-0177")
        compose.onNodeWithText("Upload bill").assertExists()
        compose.onNodeWithText("Call with a code").assertDoesNotExist()
        compose.onNodeWithText("Verify you own this number").performScrollTo().performClick()
        waitFor("Call with a code")
        compose.onNodeWithText("Upload bill").assertDoesNotExist()
        compose.onNodeWithText("Verification code").assertDoesNotExist()
    }

    @Test
    fun `a landline with the carrier waits last, and asks before it stops`() {
        landline("in-progress", documents = true)
        show("pro", number("+14165550142"))
        waitFor("Waiting for your current carrier")
        fun top(text: String) = compose.onNodeWithText(text).fetchSemanticsNode().positionInRoot.y
        assertTrue(top("(416) 555-0142") < top("(416) 555-0177"))
        compose.onNodeWithText("Action needed").assertDoesNotExist()
        open("(416) 555-0177")
        compose.onNodeWithText("Upload bill").assertDoesNotExist()
        compose.onNodeWithText("Stop adding texting").performScrollTo().performClick()
        waitFor("Stop adding texting to (416) 555-0177?")
    }

    @Test
    fun `the banner's button opens the landline it names`() {
        landline("failed", documents = true)
        show("pro", number("+14165550142"), fromBanner = "+14165550177")
        waitFor("Resubmit")
    }

    @Test
    fun `a member is not offered another number`() {
        show("pro", number("+14165550142"), role = "member")
        waitFor("(416) 555-0142")
        compose.onNodeWithText("Get a new number").assertDoesNotExist()
        open("(416) 555-0142")
        compose.onNodeWithText("Release").assertDoesNotExist()
    }

    @Test
    fun `the number that waits for somebody comes first and says so`() {
        server.answer(
            "GET /v1/port-requests",
            page(
                """{"id":"p1","phone_e164":"+14165550143","country":"CA","status":"in-process"}""",
                """{"id":"p2","phone_e164":"+14165550144","country":"CA","status":"exception",
                    "rejection_reason":"ACCOUNT_NUMBER_MISMATCH"}""",
            ),
        )
        show("pro", number("+14165550142"))
        waitFor("Action needed")
        fun top(text: String) = compose.onNodeWithText(text).fetchSemanticsNode().positionInRoot.y
        assertTrue(top("(416) 555-0144") < top("(416) 555-0142"))
        assertTrue(top("(416) 555-0142") < top("(416) 555-0143"))
        compose.onAllNodesWithText("Action needed").assertCountEquals(1)
        compose.onAllNodesWithText("Moving").assertCountEquals(1)
        compose.onNodeWithText("ACCOUNT_NUMBER_MISMATCH", substring = true).assertDoesNotExist()
    }
}
