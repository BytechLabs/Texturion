package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.AskedQuestion
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.DayHours
import com.loonext.android.core.model.HoursException
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.core.net.ApiClient
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Instant
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The cards on Business hours and Automatic texts: what saves, when, and what stays hidden. */
private const val DANA =
    """{"id":"m-1","user_id":"user-1","role":"owner","created_at":"2026-01-01T00:00:00Z","display_name":"Dana"}"""
private fun daysAhead(days: Long) = Instant.now().plus(days, ChronoUnit.DAYS).toString()

private const val TWO_MEMBERS =
    """$DANA,{"id":"m-2","user_id":"user-2","role":"member","created_at":"2026-01-01T00:00:00Z","display_name":"Sam"}"""
private const val ONE_SHIFT =
    """{"id":"s-1","user_id":"user-1","starts_at":"2020-01-01T00:00:00Z","ends_at":"2099-01-01T00:00:00Z"}"""

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class HoursCardsTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private lateinit var server: MockWebServer
    private lateinit var graph: AppGraph
    private val patches = CopyOnWriteArrayList<String>()
    private var hoursOpened = 0

    @Volatile private var members = DANA
    @Volatile private var shifts = "[]"
    @Volatile private var isSaving = true
    private val shiftBodies = CopyOnWriteArrayList<String>()
    private val said = CopyOnWriteArrayList<String>()
    private var company by mutableStateOf(
        CompanyView(
            id = "c1",
            name = "Northside Plumbing",
            country = "CA",
            us_texting_enabled = false,
            requested_area_code = "416",
            timezone = "America/Toronto",
            subscription_status = SubscriptionStatus.ACTIVE,
            emergency_effective_keywords = listOf("URGENT", "SOS"),
            created_at = "2026-01-01T00:00:00Z",
            updated_at = "2026-01-01T00:00:00Z",
        ),
    )

    private fun router() = object : Dispatcher() {
        override fun dispatch(request: RecordedRequest): MockResponse =
            when ("${request.method} ${request.url.encodedPath}") {
                "PATCH /v1/company" -> if (!isSaving) MockResponse(code = 503, body = "{}") else {
                    val patch = request.body?.utf8().orEmpty()
                    patches += patch
                    MockResponse(body = JsonObject(companyJson() + Json.parseToJsonElement(patch).jsonObject).toString())
                }
                "GET /v1/members" -> MockResponse(body = """{"data":[$members]}""")
                "GET /v1/on-call" -> MockResponse(body = """{"data":$shifts}""")
                "POST /v1/on-call" -> {
                    shiftBodies += request.body?.utf8().orEmpty()
                    MockResponse(code = 201, body = """{"data":{"id":"s-9",${shiftBodies.last().drop(1)}}""")
                }
                "DELETE /v1/on-call/s-1" -> {
                    shifts = "[]"
                    MockResponse(code = 204)
                }
                else -> MockResponse(code = 404, body = "{}")
            }
    }

    private fun companyJson(): JsonObject =
        Json.encodeToJsonElement(CompanyView.serializer(), company).jsonObject

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = router()
        server.start()
        graph = AppGraph(ApplicationProvider.getApplicationContext())
    }

    @After
    fun tearDown() {
        server.close()
    }

    private class FakeSessions : SessionSource {
        private val flow = MutableStateFlow<Session?>(
            Session(
                accessToken = "token-1",
                refreshToken = "refresh-1",
                expiresAt = System.currentTimeMillis() / 1000 + 3600,
                userId = "user-1",
                email = "owner@example.com",
            ),
        )

        override val session = flow
        override suspend fun current(): Session? = flow.value
        override suspend fun save(session: Session) {
            flow.value = session
        }

        override suspend fun clear() {
            flow.value = null
        }
    }

    private fun render(
        role: String = MemberRole.OWNER,
        card: @Composable (SettingsScope) -> Unit = {
            AwayReplyCard(it, company, { next -> company = next }, onOpenHours = { hoursOpened += 1 })
        },
    ) {
        val scope = SettingsScope(
            graph = graph,
            repo = SettingsRepository(
                ApiClient(
                    http = OkHttpClient(),
                    baseUrl = server.url("/").toString().trimEnd('/'),
                    sessionStore = FakeSessions(),
                    supabaseAuth = SupabaseAuth(
                        client = OkHttpClient(),
                        supabaseUrl = server.url("/gotrue").toString(),
                        publishableKey = "pk",
                    ),
                ),
            ),
            companyId = "c1",
            me = Me(user_id = "user-1", display_name = "Dana", memberships = emptyList()),
            role = role,
            showMessage = { said += it },
        )
        compose.setContent {
            LoonextTheme {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) { card(scope) }
            }
        }
    }

    private fun en(key: String) = AppStrings.translate(MessageLocale.EN, key)

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    private fun boxes(label: String) =
        compose.onAllNodesWithContentDescription(label).fetchSemanticsNodes().size

    /** Wall-clock wait: the network here is real, and off the compose clock. */
    private fun awaitUntil(what: String, check: () -> Boolean) {
        val deadline = System.currentTimeMillis() + 30_000
        while (System.currentTimeMillis() < deadline) {
            compose.waitForIdle()
            if (check()) return
            Thread.sleep(10)
        }
        throw AssertionError("timed out waiting for $what")
    }

    /** Not by its place: a card above it that loads late moves it between finding and touching. */
    private fun press(text: String) {
        compose.onNodeWithText(text).performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
    }

    private fun awaitPatch(expected: String) {
        awaitUntil("a save") { patches.isNotEmpty() }
        assertEquals(listOf(expected), patches.toList())
    }

    @Test
    fun `the away reply saves as soon as it is switched on, then shows its message`() {
        render()
        assertEquals(0, boxes(en("settings.awayMessageLabel")))

        press(en("settings.awayEnable"))

        awaitPatch("""{"away_enabled":true}""")
        assertEquals(1, boxes(en("settings.awayMessageLabel")))
    }

    @Test
    fun `a card's name opens and shuts it, and leaves its switch alone`() {
        company = company.copy(away_enabled = true)
        render()
        press(en("settings.awayEnable"))
        assertEquals(1, boxes(en("settings.awayMessageLabel")))
        press(en("settings.awayEnable"))
        assertEquals(0, boxes(en("settings.awayMessageLabel")))
        assertEquals(0, patches.size)
    }

    @Test
    fun `an away reply that names a word nobody is alerted about says so on the shut card`() {
        val message = "In an emergency, reply HELPME."
        company = company.copy(away_enabled = true, away_message = message)
        render()
        val warning = awayEmergencyNotice(true, message, company.effectiveEmergencyWords)
        assertEquals(1, count(warning!!.text))
    }

    @Test
    fun `the away message saves as it is typed`() {
        company = company.copy(away_enabled = true, away_message = "Back at eight. In an emergency, reply URGENT.")
        render()
        compose.openCard()

        compose.onNodeWithText(company.away_message!!).performScrollTo()
            .performTextReplacement("Back at nine. In an emergency, reply URGENT.")

        awaitPatch("""{"away_message":"Back at nine. In an emergency, reply URGENT."}""")
        awaitUntil("the word Saved") {
            compose.onAllNodesWithText(en("common.saved"), substring = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test
    fun `the last words typed are saved when the screen is left at once`() {
        var isOpen by mutableStateOf(true)
        company = company.copy(mctb_enabled = true, mctb_message = "Call you back soon.")
        render { if (isOpen) MissedCallTextCard(it, company) { next -> company = next } }
        compose.openCard()

        compose.onNodeWithText("Call you back soon.").performScrollTo()
            .performTextReplacement("Text us your address.")
        isOpen = false

        awaitPatch("""{"mctb_message":"Text us your address."}""")
    }

    @Test
    fun `a switch pressed just before leaving is still saved`() {
        var isOpen by mutableStateOf(true)
        render { if (isOpen) MissedCallTextCard(it, company) { next -> company = next } }

        press(en("settings.textBackSwitch"))
        isOpen = false

        awaitPatch("""{"mctb_enabled":true}""")
        awaitUntil("the reply") { company.mctb_enabled }
    }

    @Test
    fun `an automatic text names its switch once and shows the business's name in its box`() {
        company = company.copy(mctb_enabled = true, mctb_message = "This is {business_name}.")
        render { MissedCallTextCard(it, company) { next -> company = next } }
        assertEquals(1, count(en("settings.textBackSwitch")))
        assertEquals(1, count("This is Northside Plumbing."))
    }

    private fun askingCompany(vararg questions: AskedQuestion) = company.copy(
        front_desk_enabled = true,
        front_desk_effective_questions = questions.toList(),
        front_desk_default_texts = mapOf("address" to "What's the address?", "photo" to "Could you send a photo?", "name" to "What's your name?", "other" to ""),
        front_desk_thanks = "Thanks. Northside Plumbing will get back to you.",
    )

    @Test
    fun `new customers are asked nothing until the owner says so`() {
        render { FrontDeskCard(it, company) { next -> company = next } }
        assertEquals(0, count(en("settings.frontDeskAdd")))
        press(en("settings.frontDeskLabel"))
        awaitPatch("""{"front_desk_enabled":true}""")
    }

    @Test
    fun `shut, the questions stand in one line`() {
        company = askingCompany(AskedQuestion("address", "What's the address?"), AskedQuestion("name", "What's your name?"))
        render { FrontDeskCard(it, company) { next -> company = next } }
        assertEquals(1, count("What's the address? What's your name?"))
        assertEquals(0, count(en("settings.frontDeskAdd")))
    }

    @Test
    fun `a question saves as it is typed, with the ones around it`() {
        company = askingCompany(AskedQuestion("address", "What's the address?"), AskedQuestion("name", "What's your name?"))
        render { FrontDeskCard(it, company) { next -> company = next } }
        compose.openCard()
        compose.onNodeWithText("What's the address?").performScrollTo().performTextReplacement("Where is it?")
        awaitPatch("""{"front_desk_questions":[{"kind":"address","text":"Where is it?"},{"kind":"name","text":"What's your name?"}]}""")
    }

    @Test
    fun `a question that couldn't be saved on leaving is said to be lost`() {
        var isOpen by mutableStateOf(true)
        val said = CopyOnWriteArrayList<String>()
        isSaving = false
        company = askingCompany(AskedQuestion("address", "What's the address?"))
        render {
            LaunchedEffect(Unit) { graph.taskNotices.collect { said += it.text } }
            if (isOpen) FrontDeskCard(it, company) { next -> company = next }
        }
        compose.openCard()
        compose.onNodeWithText("What's the address?").performScrollTo().performTextReplacement("Where is it?")
        isOpen = false
        awaitUntil("the notice") { said.isNotEmpty() }
        assertEquals(listOf(en("contactsTasks.saveFailed")), said.toList())
    }

    @Test
    fun `a removed question goes at once, and the last one stays`() {
        company = askingCompany(AskedQuestion("address", "What's the address?"), AskedQuestion("name", "What's your name?"))
        render { FrontDeskCard(it, company) { next -> company = next } }
        compose.openCard()
        compose.onNodeWithContentDescription("Remove “What's the address?”").performScrollTo().performClick()
        awaitPatch("""{"front_desk_questions":[{"kind":"name","text":"What's your name?"}]}""")
        assertEquals(0, boxes("Remove “What's your name?”"))
    }

    @Test
    fun `the owner's own question is asked once it has words`() {
        company = askingCompany(AskedQuestion("address", "What's the address?"))
        render { FrontDeskCard(it, company) { next -> company = next } }
        compose.openCard()
        press(en("settings.frontDeskAdd"))
        compose.onNodeWithText(en("settings.frontDeskOther")).performClick()
        compose.onNodeWithText(en("settings.frontDeskOther")).performScrollTo().performTextInput("Gas or electric?")
        awaitPatch("""{"front_desk_questions":[{"kind":"address","text":"What's the address?"},{"kind":"other","text":"Gas or electric?"}]}""")
    }

    @Test
    fun `what can be added, and what is left out`() {
        val address = AskedQuestion("address", "Where?")
        val own = AskedQuestion("other", " ")
        assertEquals(listOf("photo", "name", "other"), addableQuestions(listOf(address)))
        assertEquals(listOf("photo", "name", "other"), addableQuestions(listOf(address, own)))
        assertEquals(emptyList<String>(), addableQuestions(listOf(address, own, own)))
        assertEquals(listOf(address), writtenQuestions(listOf(address.copy(text = " Where? "), own)))
    }

    @Test
    fun `an away reply with no hours leads to the hours`() {
        company = company.copy(away_enabled = true)
        render()
        press(en("settings.afterHoursSetHours"))
        assertEquals(1, hoursOpened)
    }

    @Test
    fun `a landline whose calls ring another carrier says no text-back is sent`() {
        company = company.copy(
            numbers = listOf(
                PhoneNumberSummary(
                    id = "n1",
                    status = NumberStatus.ACTIVE,
                    country = "CA",
                    created_at = "2026-01-01T00:00:00Z",
                    source = "hosted",
                ),
            ),
        )
        render { MissedCallTextCard(it, company) { next -> company = next } }
        assertEquals(1, count(en("settings.callingHostedOnly")))
    }

    @Test
    fun `how texts wait stays folded away until it is asked for`() {
        render { AutomaticTextsSection(it, company, { next -> company = next }, onOpenHours = {}) }
        // The reminders above load on their own. When they come, the rows below move, and a press would miss.
        awaitUntil("the reminders") { count(en("settingsMore.loading")) == 0 }
        assertEquals(0, count(en("domain.autoTextsWaitTitle")))

        press(en("domain.autoTextsMore"))

        press(en("domain.autoTextsHoldRating"))
        awaitPatch("""{"hold_rating_ask_on_reply":false}""")
        assertEquals(1, count(en("domain.autoTextsWaitTitle")))
    }

    @Test
    fun `how texts wait is open for a search result inside it`() {
        render {
            CompositionLocalProvider(LocalSettingsAnchor provides "auto-text-wait") {
                AutomaticTextsSection(it, company, { next -> company = next }, onOpenHours = {})
            }
        }
        assertEquals(1, count(en("domain.autoTextsWaitTitle")))
    }

    @Test
    fun `an emergency word saves as soon as it is added`() {
        render { EmergencyCard(it, company) { next -> company = next } }
        compose.openCard()
        compose.onNodeWithText(en("settings.emergencyAddWordLabel")).performTextInput("flood")
        press(en("settings.emergencyAddWordAction"))
        awaitPatch("""{"emergency_keywords":["URGENT","SOS","FLOOD"]}""")
    }

    @Test
    fun `a card can't be shut over a word that is typed but not added`() {
        render { EmergencyCard(it, company) { next -> company = next } }
        compose.openCard()
        compose.onNodeWithText(en("settings.emergencyAddWordLabel")).performTextInput("flood")
        compose.onNodeWithText(en("settings.emergencyAlertLabel")).performClick()
        assertEquals(1, count("SOS"))
    }

    @Test
    fun `an emergency word goes when it is pressed, but never the last one`() {
        company = company.copy(emergency_effective_keywords = listOf("URGENT"))
        render { EmergencyCard(it, company) { next -> company = next } }
        compose.openCard()
        press("URGENT")
        awaitUntil("the reason") { count(en("settings.emergencyKeepOneWord")) == 1 }
        assertEquals(0, patches.size)

        company = company.copy(emergency_effective_keywords = listOf("URGENT", "SOS"))
        awaitUntil("both words") { count("SOS") == 1 }
        press("SOS")
        awaitPatch("""{"emergency_keywords":["URGENT"]}""")
    }

    @Test
    fun `with alerts off the words go, and an away reply that offers one is flagged`() {
        company = company.copy(
            emergency_keyword_enabled = false,
            away_enabled = true,
            away_message = "Reply URGENT and we'll call you.",
        )
        render { EmergencyCard(it, company) { next -> company = next } }
        assertEquals(0, count("SOS"))
        assertEquals(1, count(en("settings.awayEmergencyOff")))

        company = company.copy(away_enabled = false)
        awaitUntil("the warning to go") { count(en("settings.awayEmergencyOff")) == 0 }
    }

    @Test
    fun `a closure starts as today and leaves the ones that are over saved but unlisted`() {
        val over = HoursException(from = "2020-07-01", to = "2020-07-01", note = "Long ago")
        company = company.copy(business_hours_exceptions = listOf(over))
        render { ClosedDatesCard(it, company) { next -> company = next } }
        assertEquals(0, count("Long ago"))

        press(en("settings.closedDatesAdd"))
        press(en("settings.closedDatesAdd"))

        awaitUntil("the save") { company.business_hours_exceptions.size == 2 }
        val (kept, added) = company.business_hours_exceptions
        assertEquals(over, kept)
        assertEquals(added.from, added.to)
    }

    @Test
    fun `somebody alone in the workspace is not asked who is on call`() {
        render { OnCallCard(it, company) }
        awaitUntil("the on-call line") { count(en("domain.onCallAlone")) == 1 }
        assertEquals(0, count(en("settingsMore.onCallPut")))
    }

    @Test
    fun `somebody is put on call from one button, for the time that is picked`() {
        members = TWO_MEMBERS
        render { OnCallCard(it, company) }
        awaitUntil("the button") { count(en("settingsMore.onCallPut")) == 1 }
        assertEquals(1, count(en("domain.onCallNobody")))
        press(en("settingsMore.onCallPut"))
        assertEquals(1, count(en("domain.onCallNoHours")))
        compose.keepPicture("put-on-call")
        press(en("domain.onCallPresetWeek"))
        press(en("settingsMore.onCallPutConfirm"))
        awaitUntil("the shift") { shiftBodies.isNotEmpty() }
        assertTrue(shiftBodies.single().contains(""""user_id":"user-1""""))
        awaitUntil("the sheet to close") { count(en("settingsMore.onCallPutConfirm")) == 0 }
        assertTrue(said.single().startsWith("Dana is on call until "))
    }

    @Test
    fun `only people who answer customers can be put on call`() {
        members = TWO_MEMBERS.replace("owner", "read_only")
        render { OnCallCard(it, company) }
        awaitUntil("the button") { count(en("settingsMore.onCallPut")) == 1 }
        press(en("settingsMore.onCallPut"))
        press(en("settingsMore.onCallPutConfirm"))
        awaitUntil("the shift") { shiftBodies.isNotEmpty() }
        assertTrue(shiftBodies.single().contains("user-2"))
    }

    @Test
    fun `nobody on call says what an after-hours call does under the current setting`() {
        members = TWO_MEMBERS
        company = company.copy(business_hours = mapOf("mon" to DayHours("08:00", "17:00")), after_hours_calls = "on_call_only")
        render { OnCallCard(it, company) }
        awaitUntil("the rings line") { count(en("domain.onCallNobodyRings")) == 1 }
        company = company.copy(after_hours_calls = "voicemail")
        awaitUntil("the voicemail line") { count(en("domain.onCallNobodyVoicemail")) == 1 }
    }

    @Test
    fun `a shift that has not started is under its own heading`() {
        members = TWO_MEMBERS
        shifts = """[$ONE_SHIFT,{"id":"s-2","user_id":"user-2","starts_at":"${daysAhead(30)}","ends_at":"${daysAhead(31)}"}]"""
        render { OnCallCard(it, company) }
        awaitUntil("the heading") { count(en("settingsMore.onCallLater")) == 1 }
        val heading = compose.onNodeWithText(en("settingsMore.onCallLater")).getBoundsInRoot().top
        val live = compose.onNodeWithText("Dana is on call until", substring = true).getBoundsInRoot().top
        val later = compose.onNodeWithText("Sam, ", substring = true).getBoundsInRoot().top
        assertTrue(live < heading && heading < later)
    }

    @Test
    fun `a shift ends from its row`() {
        members = TWO_MEMBERS
        shifts = """[{"id":"s-1","user_id":"user-2","starts_at":"2020-01-01T00:00:00Z","ends_at":"2099-01-01T00:00:00Z"}]"""
        render { OnCallCard(it, company) }
        val row = hasText("Sam is on call until", substring = true)
        awaitUntil("the shift") { compose.onAllNodes(row).fetchSemanticsNodes().isNotEmpty() }
        assertEquals(0, count(en("domain.onCallNobody")))
        compose.onNode(row).performScrollTo().performClick()
        compose.onNode(hasText(en("settingsMore.onCallEndShift")) and hasClickAction()).performClick()
        awaitUntil("nobody on call") { count(en("domain.onCallNobody")) == 1 }
    }

    @Test
    fun `a shift that has not started is removed, not ended`() {
        members = TWO_MEMBERS
        shifts = """[{"id":"s-1","user_id":"user-2","starts_at":"${daysAhead(30)}","ends_at":"${daysAhead(31)}"}]"""
        render { OnCallCard(it, company) }
        awaitUntil("the shift") { count(en("settingsMore.onCallLater")) == 1 }
        val row = hasText("Sam, ", substring = true)
        compose.onNode(row).performScrollTo().performClick()
        compose.onNodeWithText(en("settingsMore.keepIt")).performClick()
        assertEquals(1, compose.onAllNodes(row).fetchSemanticsNodes().size)
        compose.onNode(row).performScrollTo().performClick()
        assertEquals(0, count(en("settingsMore.onCallEndShift")))
        compose.onNode(hasText(en("settingsMore.onCallRemoveShift")) and hasClickAction()).performClick()
        awaitUntil("nobody on call") { count(en("settingsMore.onCallLater")) == 0 }
    }

    @Test
    fun `a closure reads as days, with the year only when it is another one`() {
        val today = LocalDate.of(2026, 12, 23)
        fun label(from: String, to: String, locale: String) =
            closureLabel(HoursException(from = from, to = to), today, locale)
        assertEquals("Fri Dec 25", label("2026-12-25", "2026-12-25", "en"))
        assertEquals("Thu Dec 24 to Fri Jan 1 2027", label("2026-12-24", "2027-01-01", "en"))
    }

    @Test
    fun `the last day follows the first`() {
        val monday = LocalDate.of(2026, 12, 21)
        val friday = LocalDate.of(2026, 12, 25)
        assertEquals(friday, lastDayAfter(newFirst = friday, first = monday, last = monday))
        assertEquals(friday, lastDayAfter(newFirst = friday, first = monday, last = monday.plusDays(2)))
        assertEquals(friday, lastDayAfter(newFirst = monday.plusDays(1), first = monday, last = friday))
    }
}
