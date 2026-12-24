package com.loonext.android.features.settings

import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.node.RootForTest
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getAllSemanticsNodes
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.text.AnnotatedString
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import org.robolectric.shadows.ShadowLooper

/** Reads the views itself: the test rule's own finders wait forever on a dialog with a text field in it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h900dp")
class CloseWorkspaceCardTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var closed = 0

    @Test
    fun `nothing closes until the name is typed, in any case`() {
        ask()
        type("Harbour")
        assertTrue("Close workspace is off", SemanticsProperties.Disabled in button("Close workspace").config)
        type(" harbour painting")
        press("Close workspace")
        waitUntil("the workspace is closed") { closed == 1 }
        assertEquals(listOf("DELETE /v1/company"), server.sent.toList())
    }

    @Test
    fun `the emailed code goes with the next try`() {
        server.answers["DELETE /v1/company"] = MockResponse(
            code = 403,
            body = """{"error":{"code":"confirmation_code_required","message":"Enter the code."}}""",
        )
        ask()
        type("Harbour Painting")
        press("Close workspace")
        waitUntil("the code is asked for") { hasText("Confirm it's you") }
        server.answers.remove("DELETE /v1/company")
        type("123456")
        press("Confirm")
        waitUntil("the workspace is closed") { closed == 1 }
        assertEquals(
            listOf(
                "DELETE /v1/company",
                """POST /v1/company/ownership/confirm-code {"action":"close_workspace"}""",
                """DELETE /v1/company {"confirmation_code":"123456"}""",
            ),
            server.sent.toList(),
        )
    }

    private fun ask() {
        val scope = SettingsScope(
            graph = server.graph,
            repo = SettingsRepository(server.graph.api),
            companyId = "co_1",
            me = previewMe(),
            role = "owner",
            showMessage = {},
        )
        compose.setContent {
            LoonextTheme { Column { CloseWorkspaceCard(scope, "Harbour Painting", onClosed = { closed++ }) } }
        }
        settle()
        nodes(compose.activity.window.decorView).single { it.words() == "Close this workspace" && it.isButton() }.press()
    }

    private fun dialog() = nodes(ShadowDialog.getLatestDialog().window!!.decorView)

    private fun hasText(words: String) = dialog().any { it.words() == words }

    private fun button(words: String) = dialog().single { it.words() == words && it.isButton() }

    private fun press(words: String) = button(words).press()

    private fun type(words: String) {
        val field = dialog().single { SemanticsActions.SetText in it.config }
        field.config[SemanticsActions.SetText].action!!.invoke(AnnotatedString(words))
        settle()
    }

    private fun SemanticsNode.press() {
        config[SemanticsActions.OnClick].action!!.invoke()
        settle()
    }

    private fun SemanticsNode.words() = config.getOrNull(SemanticsProperties.Text).orEmpty().joinToString("") { it.text }

    private fun SemanticsNode.isButton() = SemanticsActions.OnClick in config

    private fun nodes(view: View) = roots(view).flatMap { it.semanticsOwner.getAllSemanticsNodes(mergingEnabled = true) }

    private fun roots(view: View): List<RootForTest> {
        val own = listOfNotNull(view as? RootForTest)
        val children = (view as? ViewGroup)?.let { group -> (0 until group.childCount).map(group::getChildAt) }.orEmpty()
        return own + children.flatMap(::roots)
    }

    private fun settle() {
        Snapshot.sendApplyNotifications()
        compose.mainClock.advanceTimeBy(200)
        ShadowLooper.idleMainLooper()
    }

    private fun waitUntil(what: String, isTrue: () -> Boolean) {
        val deadline = System.currentTimeMillis() + 30_000
        while (!isTrue()) {
            check(System.currentTimeMillis() < deadline) { "Still waiting: $what. Sent: ${server.sent}" }
            settle()
            Thread.sleep(10)
        }
    }
}
