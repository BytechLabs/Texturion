package com.loonext.android.features.settings

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.MoneyBack
import com.loonext.android.core.model.SubscriptionStatus
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val ACTION = "Get my money back"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h900dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class MoneyBackCardTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var refreshes = 0

    private val company = CompanyView(
        id = "co_1",
        name = "Harbour Painting",
        country = "US",
        us_texting_enabled = true,
        requested_area_code = "415",
        timezone = "America/Los_Angeles",
        subscription_status = SubscriptionStatus.ACTIVE,
        plan = "pro",
        billing_currency = "usd",
        billing_writes_enabled = true,
        current_period_end = "2026-04-01T17:00:00Z",
        created_at = "2026-03-01T17:00:00Z",
        updated_at = "2026-03-01T17:00:00Z",
        money_back = MoneyBack("2026-03-31T17:00:00Z", null),
    )

    private fun show(company: CompanyView = this.company) {
        server.answer("GET /v1/billing/pause", """{"eligible":false,"reason":"not_provisioned"}""")
        server.answer("GET /v1/billing/modules", """{"modules":[]}""")
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = {},
        )
        compose.setContent {
            LoonextTheme {
                Surface(color = MaterialTheme.colorScheme.background) {
                    Column(
                        Modifier.verticalScroll(rememberScrollState()).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        BillingSection(scope, company, onRefreshCompany = { refreshes++ })
                    }
                }
            }
        }
    }

    private fun asks() = server.sent.count { it.contains("money-back") }

    private fun confirm() {
        compose.onNodeWithText(ACTION).performScrollTo().performClick()
        assertEquals(0, asks())
        compose.waitForIdle()
        save("money-back-confirm", compose.pictureOfAllWindows())
        compose.onNode(hasText(ACTION) and hasClickAction() and hasAnyAncestor(isDialog())).performClick()
    }

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodes(hasText(text, substring = true) and isEnabled()).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `one confirmation asks for it, and the plan says so instead of the next bill`() {
        server.answer(
            "POST /v1/billing/money-back",
            """{"money_back":{"until":"2026-03-31T17:00:00.000Z","asked_at":"2026-03-10T17:00:00.000Z"}}""",
        )
        show()
        waitFor("Switch to Starter")
        compose.onNodeWithText("Next bill", substring = true).assertExists()
        compose.onNodeWithText("until March 31, 2026", substring = true, ignoreCase = true).assertExists()
        shoot("money-back")
        confirm()
        waitFor("You asked for your money back on March 10, 2026.")
        assertEquals(1, asks())
        assertEquals(1, refreshes)
        assertEverythingAboutKeepingThePlanIsGone()
        shoot("money-back-asked")
    }

    @Test
    fun `once the plan is over, the request has a card of its own`() {
        show(
            company.copy(
                subscription_status = SubscriptionStatus.CANCELED,
                canceled_at = "2026-03-11T17:00:00Z",
                money_back = MoneyBack("2026-03-31T17:00:00Z", "2026-03-10T17:00:00Z"),
            ),
        )
        compose.onNodeWithText("Money-back guarantee").assertExists()
        waitFor("You asked for your money back on March 10, 2026.")
    }

    private fun assertEverythingAboutKeepingThePlanIsGone() {
        for (words in listOf(ACTION, "Money-back guarantee", "Next bill", "Switch to Starter", "Continue to cancel")) {
            assertEquals(words, 0, compose.onAllNodesWithText(words, substring = true).fetchSemanticsNodes().size)
        }
    }

    @Test
    fun `a request that did not go out is said, and can be sent again`() {
        server.answers["POST /v1/billing/money-back"] = MockResponse(
            code = 409,
            body = """{"error":{"code":"conflict","message":"Not right now."}}""",
        )
        show()
        confirm()
        waitFor("Not right now.")
        assertEquals(0, refreshes)
        compose.onNode(hasText(ACTION) and hasClickAction() and hasAnyAncestor(isDialog()) and isEnabled()).assertExists()
    }

    private fun shoot(name: String) {
        compose.waitForIdle()
        save(name, compose.onRoot().captureToImage().asAndroidBitmap())
    }

    private fun save(name: String, picture: Bitmap) {
        val out = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        out.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
