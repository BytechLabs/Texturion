package com.loonext.android.features.onboarding

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.MemberRole
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.push.PushPrefs
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val SAVED = "POST /v1/me/oriented"

/** What somebody new to a crew sees, on a phone that hasn't been asked about notifications. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class MemberOrientationTest {
    @get:Rule(order = 0) val preferences = SessionPreferencesRule()

    @get:Rule(order = 1) internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2) val compose = createAndroidComposeRule<ComponentActivity>()

    private var oriented by mutableStateOf<Boolean?>(false)

    private fun open(note: String?) {
        server.answer("GET /v1/me/joining-note", """{"note":${note?.let { "\"$it\"" }},"from":"Dave"}""")
        server.answer(SAVED, """{"oriented":true}""")
        compose.setContent {
            LoonextTheme {
                Surface(Modifier.fillMaxSize()) {
                    MemberOrientation(
                        graph = server.graph,
                        companyId = "c1",
                        workspace = "Harbour Painting",
                        role = MemberRole.MEMBER,
                        oriented = oriented,
                        onFinished = { oriented = true },
                    )
                }
            }
        }
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText("Welcome to Harbour Painting").fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitForSave() = compose.waitUntil(10_000) { server.sent.any { it.startsWith(SAVED) } }

    @Test
    fun `one screen says it all`() {
        open(note = "Take the Bathurst jobs.")
        val picture = File("build/screenshots/evidence/welcome-note.png").apply { parentFile?.mkdirs() }
        picture.outputStream().use { compose.onNode(isDialog()).captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }

        compose.onNodeWithText("Welcome to Harbour Painting").assertIsDisplayed()
        for (text in listOf(
            "Dave says",
            "“Take the Bathurst jobs.”",
            "Customers see the business number, not yours.",
            "Notes are for the crew. Customers never see them.",
        )) {
            compose.onNodeWithText(text).performScrollTo().assertIsDisplayed()
        }
        assertEquals(emptyList<String>(), server.sent)
    }

    @Test
    fun `not now closes it, is saved, and isn't asked again`() {
        open(note = null)
        compose.onNodeWithText("Dave says").assertDoesNotExist()

        compose.onNodeWithText("Not now").performClick()

        compose.onNodeWithText("Welcome to Harbour Painting").assertDoesNotExist()
        waitForSave()
        assertTrue(PushPrefs.permissionRequested(compose.activity))
    }

    @Test
    fun `nothing is asked where notifications already have an answer`() {
        PushPrefs.setPermissionRequested(compose.activity)
        open(note = null)

        compose.onNodeWithText("Turn on notifications").assertDoesNotExist()
        compose.onNodeWithText("Not now").assertDoesNotExist()
        compose.onNodeWithText("Start working").performClick()

        waitForSave()
        assertEquals(true, oriented)
    }
}
