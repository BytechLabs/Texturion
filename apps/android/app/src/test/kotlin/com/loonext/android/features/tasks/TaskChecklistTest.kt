package com.loonext.android.features.tasks

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.ChecklistLine
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.decodeFromJsonElement
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val TWO_LINES = """"checklist":[{"id":"l1","text":"Shut off the water","done":true},{"id":"l2","text":"Swap the valve","done":false}]"""

/** D236: a task's checklist is written, ticked, reworded and undone where it stands. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h1000dp-xhdpi")
class TaskChecklistTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun show(vararg fields: String) {
        server.task = TaskTestServer.task("Fix the sink", *fields)
        compose.setContent {
            LoonextTheme {
                Column {
                    TaskDetailScreen(
                        graph = server.graph,
                        mutations = TaskMutations(server.graph.api),
                        companyId = "co_1",
                        me = previewMe(),
                        taskId = "t1",
                        onBack = {},
                        onOpenConversation = null,
                        modifier = Modifier.weight(1f),
                    )
                    TaskNoticeHost(server.graph, "co_1", onOpenTask = {})
                }
            }
        }
        waitUntil { compose.onAllNodesWithText("Fix the sink").fetchSemanticsNodes().isNotEmpty() }
    }

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    /** What the server has: "x Mop, Bins". */
    private fun kept(): String = server.task["checklist"]
        ?.let { Json.decodeFromJsonElement<List<ChecklistLine>>(it) }.orEmpty()
        .joinToString { if (it.done) "x ${it.text}" else it.text }

    private fun newLine() = compose.onNode(hasContentDescription("Add an item") and hasSetTextAction())
    private fun box(text: String) = compose.onNode(hasContentDescription(text) and isToggleable())

    private fun shoot(name: String) {
        compose.waitForIdle()
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    @Test
    fun `a list is written line after line, and a pasted one becomes one line each`() {
        show()
        compose.onNode(hasText("More") and hasClickAction()).performClick()
        compose.onNode(hasText("Checklist") and hasClickAction()).performClick()
        shoot("checklist-empty")
        newLine().performTextInput("Shut off the water")
        newLine().performImeAction()
        newLine().performTextInput("Swap the valve\n\n Check for drips \n")
        waitUntil { kept() == "Shut off the water, Swap the valve, Check for drips" }
        waitUntil { compose.onAllNodesWithText("0 of 3 done").fetchSemanticsNodes().isNotEmpty() }
    }

    @Test
    fun `lines are ticked and reworded`() {
        show(TWO_LINES)
        box("Swap the valve").performClick()
        waitUntil { kept() == "x Shut off the water, x Swap the valve" }
        compose.onNode(hasContentDescription("Swap the valve") and hasSetTextAction()).performTextReplacement("Swap both valves")
        compose.onNode(hasContentDescription("Swap the valve") and hasSetTextAction()).performImeAction()
        waitUntil { kept() == "x Shut off the water, x Swap both valves" }
        assertEquals("""PATCH /v1/tasks/t1/checklist/l2 {"done":true}""", server.sent.first())
        shoot("checklist")
    }

    @Test
    fun `a removed line comes back where it was`() {
        show(TWO_LINES)
        compose.onNodeWithContentDescription("Remove Shut off the water").assertDoesNotExist()
        compose.onNode(hasContentDescription("Shut off the water") and hasSetTextAction()).performClick()
        shoot("checklist-writing")
        compose.onNodeWithContentDescription("Remove Shut off the water").performClick()
        waitUntil { kept() == "Swap the valve" }
        compose.onNodeWithText("Undo").performClick()
        waitUntil { kept() == "x Shut off the water, Swap the valve" }
    }

    @Test
    fun `a change the server turns down goes back and says why`() {
        show(TWO_LINES)
        server.refusal = MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"A checklist can have up to 50 items."}}""")
        newLine().performTextInput("One more\n")
        waitUntil { compose.onAllNodesWithText("A checklist can have up to 50 items.").fetchSemanticsNodes().isNotEmpty() }
        waitUntil { compose.onAllNodesWithText("One more").fetchSemanticsNodes().isEmpty() }
    }

    @Test
    fun `somebody without access sees the list and can't change it`() {
        show(TWO_LINES.trim(), """"viewer_level":"none"""")
        compose.onNodeWithText("1 of 2 done").assertExists()
        assertTrue(compose.onAllNodesWithContentDescription("Add an item").fetchSemanticsNodes().isEmpty())
        assertTrue(compose.onAllNodesWithContentDescription("Remove", substring = true).fetchSemanticsNodes().isEmpty())
    }
}
