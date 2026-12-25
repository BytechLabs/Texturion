package com.loonext.android.features.settings

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.unit.dp
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.MoneyBack
import com.loonext.android.features.tasks.TaskTestServer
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
@Config(sdk = [34], qualifiers = "w400dp-h500dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class MoneyBackCardTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var refreshes = 0

    private fun show(askedAt: String? = null) {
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
                    Column(Modifier.padding(16.dp)) {
                        MoneyBackCard(scope, MoneyBack("2026-03-31T17:00:00Z", askedAt), onRefreshCompany = { refreshes++ })
                    }
                }
            }
        }
    }

    private fun confirm() {
        compose.onNodeWithText(ACTION).performClick()
        assertEquals(emptyList<String>(), server.sent.toList())
        compose.onNode(hasText(ACTION) and hasClickAction() and hasAnyAncestor(isDialog())).performClick()
    }

    private fun waitFor(text: String) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        compose.onAllNodes(hasText(text, substring = true) and isEnabled()).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `one confirmation asks for it, and the card says so`() {
        server.answer(
            "POST /v1/billing/money-back",
            """{"money_back":{"until":"2026-03-31T17:00:00.000Z","asked_at":"2026-03-10T17:00:00.000Z"}}""",
        )
        show()
        compose.onNodeWithText("Until March 31, 2026", substring = true).assertExists()
        shoot("money-back")
        confirm()
        waitFor("You asked for your money back on March 10, 2026.")
        assertEquals(1, server.sent.size)
        assertEquals(1, refreshes)
        assertEquals(0, compose.onAllNodesWithText(ACTION).fetchSemanticsNodes().size)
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
        val out = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        out.outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }
}
