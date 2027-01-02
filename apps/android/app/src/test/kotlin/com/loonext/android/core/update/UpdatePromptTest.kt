package com.loonext.android.core.update

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.features.shell.MainShell
import com.loonext.android.features.shell.ShellCounts
import com.loonext.android.features.shell.ShellTab
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.pictureOfAllWindows
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class UpdatePromptTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()
    private val pressed = mutableListOf<String>()

    private fun show(state: UpdateState = UpdateState(), play: PlayUpdateState = PlayUpdateState(), locale: String = "en", dark: Boolean = false, inShell: Boolean = false, text: Float = 1f) {
        compose.setContent {
            CompositionLocalProvider(LocalAppLocale provides locale, LocalDensity provides Density(LocalDensity.current.density, text)) {
                LoonextTheme(darkTheme = dark) {
                    if (state.requirement == UpdateRequirement.BLOCK) return@LoonextTheme UpdateBlock(state) { pressed += "update" }
                    val line = @Composable { UpdateLine(state, play, { pressed += "update" }, { pressed += "not now" }) }
                    if (!inShell) return@LoonextTheme line()
                    MainShell(ShellCounts(forYou = 2), 0, ShellTab.Tasks, {}, {}, {}, topNotice = line) { _, modifier ->
                        Column(modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            listOf("Replace the shower valve", "Send Dana the estimate", "Order the tiles", "Swap the kitchen faucet", "Quote the fence", "Repipe the upstairs bath")
                                .forEach { PaperCard(Modifier.fillMaxWidth()) { Text(it, Modifier.padding(20.dp)) } }
                        }
                    }
                }
            }
        }
    }

    private fun picture(name: String) {
        val file = File("build/screenshots/evidence/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use { compose.pictureOfAllWindows().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun recommended(message: String? = null) =
        UpdateState(UpdateRequirement.SOFT, AppReleasePolicy(recommended_version = "2.0.0", message = message))

    @Test
    fun `a phone that doesn't update by itself is asked in one line`() {
        show(play = PlayUpdateState(isAvailable = true, isOverlooked = true))
        compose.onNodeWithText("A newer version of Loonext is ready").assertIsDisplayed()
        compose.onNodeWithText("Update").performClick()
        compose.onNodeWithContentDescription("Dismiss update notice").performClick()
        assertEquals(listOf("update", "not now"), pressed)
    }

    @Test
    fun `a version we recommend is offered the same day, with our reason`() {
        show(recommended("Calls ring on Android 17 again."), PlayUpdateState(isAvailable = true))
        compose.onNodeWithText("Calls ring on Android 17 again.").assertIsDisplayed()
    }

    @Test
    fun `a no counts until the next version we recommend`() {
        assertTrue(recommended().copy(dismissedVersion = "2.0.0").isDismissed)
        assertFalse(recommended().copy(dismissedVersion = "1.9.0").isDismissed)
        show(recommended().copy(dismissedVersion = "2.0.0"), PlayUpdateState(isAvailable = true))
        compose.onNodeWithText("Update").assertDoesNotExist()
    }

    @Test
    fun `once it is on its way the line says when it installs, without a button`() {
        show(recommended("Calls ring on Android 17 again."), PlayUpdateState(isUnderway = true))
        compose.onNodeWithText("The new version installs once you leave Loonext").assertIsDisplayed()
        compose.onNodeWithText("Update").assertDoesNotExist()
        compose.onNodeWithContentDescription("Dismiss update notice").performClick()
        assertEquals(listOf("not now"), pressed)
    }

    @Test
    fun `nothing shows while the phone may still do it alone`() {
        show(play = PlayUpdateState(isAvailable = true))
        compose.onNodeWithContentDescription("Dismiss update notice").assertDoesNotExist()
    }

    @Test
    fun `nothing shows once the line was closed`() {
        show(recommended(), PlayUpdateState(isUnderway = true, isNoticeClosed = true))
        compose.onNodeWithContentDescription("Dismiss update notice").assertDoesNotExist()
    }

    @Test
    fun `picture of one on its way`() {
        show(play = PlayUpdateState(isUnderway = true), inShell = true)
        picture("update-line-coming")
    }

    @Test
    fun `picture above a tab`() {
        show(play = PlayUpdateState(isAvailable = true, isOverlooked = true), inShell = true)
        picture("update-line")
    }

    @Test
    fun `picture above a tab in French, dark`() {
        show(play = PlayUpdateState(isAvailable = true, isOverlooked = true), locale = "fr-CA", dark = true, inShell = true)
        picture("update-line-fr-dark")
    }

    @Test
    fun `picture in large text, French`() {
        show(play = PlayUpdateState(isAvailable = true, isOverlooked = true), locale = "fr-CA", inShell = true, text = 2f)
        picture("update-line-large-text")
    }

    @Test
    @Config(qualifiers = "w360dp-h480dp-xxhdpi")
    fun `a phone that must update can reach the button in large text`() {
        show(UpdateState(UpdateRequirement.BLOCK), locale = "fr-CA", text = 2f)
        picture("update-block-large-text")
        compose.onNodeWithText("Mettre à jour Loonext").performScrollTo().assertIsDisplayed().performClick()
        assertEquals(listOf("update"), pressed)
    }
}
