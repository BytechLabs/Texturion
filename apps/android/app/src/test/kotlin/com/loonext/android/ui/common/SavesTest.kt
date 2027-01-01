package com.loonext.android.ui.common

import androidx.activity.ComponentActivity
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.features.tasks.TaskNoticeHost
import com.loonext.android.features.tasks.TaskTestServer
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** A change pressed right before its screen closes. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SavesTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val answer = CompletableDeferred<Unit>()
    private var open by mutableStateOf(true)
    private var onScreen by mutableStateOf<String?>(null)
    private var undone = false

    private fun press() {
        compose.setContent {
            if (open) {
                val saves = rememberSaves(server.graph)
                TextButton(
                    onClick = {
                        saves.launch {
                            answer.await()
                            saves.sayUndoable("Marked as paid", { undone = true }) { text, _ -> onScreen = text }
                        }
                    },
                ) { Text("Paid") }
            }
            TaskNoticeHost(server.graph, "co_1", onOpenTask = {})
        }
        compose.onNodeWithText("Paid").performClick()
    }

    @Test
    fun `says it on the screen it was pressed on`() {
        press()
        answer.complete(Unit)
        compose.waitForIdle()
        assertEquals("Marked as paid", onScreen)
    }

    @Test
    fun `goes through when the screen closes first, and is said and undone on the one behind`() {
        press()
        open = false
        compose.waitForIdle()
        answer.complete(Unit)
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Marked as paid").fetchSemanticsNodes().isNotEmpty() }
        assertNull(onScreen)
        compose.onNodeWithText("Undo").performClick()
        compose.waitForIdle()
        assertTrue(undone)
    }
}
