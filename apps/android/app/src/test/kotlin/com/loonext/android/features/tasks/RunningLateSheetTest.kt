package com.loonext.android.features.tasks

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class RunningLateSheetTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val day = "2026-12-28"
    private val pushedBack = DayMove(
        to = day,
        visits = listOf(
            MovedVisit("sink", "Inspect sink leak", day, "13:30", "15:30", listOf("dana"), was = VisitTimes("13:00", "15:00")),
            MovedVisit("fence", "Mend the fence", day, "16:00", "17:00", listOf("dana", "sam"), was = VisitTimes("15:30", "16:30")),
        ),
        save = listOf(PlannerBooking("b1", "sink", "dana", day, "13:30", "15:30")),
        texts = listOf("sink"),
        untold = listOf("Maria Alvarez"),
    )

    private fun show(dark: Boolean = false, locale: String = "en", load: suspend (String, Int) -> DayMove) {
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                CompositionLocalProvider(LocalAppLocale provides locale) {
                    Surface(Modifier.fillMaxSize()) { Box(Modifier) }
                    RunningLateSheet(
                        people = listOf("dana"),
                        meUserId = "dana",
                        nameOf = { mapOf("dana" to "Dana Brightside", "sam" to "Sam Rivera")[it] },
                        busy = false,
                        load = load,
                        onDismiss = {},
                        onMove = { _, _ -> },
                    )
                }
            }
        }
    }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun button(text: String) = compose.onNode(hasText(text) and hasClickAction())

    @Test
    fun `in French, in the dark`() {
        show(dark = true, locale = "fr-CA") { _, _ -> pushedBack }
        waitFor("Avant")
        compose.keepPicture("running-late-fr-dark")
        button("Repousser les visites").assertIsEnabled()
        compose.onNodeWithText("Sans texto : Maria Alvarez").assertExists()
    }

    @Test
    @Config(fontScale = 2f)
    fun `with the text twice as large`() {
        show { _, _ -> pushedBack }
        waitFor("Was 1")
        compose.keepPicture("running-late-large")
        button("Push back visits").assertIsEnabled()
    }

    @Test
    fun `without a signal it says so, and tries again`() {
        var hasSignal = false
        show { _, _ -> if (hasSignal) pushedBack else error("no signal") }
        waitFor("Try again")
        button("Push back visits").assertIsNotEnabled()
        hasSignal = true
        button("Try again").performClick()
        waitFor("Was 1")
        button("Push back visits").assertIsEnabled()
    }

    @Test
    fun `with nothing left to move there is nothing to press`() {
        show { _, _ -> DayMove(to = day) }
        waitFor("No visits left to push back today.")
        compose.onNodeWithText("Text the customers").assertDoesNotExist()
        button("Push back visits").assertIsNotEnabled()
    }
}
