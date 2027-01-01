package com.loonext.android.features.foryou

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.ScheduleDecision
import com.loonext.android.core.model.ScheduleDecisionRequest
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Tasks whose calendar event somebody changed. The website's `calendar-attention-panel.test.tsx` covers the same. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h844dp-xhdpi")
class ScheduleDecisionsCardTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val opened = mutableListOf<String>()
    private val answered = mutableListOf<Pair<String, ScheduleDecisionRequest>>()

    private fun show(vararg rows: ScheduleDecision, fontScale: Float = 1f, locale: String = "en") = compose.setContent {
        CompositionLocalProvider(
            LocalAppLocale provides locale,
            LocalDensity provides Density(LocalDensity.current.density, fontScale),
        ) {
            LoonextTheme {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    Box(Modifier.padding(16.dp)) {
                        ScheduleDecisionsCard(
                            rows = rows.toList(),
                            onResolve = { row, request -> answered += row.id to request },
                            onOpenTask = { opened += it },
                        )
                    }
                }
            }
        }
    }

    private fun answersOnScreen(text: String) = compose.onAllNodesWithText(text, substring = true)

    @Test
    fun `they are answered one at a time, and each time is the button that keeps it`() {
        show(
            changed("1", "Furnace tune-up", "conflict"),
            changed("2", "Fit the new pump", "event_removed"),
            changed("3", "Paint the hallway", "refused", refusal = "all_day"),
        )
        compose.keepPicture("changed in calendar")
        answersOnScreen("In Google Calendar").assertCountEquals(0)
        answersOnScreen("It moved").assertCountEquals(0)
        compose.onNodeWithText("Fit the new pump").performClick()
        compose.keepPicture("changed in calendar, removed one open")
        compose.onNodeWithText("It moved").assertExists()
        compose.onNodeWithText("Furnace tune-up").performClick()
        answersOnScreen("It moved").assertCountEquals(0)
        compose.keepPicture("changed in calendar, two times open")
        compose.onNode(hasText("In Google Calendar") and hasClickAction()).performClick()
        compose.onNode(hasText("In Loonext") and hasClickAction()).performClick()
        compose.waitForIdle()
        assertEquals(listOf("1" to "use_calendar", "1" to "use_app"), answered.map { it.first to it.second.action })
    }

    @Test
    fun `one that stands alone is already open`() {
        show(changed("2", "Fit the new pump", "event_removed"))
        compose.onNodeWithText("It was today 9", substring = true).assertExists()
        compose.onNodeWithText("Open task").performClick()
        assertEquals(listOf("task 2"), opened)
        compose.onNodeWithText("It moved").assertExists()
        compose.onNodeWithText("It's cancelled").performClick()
        compose.waitForIdle()
        assertEquals(listOf("cancelled"), answered.map { it.second.action })
    }

    @Test
    fun `one that only the calendar can put right opens its task`() {
        show(changed("3", "Paint the hallway", "refused", refusal = "all_day"))
        answersOnScreen("Open task").assertCountEquals(0)
        compose.onNodeWithText("Paint the hallway").performClick()
        assertEquals(listOf("task 3"), opened)
    }

    @Test
    fun `only what is left to do is offered once the event is gone`() {
        show(changed("1", "Furnace tune-up", "conflict", condition = "event_removed"))
        answersOnScreen("In Loonext").assertCountEquals(0)
        compose.onNodeWithText("Put it back in Google Calendar").performClick()
        compose.waitForIdle()
        assertEquals(listOf("use_app"), answered.map { it.second.action })
    }

    @Test
    fun `different names and notes are said, in large type and in French`() {
        show(
            changed("1", "Furnace tune-up", "conflict", theirTitle = "Boiler tune-up", notes = true),
            changed("2", "Fit the new pump", "event_removed"),
            fontScale = 2f,
            locale = "fr-CA",
        )
        compose.onNodeWithText("Furnace tune-up").performClick()
        compose.keepPicture("changed in calendar, large French")
        answersOnScreen("Boiler tune-up").assertCountEquals(1)
        answersOnScreen("Les notes diffèrent aussi").assertCountEquals(1)
    }
}
