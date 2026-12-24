package com.loonext.android.features.settings

import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.lifecycle.Lifecycle
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.PrepayOffer
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val OFFER_LINE =
    "Pay $417 now instead of $534 over 12 months. That's about $1.14 a day, and you save $117."
private const val PAID_LINE = "Your plan is paid until March 4, 2027"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class PrepaidYearCardTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun show(canBuy: Boolean = true) {
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = {},
        )
        compose.setContent { LoonextTheme { Column { PrepaidYearCard(scope, canBuy) } } }
    }

    private fun answer(eligible: Boolean = true, open: String = "null") = server.answer(
        "GET /v1/billing/prepay",
        """{"eligible":$eligible,"reason":null,"price_cents":41700,"monthly_cents":4450,
           "currency":"cad","months":12,"open":$open}""",
    )

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodes(hasText(text) and isEnabled()).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `Stripe opens in the browser and the year shows on the way back`() {
        answer()
        server.answer("POST /v1/billing/prepay", """{"url":"https://stripe.test/pay"}""")
        show()
        waitFor(OFFER_LINE)
        compose.onNodeWithText("Pay $417").performClick()
        val app = shadowOf(compose.activity.application)
        compose.waitUntil(10_000) { compose.waitForIdle(); app.peekNextStartedActivity() != null }
        val opened = app.nextStartedActivity
        assertEquals(Intent.ACTION_VIEW, opened.action)
        assertEquals("https://stripe.test/pay", opened.dataString)
        assertEquals(listOf("POST /v1/billing/prepay?return_to=android {}"), server.sent.toList())

        compose.activityRule.scenario.moveToState(Lifecycle.State.STARTED)
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        answer(eligible = false, open = """{"plan":"starter","granted_through":"2027-03-04T12:00:00Z"}""")
        compose.mainClock.advanceTimeBy(2_500)
        waitFor(PAID_LINE)
        compose.onNodeWithText("Extra texts, extra numbers and add-ons are still billed each month.").assertIsDisplayed()
        assertEquals(0, compose.onAllNodesWithText("Pay $417").fetchSemanticsNodes().size)
    }

    @Test
    fun `a refusal is said beside the button`() {
        answer()
        server.answers["POST /v1/billing/prepay"] = MockResponse(
            code = 409,
            body = """{"error":{"code":"conflict","message":"You have a plan change waiting."}}""",
        )
        show()
        waitFor("Pay $417")
        compose.onNodeWithText("Pay $417").performClick()
        waitFor("You have a plan change waiting.")
        waitFor("Pay $417")
    }

    @Test
    fun `nothing is sold while buying is off`() {
        answer()
        show(canBuy = false)
        compose.waitUntil(10_000) { compose.waitForIdle(); "GET /v1/billing/prepay" in server.asked }
        compose.waitForIdle()
        assertEquals(0, compose.onAllNodesWithText("Pay for a year").fetchSemanticsNodes().size)
    }

    @Test
    fun `an offer needs a yes, two prices and a saving`() {
        val offer = PrepayOffer(eligible = true, price_cents = 29_000, monthly_cents = 2_900, currency = "usd")
        assertEquals(PrepaidYearFigures(29_000, 34_800, 5_800, 79, BillingCurrency.USD), prepaidYearFigures(offer))
        assertNull(prepaidYearFigures(offer.copy(eligible = false)))
        assertNull(prepaidYearFigures(offer.copy(price_cents = null)))
        assertNull(prepaidYearFigures(offer.copy(monthly_cents = null)))
        assertNull(prepaidYearFigures(offer.copy(price_cents = 34_800)))
    }
}
