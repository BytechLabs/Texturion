package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.HeldNumber
import com.loonext.android.core.model.HeldNumberReason
import com.loonext.android.core.model.HeldNumbers
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The server can switch buying off in the phone apps (`billing_writes_enabled`). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp")
class BuyingSwitchTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val number = PhoneNumberSummary(
        id = "n1",
        status = NumberStatus.ACTIVE,
        country = "US",
        number_e164 = "+14155550102",
        created_at = "2026-01-01T00:00:00Z",
    )

    private val overAllowance = HeldNumbers(
        plan = "starter",
        included = 1,
        allowance = 1,
        max_total = 2,
        reason = HeldNumberReason.OVER_PLAN_ALLOWANCE,
        held = listOf(HeldNumber(id = "n1", number_e164 = "+14155550102")),
        extra_number_cents = 500,
        extra_number_currency = "usd",
        can_reinstate = true,
        can_upgrade = true,
    )

    private fun company(canBuy: Boolean) = CompanyView(
        id = "co_1",
        name = "Northside Plumbing",
        country = "US",
        us_texting_enabled = true,
        requested_area_code = "415",
        timezone = "America/Los_Angeles",
        subscription_status = SubscriptionStatus.ACTIVE,
        plan = "starter",
        billing_currency = "usd",
        billing_writes_enabled = canBuy,
        created_at = "2026-01-01T00:00:00Z",
        updated_at = "2026-01-01T00:00:00Z",
    )

    private fun show(content: @Composable (SettingsScope) -> Unit) {
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = {},
        )
        compose.setContent {
            LoonextTheme { Column(Modifier.verticalScroll(rememberScrollState())) { content(scope) } }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty()
    }

    private fun showBilling(canBuy: Boolean) {
        server.answer("GET /v1/billing/pause", """{"paused":false,"eligible":false}""")
        server.answer(
            "GET /v1/billing/modules",
            """{"modules":[{"module":"voice","enabled":false,"available":true,
               "price_cents":500,"currency":"usd"}]}""",
        )
        show { scope -> BillingSection(scope, company(canBuy), onRefreshCompany = {}) }
        // The plan card says this once it knows the plan is running, and only then
        // could it offer another plan.
        waitFor("Fair use policy")
    }

    @Test
    fun `the plan can be changed while buying is on`() {
        showBilling(canBuy = true)
        waitFor("Upgrade to Pro")
    }

    @Test
    fun `no plan change or add-on is offered while buying is off`() {
        showBilling(canBuy = false)
        compose.onNodeWithText("Upgrade to Pro").assertDoesNotExist()
        assertFalse("GET /v1/billing/modules" in server.asked)
    }

    @Test
    fun `an extra number is offered while buying is on`() {
        show { scope -> AddNumberCard(scope, company(canBuy = true), numbersInUse = 1, onOpenPlans = {}, onChanged = {}) }
        compose.onNodeWithText("Get a new number").assertExists()
    }

    @Test
    fun `no extra number is offered while buying is off`() {
        show { scope -> AddNumberCard(scope, company(canBuy = false), numbersInUse = 1, onOpenPlans = {}, onChanged = {}) }
        compose.onNodeWithText("Get a new number").assertDoesNotExist()
    }

    @Test
    fun `a number the plan includes can still be added`() {
        show { scope -> AddNumberCard(scope, company(canBuy = false), numbersInUse = 0, onOpenPlans = {}, onChanged = {}) }
        compose.onNodeWithText("Get a new number").assertExists()
    }

    @Test
    fun `a held number points at us instead of at a price`() {
        show {
            HeldNumberActions(
                company(canBuy = false), number, overAllowance,
                onBringBack = {}, onOpenPlans = {}, onOpenHelp = {},
            )
        }
        compose.onNodeWithText("Get in touch").assertExists()
        compose.onNodeWithText("Bring it back", substring = true).assertDoesNotExist()
    }
}
