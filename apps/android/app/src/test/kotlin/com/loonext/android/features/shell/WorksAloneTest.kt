package com.loonext.android.features.shell

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.dp
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.dashboard.DashboardLayout
import com.loonext.android.core.dashboard.LayoutEntry
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.hasTeammates
import com.loonext.android.features.foryou.PageArrangement
import com.loonext.android.features.inbox.InboxTab
import com.loonext.android.features.settings.TeamNotificationsCard
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.previewCompany
import com.loonext.android.ui.common.previewMe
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

/**
 * Somebody who works alone never reads about a crew, and is never offered to give
 * work away (D336). A second person brings all of it back.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h844dp-xhdpi")
class WorksAloneTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val me = previewMe()
    private var teamOpened = 0
    private val conversation = """{"id":"c1","company_id":"co_1","contact_id":"k1","phone_number_id":"n1","status":"open","is_spam":false,
        "assigned_user_id":"${me.user_id}","last_message_at":"2026-07-15T12:00:00Z","created_at":"2026-06-02T12:00:00Z",
        "updated_at":"2026-07-15T12:00:00Z","contact":{"id":"k1","name":"Ana Castillo","phone_e164":"+14155550110"},"tags":[],"unread":false,
        "last_message":{"id":"m1","direction":"inbound","body":"Can you come by Tuesday?","created_at":"2026-07-15T12:00:00Z","has_attachments":false}}"""

    private fun person(id: String, name: String, left: Boolean = false) = Member(
        id = "mem_$id", user_id = id, role = "owner", display_name = name, created_at = "2026-06-02T12:00:00Z",
        deactivated_at = if (left) "2026-07-02T12:00:00Z" else null,
    )

    private fun shows(words: String) = compose.onAllNodes(hasText(words, substring = true)).fetchSemanticsNodes().isNotEmpty()

    private fun press(words: String) {
        val it = (hasText(words) or hasContentDescription(words, substring = true)) and hasClickAction()
        compose.waitUntilAtLeastOneExists(it, 10_000)
        compose.onAllNodes(it).onLast().performClick()
        compose.waitForIdle()
    }

    private fun screen(content: @Composable () -> Unit) = compose.setContent {
        LoonextTheme { Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) { content() } }
    }

    private fun inbox(vararg crew: Member) {
        server.answer(
            "GET /v1/members",
            crew.joinToString(",", """{"data":[""", """],"next_cursor":null}""") {
                """{"id":"${it.id}","user_id":"${it.user_id}","role":"owner","display_name":"${it.display_name}","created_at":"${it.created_at}"}"""
            },
        )
        server.answer(
            "GET /v1/conversations?status=open&pinned=exclude&limit=25",
            """{"data":[$conversation],"next_cursor":null}""",
        )
        screen {
            InboxTab(
                graph = server.graph, companyId = "co_1", me = me, destination = null,
                onDestinationConsumed = {}, onOpenThread = { _, _, _ -> }, onOpenTask = {}, onComposeNew = {}, onOpenContact = {},
                onOpenTeam = { teamOpened++ },
            )
        }
        compose.waitUntilAtLeastOneExists(hasText("Ana Castillo"), 10_000)
        compose.waitUntil(10_000) { server.asked.any { it.startsWith("GET /v1/members") } }
        compose.waitForIdle()
    }

    private fun holdTheRow() {
        // Not by its place: the first steps above it may load late and move it.
        compose.onNode(hasText("Ana Castillo") and SemanticsMatcher.keyIsDefined(SemanticsActions.OnLongClick)).performSemanticsAction(SemanticsActions.OnLongClick)
        press("More actions for Ana Castillo")
    }

    @Test
    fun `nobody counts as a crew until the names are here, and somebody who left doesn't`() {
        assertTrue(emptyList<Member>().hasTeammates)
        assertFalse(listOf(person("a", "Dana")).hasTeammates)
        assertFalse(listOf(person("a", "Dana"), person("b", "Sam", left = true)).hasTeammates)
        assertTrue(listOf(person("a", "Dana"), person("b", "Sam")).hasTeammates)
    }

    @Test
    fun `the inbox has nobody to filter by or to assign to`() {
        inbox(person(me.user_id, "Jordan Lee"))
        compose.waitUntil(10_000) { !shows("Jordan Lee") }
        press("Filter")
        compose.keepPicture("alone inbox filter")
        assertFalse(shows("Anyone"))
        assertFalse(shows("Jordan Lee"))
    }

    @Test
    fun `what a row offers leaves out assigning`() {
        inbox(person(me.user_id, "Jordan Lee"))
        holdTheRow()
        compose.keepPicture("alone inbox menu")
        assertTrue(shows("Close"))
        assertFalse(shows("Assign to"))
    }

    @Test
    fun `the last of the first steps is one line that opens the team`() {
        server.answer("GET /v1/conversations?limit=1", """{"data":[$conversation],"next_cursor":null}""")
        server.answer("GET /v1/usage", """{"used_segments":3}""")
        inbox(person(me.user_id, "Jordan Lee"))
        compose.waitUntilAtLeastOneExists(hasText("Invite a teammate"), 10_000)
        compose.keepPicture("alone inbox invite")
        assertFalse(shows("Next:"))
        assertFalse(shows("Jordan Lee"))
        press("Invite a teammate")
        assertEquals(1, teamOpened)
    }

    @Test
    fun `a second person brings it back`() {
        inbox(person(me.user_id, "Jordan Lee"), person("sam", "Sam Rivera"))
        holdTheRow()
        assertTrue(shows("Assign to"))
    }

    @Test
    fun `the settings keep only the lock screen`() {
        screen {
            Column(Modifier.padding(top = 12.dp)) {
                TeamNotificationsCard(previewCompany(), hasTeammates = false, enabled = true, onSave = { _, _ -> })
            }
        }
        compose.keepPicture("alone notifications")
        assertTrue(shows("lock screens"))
        assertFalse(shows("crew"))
        assertFalse(shows("your team"))
    }

    @Test
    fun `arranging For you has no list of tasks nobody has`() {
        val stored = DashboardLayout(listOf(LayoutEntry("unassigned"), LayoutEntry("tasks")))
        fun page(layout: DashboardLayout?, hasTeammates: Boolean) =
            PageArrangement(layout, hidden = emptyList(), locale = "en", saveLayout = { _, _ -> }, saveHidden = {}, hasTeammates = hasTeammates)
        assertEquals(listOf("tasks"), page(stored, hasTeammates = false).shown.map { it.id })
        assertFalse("unassigned" in page(stored, hasTeammates = false).notShown)
        assertEquals(listOf("unassigned", "tasks"), page(stored, hasTeammates = true).shown.map { it.id })
    }
}
