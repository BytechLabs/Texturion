package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.CompanyMfaSetup
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.TeamMfaProgress
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Instant
import java.time.temporal.ChronoUnit
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class RequireTwoFactorCardTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val inTwoWeeks = Instant.now().plus(14, ChronoUnit.DAYS).toString()
    private var changes = 0

    private fun show(requiredAt: String? = null, graceUntil: String? = null, ownerHasIt: Boolean = true) {
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = {},
        )
        val company = CompanyView(
            id = "co_1",
            name = "Harbour Painting",
            country = "CA",
            us_texting_enabled = false,
            requested_area_code = "416",
            timezone = "America/Toronto",
            subscription_status = "active",
            created_at = "2026-01-01T00:00:00Z",
            updated_at = "2026-01-01T00:00:00Z",
            mfa_required_at = requiredAt,
            mfa_grace_until = graceUntil,
            mfa_setup = CompanyMfaSetup(enrolled = ownerHasIt, team = TeamMfaProgress(enrolled = 2, total = 5)),
        )
        compose.setContent {
            LoonextTheme { Column { RequireTwoFactorCard(scope, company, onChanged = { changes++ }) } }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `turning it on gives everyone two weeks and says how many are ready`() {
        server.answer("PUT /v1/company/mfa", """{"required":true,"grace_until":"$inTwoWeeks"}""")
        show()
        compose.onNode(isToggleable()).assertIsOff().performClick()
        waitFor("We email everyone the deadline")
        compose.onNodeWithText("14 days").assertIsDisplayed()
        compose.onNode(hasText("Require two-factor") and hasClickAction()).performClick()
        waitFor("Required from")
        compose.onNode(isToggleable()).assertIsOn()
        compose.onNodeWithText("2 of 5 people have set it up.", substring = true).assertIsDisplayed()
        assertEquals(listOf("""PUT /v1/company/mfa {"required":true,"grace_days":14}"""), server.sent.toList())
        assertEquals(1, changes)
    }

    @Test
    fun `with no time to set it up, it says who gets locked out`() {
        show(ownerHasIt = false)
        compose.onNode(isToggleable()).performClick()
        waitFor("14 days")
        compose.onNodeWithText("14 days").performClick()
        compose.onNodeWithText("None, starts now").performClick()
        waitFor("Anyone without it is locked out until they set it up. You don't have it yet.")
    }

    @Test
    fun `turning it off sends a code to the owner first`() {
        server.answers["PUT /v1/company/mfa"] = MockResponse(
            code = 403,
            body = """{"error":{"code":"confirmation_code_required","message":"Enter the code."}}""",
        )
        show(requiredAt = "2026-11-01T15:00:00Z", graceUntil = "2026-11-15T15:00:00Z")
        compose.onNodeWithText("Nobody gets in without it. 2 of 5 people have set it up.").assertIsDisplayed()
        compose.onNode(isToggleable()).assertIsOn().performClick()

        // Only what was sent: Compose's test never settles once a dialog holds a text field.
        compose.waitUntil(10_000) { server.sent.size == 2 }
        assertEquals(
            listOf(
                """PUT /v1/company/mfa {"required":false,"grace_days":14}""",
                """POST /v1/company/ownership/confirm-code {"action":"relax_mfa"}""",
            ),
            server.sent.toList(),
        )
    }
}
