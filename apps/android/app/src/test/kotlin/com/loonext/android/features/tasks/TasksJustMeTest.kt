package com.loonext.android.features.tasks

import android.content.Context
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isPopup
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** "Just me" stays chosen. The same cases as the web's `tasks-page.test.tsx`. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class TasksJustMeTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var visit by mutableIntStateOf(0)

    private fun list(title: String) = """{"data":[{"id":"t1","company_id":"co_1","title":"$title","done":false,"created_by_user_id":"usr_1",
        "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}],"next_cursor":null}"""

    private fun open() {
        val ask = "GET /v1/tasks?status=open&assigned_user_id"
        server.answer("GET /v1/tasks", list("Somebody's task"))
        server.answer("$ask=all&limit=100", list("Fit the faucet"))
        server.answer("$ask=me&limit=100", list("Paint my wall"))
        compose.setContent {
            LoonextTheme { key(visit) { TasksTab(server.graph, "co_1", previewMe(), onOpenTask = {}) } }
        }
    }

    /** The page as somebody finds it who comes back later. */
    private fun comeBack() = compose.runOnIdle { visit += 1 }

    private fun waitFor(text: String) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    }

    private fun choose(from: String, to: String) {
        compose.onNode(hasText(from) and hasClickAction()).performClick()
        waitFor(to)
        compose.onNode(hasText(to) and hasAnyAncestor(isPopup())).performClick()
    }

    /** "Just me" with a visit of their own beside one that only a colleague goes to, and a day that is only the colleague's. */
    private fun picture(name: String, locale: String = "en-US", fontScale: Float = 1f) {
        val today = ZonedDateTime.now()
        fun task(id: String, title: String, customer: String, street: String, at: ZonedDateTime, crew: String, more: String = "") =
            """{"id":"$id","company_id":"co_1","title":"$title","done":false,"created_by_user_id":"usr_1","assignee_ids":[$crew],
            "contact":{"id":"$id","name":"$customer"},"addr_street":"$street","scheduled_at":"${at.toInstant()}"$more,
            "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}"""
        val late = today.withHour(23).withMinute(30)
        val tomorrow = today.plusDays(1).withHour(8).withMinute(0)
        fun sam(at: ZonedDateTime) = ""","teammate_visit":{"name":"Sam Okafor","starts_at":"${at.toInstant()}"}"""
        val both = "\"usr_1\",\"usr_2\""
        server.answer(
            "GET /v1/tasks?status=open&assigned_user_id=me&limit=100",
            """{"data":[${task("t1", "Fit the faucet", "Maria Alvarez", "14 Birch Lane", today.withHour(23).withMinute(0), "\"usr_1\"")},
            ${task("t2", "Seal the driveway", "Jake Thompson", "88 Alder St", late, both, sam(late))},
            ${task("t3", "Rebuild the back deck", "Priya Natarajan", "9 Mill Rd", tomorrow, both, sam(tomorrow))},
            ${task("t4", "New shower valve and tile repair", "Leo Martin", "20 Hill Ave", tomorrow.plusDays(7), both)}],
            "next_cursor":null}""",
        )
        keepJustMe(ApplicationProvider.getApplicationContext<Context>(), "co_1", previewMe().user_id, ASSIGNEE_ME)
        compose.setContent {
            CompositionLocalProvider(LocalAppLocale provides locale, LocalDensity provides Density(LocalDensity.current.density, fontScale)) {
                LoonextTheme { Surface(Modifier.fillMaxSize()) { TasksTab(server.graph, "co_1", previewMe(), onOpenTask = {}) } }
            }
        }
        waitFor("Seal the driveway")
        // Today has a door of their own. Tomorrow has only the colleague's.
        val directions = compose.onAllNodesWithText(AppStrings.translate(locale, "contactsTasks.directions"))
        assertEquals(1, directions.fetchSemanticsNodes().size)
        compose.keepPicture(name)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a picture of somebody's own list`() = picture("tasks-just-me")

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w390dp-h844dp-night-xhdpi")
    fun `a picture of somebody's own list in the dark`() = picture("tasks-just-me-dark")

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w320dp-h640dp-xhdpi")
    fun `a picture of somebody's own list on a small phone`() = picture("tasks-just-me-french", "fr-CA")

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `a picture of somebody's own list in large text`() = picture("tasks-just-me-large", fontScale = 2f)

    @Test
    fun `it stays on somebody's own work once they chose it, until they want everybody's`() {
        open()
        waitFor("Fit the faucet")
        choose("Everyone", "Just me")
        waitFor("Paint my wall")
        comeBack()
        waitFor("Paint my wall")
        choose("Just me", "Everyone")
        waitFor("Fit the faucet")
        comeBack()
        waitFor("Fit the faucet")
    }

    @Test
    fun `a look at a colleague's work doesn't change whose list it is`() {
        open()
        waitFor("Fit the faucet")
        choose("Everyone", "Just me")
        waitFor("Paint my wall")
        choose("Just me", "Sam Okafor")
        waitFor("Somebody's task")
        choose("Sam Okafor", "Unassigned")
        comeBack()
        waitFor("Paint my wall")
    }

    @Test
    fun `nothing stays hidden from somebody who works alone`() {
        keepJustMe(ApplicationProvider.getApplicationContext<Context>(), "co_1", previewMe().user_id, ASSIGNEE_ME)
        server.answer("GET /v1/members", ONE_PERSON)
        open()
        waitFor("Fit the faucet")
        assertEquals(0, compose.onAllNodesWithText("Just me").fetchSemanticsNodes().size)
    }

    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `own work that is done says so, and everybody's is one press away`() {
        open()
        server.answer("GET /v1/tasks?status=open&assigned_user_id=me&limit=100", """{"data":[],"next_cursor":null}""")
        waitFor("Fit the faucet")
        choose("Everyone", "Just me")
        waitFor("No open tasks.")
        compose.keepPicture("tasks-just-me-empty")
        compose.onNodeWithText("Show all tasks").performClick()
        waitFor("Fit the faucet")
        comeBack()
        waitFor("Fit the faucet")
    }
}
