package com.loonext.android.features.thread

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.unit.Density
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.features.inbox.InboxTab
import com.loonext.android.features.shell.MainShell
import com.loonext.android.features.shell.ShellCounts
import com.loonext.android.features.shell.ShellTab
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.features.tasks.TasksTab
import com.loonext.android.ui.common.MainActionButton
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** D351: what was started with no signal stands over the list it will be in. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class WaitingStartsTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun row(id: String, kind: QueuedKind, title: String, body: String = "") = QueuedSend(
        localId = id, companyId = "co_1", conversationId = "", body = body, createdAt = "2026-12-25T10:00:0$id" + "Z",
        attempts = 1, lastError = "No connection.", ownerUserId = "usr_1", kind = kind, title = title,
    )

    private fun show(tab: ShellTab, rows: List<QueuedSend>, dark: Boolean = false, locale: String = "en", fontScale: Float = 1f) {
        runBlocking { rows.forEach { server.graph.outbox.store.put(it) } }
        fun page(rows: List<String>) = """{"data":[${rows.joinToString(",")}],"next_cursor":null}"""
        server.answer(
            "GET /v1/tasks",
            page(
                listOf("Fix the sink", "Replace the sump pump", "Check the water heater", "Seal the shower", "Quote a new faucet").mapIndexed { i, title ->
                    """{"id":"t$i","company_id":"co_1","title":"$title","done":false,"created_by_user_id":"usr_1",
                    "created_at":"2026-07-01T00:00:0${i}Z","updated_at":"2026-07-01T00:00:00Z"}"""
                },
            ),
        )
        server.answer(
            "GET /v1/conversations",
            page(
                listOf(
                    "Omar Haddad" to "Is somebody still coming today?", "Lee Brennan" to "Thanks, see you Thursday.",
                    "Priya Natarajan" to "The gate code is 4410.", "Marie Tremblay" to "Parfait, merci !",
                ).mapIndexed { i, (name, words) ->
                    """{"id":"c$i","company_id":"co_1","contact_id":"p$i","phone_number_id":"n1","status":"open","is_spam":false,
                    "last_message_at":"2026-12-25T09:00:00Z","created_at":"2026-12-25T09:00:00Z","updated_at":"2026-12-25T09:00:00Z",
                    "last_message":{"id":"m$i","direction":"inbound","body":"$words","created_at":"2026-12-25T09:00:00Z","has_attachments":false},
                    "contact":{"id":"p$i","name":"$name","phone_e164":"+1416555010$i"}}"""
                },
            ),
        )
        server.answer("GET /v1/conversations?status=open&pinned=only&limit=100", page(emptyList()))
        compose.setContent {
            LoonextTheme(darkTheme = dark) {
                CompositionLocalProvider(
                    LocalAppLocale provides locale,
                    LocalDensity provides Density(LocalDensity.current.density, fontScale),
                ) {
                    MainShell(
                        ShellCounts(), 0, tab, {}, {}, {},
                        floatingAction = { if (tab == ShellTab.Inbox) MainActionButton(Icons.Outlined.Edit, "New conversation", onClick = {}) },
                    ) { shown, modifier ->
                        if (shown != tab) return@MainShell
                        if (tab == ShellTab.Tasks) {
                            TasksTab(server.graph, "co_1", previewMe(), modifier, onOpenTask = {})
                        } else {
                            Column(modifier) {
                                InboxTab(
                                    graph = server.graph, companyId = "co_1", me = previewMe(), destination = null,
                                    onDestinationConsumed = {}, onOpenThread = { _, _, _ -> }, onOpenTask = {}, onComposeNew = {},
                                    onOpenContact = {}, onOpenTeam = {}, phoneLineId = null, scheduledOpen = false, onCloseScheduled = {},
                                )
                            }
                        }
                    }
                }
            }
        }
        waitFor(if (tab == ShellTab.Tasks) "Fix the sink" else "Omar Haddad")
        // The card of first steps comes last and moves everything under it, so a press before it can miss.
        if (tab == ShellTab.Inbox) {
            val next = if (locale == "en") "Next: " else "À faire : "
            waitUntil { compose.onAllNodes(hasText(next, substring = true)).fetchSemanticsNodes().isNotEmpty() }
        }
    }

    private fun shows(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(text: String) = waitUntil { shows(text) }

    private fun waitUntil(met: () -> Boolean) = compose.waitUntil(30_000) {
        compose.waitForIdle()
        met()
    }

    private fun press(text: String) = compose.onNode(hasText(text) and hasClickAction()).performClick()

    private fun kept() = runBlocking { server.graph.outbox.store.all() }

    private val words = "Hi Maria, it's Sam from Brightside. I can look at the leak on Tuesday morning, and bring the new valve. " +
        "Could you leave the side gate open?"

    @Test
    fun `a first text stands over the inbox until it goes, and can be deleted`() {
        show(ShellTab.Inbox, listOf(row("1", QueuedKind.FIRST_TEXT, "Maria Alvarez", words)))
        waitFor("Waiting for a signal")
        assertFalse(shows("Try again"))
        compose.keepPicture("waiting-first-text")

        press("Maria Alvarez")
        waitFor("Delete")
        compose.keepPicture("waiting-first-text-open")
        press("Edit text")
        waitFor("Save")
        compose.onNode(hasSetTextAction()).performTextReplacement(words.replace("Tuesday", "Monday"))
        compose.keepPicture("waiting-first-text-edit")
        press("Save")
        waitUntil { "Monday" in kept().single().body && !shows("Save") }

        press("Maria Alvarez")
        waitFor("Delete")
        press("Delete")
        waitFor("It hasn’t been sent.")
        compose.keepPicture("waiting-first-text-delete")
        press("Delete")
        waitUntil { kept().isEmpty() && !shows("Maria Alvarez") }
    }

    @Test
    fun `a refused one says why, and pressing it offers the next step, in French with large text`() {
        show(
            ShellTab.Inbox,
            listOf(
                row("1", QueuedKind.FIRST_TEXT, "Marie-Christine Thibodeau-Lafleur", words)
                    .copy(blocked = true, asksAboutNight = true, lastError = "Il est environ 22 h pour ce client."),
                row("2", QueuedKind.FIRST_TEXT, "(514) 555-0142", words),
                row("3", QueuedKind.FIRST_TEXT, "Omar Haddad", words)
                    .copy(firstText = ComposeBody(phone_number_id = "n1", body = words, send_at = "2031-01-06T14:00:00Z")),
            ),
            dark = true, locale = "fr-CA", fontScale = 1.6f,
        )
        waitFor("Marie-Christine Thibodeau-Lafleur")
        // A thumb beside the row must not send a text at night.
        assertFalse(shows("Envoyer quand même"))
        compose.keepPicture("waiting-first-text-large")
        press("Marie-Christine Thibodeau-Lafleur")
        waitFor("Envoyer quand même")
        compose.keepPicture("waiting-first-text-refused")
    }

    @Test
    fun `one above that goes leaves the one being changed open`() {
        show(
            ShellTab.Inbox,
            listOf(row("1", QueuedKind.FIRST_TEXT, "Omar Haddad Jr", words), row("2", QueuedKind.FIRST_TEXT, "Maria Alvarez", words)),
        )
        waitFor("Maria Alvarez")
        press("Maria Alvarez")
        waitFor("Edit text")
        press("Edit text")
        waitFor("Save")
        compose.onNode(hasSetTextAction()).performTextReplacement("Monday then")
        runBlocking { server.graph.outbox.store.remove(kept().first { it.title == "Omar Haddad Jr" }.localId) }
        waitUntil { !shows("Omar Haddad Jr") }
        assertTrue(shows("Monday then"))
    }

    @Test
    fun `new tasks stand over the list, however many there are`() {
        show(
            ShellTab.Tasks,
            (1..7).map { row("$it", QueuedKind.TASK, if (it == 1) "Order the shower valve" else "Basement job $it") } +
                row("8", QueuedKind.TASK, "Quote the new boiler")
                    .copy(blocked = true, lastError = "You can't add tasks any more."),
        )
        waitFor("Order the shower valve")
        assertTrue(shows("Fix the sink"))
        compose.keepPicture("waiting-tasks")

        press("Quote the new boiler")
        waitFor("Try again")
        compose.keepPicture("waiting-tasks-refused")
        assertFalse(shows("Basement job 7"))
        press("Show 4 more")
        waitFor("Basement job 7")
    }
}
