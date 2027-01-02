package com.loonext.android

import com.loonext.android.features.settings.SettingsSection
import com.loonext.android.push.parsePush
import com.loonext.android.push.queryParam
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.net.URI
import java.time.LocalDate

/**
 * Where a notification tap lands. Every push the server sends resolves through
 * here, and a link that resolves to nothing is a tap that appears to do nothing.
 */
class DeepLinkTest {
    private companion object {
        const val CONVERSATION = "c0000000-0000-4000-8000-000000000001"
        const val MESSAGE = "e0000000-0000-4000-8000-000000000002"
        const val TASK = "70000000-0000-4000-8000-000000000003"
        const val CALL = "50000000-0000-4000-8000-000000000004"
        const val OTHER_CALL = "50000000-0000-4000-8000-000000000005"
    }

    @Serializable
    private data class PushRouteVector(
        val url: String,
        val route: String,
        val conversationId: String? = null,
        val taskId: String? = null,
        val messageId: String? = null,
        val sessionId: String? = null,
        val transferId: String? = null,
        val section: String? = null,
        val day: String? = null,
        val line: String? = null,
        val anchor: String? = null,
    )

    @Test
    fun `push routes land on the destinations in the shared fixture`() {
        val fixture = repoDir("packages/shared/vectors/push-routes.json")
        val cases = Json.decodeFromString<List<PushRouteVector>>(fixture.readText())
        assertTrue(cases.isNotEmpty())
        val sections = mapOf(
            "billing" to SettingsSection.Billing,
            "hours" to SettingsSection.Hours,
            "notifications" to SettingsSection.Notifications,
            "numbers" to SettingsSection.Numbers,
            "profile" to SettingsSection.Account,
            "usage" to SettingsSection.Usage,
        )
        for (vector in cases) {
            val url = requireNotNull(parsePush(mapOf("url" to vector.url)).url) { vector.url }
            val expected = when (vector.route) {
                "inbox" -> DeepLink.Inbox
                "myInbox" -> DeepLink.MyInbox(vector.line)
                "tasks" -> DeepLink.Tasks
                "myTasks" -> DeepLink.MyTasks
                "planner" -> DeepLink.Planner(vector.day?.let(LocalDate::parse))
                "thread" -> DeepLink.Thread(
                    requireNotNull(vector.conversationId), vector.taskId, vector.messageId,
                )
                "task" -> DeepLink.Task(requireNotNull(vector.taskId))
                "calls" -> DeepLink.Calls(vector.sessionId, vector.transferId)
                "forYou" -> DeepLink.ForYou
                "settings" -> DeepLink.Settings(sections.getValue(requireNotNull(vector.section)), vector.anchor)
                else -> error("Unknown fixture route: ${vector.route}")
            }
            val actual = deepLinkFor(
                URI(url).path.split('/').filter(String::isNotEmpty),
                taskParam = queryParam(url, "task"),
                callParam = queryParam(url, "call"),
                messageParam = queryParam(url, "message"),
                transferParam = queryParam(url, "transfer"),
                assigneeParam = queryParam(url, "assignee"),
                dayParam = queryParam(url, "day"),
                lineParam = queryParam(url, "line"),
                fragment = URI(url).fragment,
            )
            assertEquals(vector.url, expected, actual)
        }
    }

    @Test
    fun `a thread link can name the message to open at`() {
        assertEquals(
            DeepLink.Thread(CONVERSATION, messageId = MESSAGE),
            deepLinkFor(listOf("inbox", CONVERSATION), messageParam = MESSAGE),
        )
        assertNull((deepLinkFor(listOf("inbox", CONVERSATION), messageParam = " ") as DeepLink.Thread).messageId)
    }

    @Test
    fun `a thread link opens the thread`() {
        assertEquals(
            DeepLink.Thread(CONVERSATION),
            deepLinkFor(listOf("inbox", CONVERSATION)),
        )
    }

    @Test
    fun `a task reminder opens the job over its customer's thread`() {
        // The server points reminders at /inbox/<conv>?task=<id> so one tap
        // carries the address and checklist AND the thread they are about.
        assertEquals(
            DeepLink.Thread(CONVERSATION, TASK),
            deepLinkFor(listOf("inbox", CONVERSATION), taskParam = TASK),
        )
    }

    @Test
    fun `a task with no thread behind it opens its own page`() {
        assertEquals(DeepLink.Task(TASK), deepLinkFor(listOf("tasks", TASK)))
    }

    @Test
    fun `every tasks page lands on the list`() {
        // An old link such as /tasks?view=calendar has no more to its path than /tasks.
        assertEquals(DeepLink.Tasks, deepLinkFor(listOf("tasks")))
    }

    @Test
    fun `a task named in the query opens it`() {
        assertEquals(DeepLink.Task(TASK), deepLinkFor(listOf("tasks"), taskParam = TASK))
    }

    @Test
    fun `a blank task param is not a task`() {
        assertEquals(
            DeepLink.Thread(CONVERSATION),
            deepLinkFor(listOf("inbox", CONVERSATION), taskParam = "  "),
        )
    }

    @Test
    fun `the legacy conversations path still resolves`() {
        assertEquals(
            DeepLink.Thread(CONVERSATION),
            deepLinkFor(listOf("conversations", CONVERSATION)),
        )
    }

    @Test
    fun `a call link carries its session`() {
        assertEquals(DeepLink.Calls(CALL), deepLinkFor(listOf("calls"), callParam = CALL))
        assertEquals(DeepLink.Calls(null), deepLinkFor(listOf("calls")))
    }

    @Test
    fun `for you opens the personal queue`() {
        assertEquals(DeepLink.ForYou, deepLinkFor(listOf("for-you")))
    }

    @Test
    fun `a call PERMALINK carries its session too`() {
        // #336: /calls/<session> matched the "calls" branch and then read only
        // the query param, so a permalink somebody was handed resolved to the
        // empty calls list — the "tap appears to do nothing" this table exists
        // to prevent.
        assertEquals(DeepLink.Calls(CALL), deepLinkFor(listOf("calls", CALL)))
    }

    @Test
    fun `the path wins over the wake param`() {
        // The query form is the ring-wake link a push sends; a path segment is
        // only present when a human followed a link to one specific call.
        assertEquals(
            DeepLink.Calls(CALL),
            deepLinkFor(listOf("calls", CALL), callParam = OTHER_CALL),
        )
    }

    @Test
    fun `a blank call segment falls back to the param`() {
        assertEquals(
            DeepLink.Calls(CALL),
            deepLinkFor(listOf("calls", "  "), callParam = CALL),
        )
    }

    @Test
    fun `a link whose id is not a record opens the list it belongs to`() {
        assertEquals(DeepLink.Inbox, deepLinkFor(listOf("inbox", "../me")))
        assertEquals(DeepLink.Thread(CONVERSATION), deepLinkFor(listOf("inbox", CONVERSATION), "a/b", null, "c?d"))
        assertEquals(DeepLink.Tasks, deepLinkFor(listOf("tasks", "$TASK/photos/share")))
        assertEquals(DeepLink.Calls(null), deepLinkFor(listOf("calls"), callParam = "one", transferParam = OTHER_CALL))
        assertEquals(DeepLink.Calls(CALL), deepLinkFor(listOf("calls"), callParam = CALL, transferParam = "two"))
    }

    @Test
    fun `an unknown path resolves to nothing rather than guessing`() {
        // `/settings` USED TO BE ON THIS LIST and is deliberately off it — see
        // the settings tests below. Nothing else moved: a path this client has
        // never heard of still resolves to nothing, because there is no screen
        // it could honestly stand for.
        assertNull(deepLinkFor(emptyList()))
        assertNull(deepLinkFor(listOf("billing")))
    }

    // -- #523: the settings links the server actually sends --------------------

    /**
     * THE DEFECT. `/settings/billing` fell through to `else -> null`, so tapping
     * the "a number is on hold" push opened the INBOX. The notification's own
     * body is "Open Loonext to see which number, and how to bring it back", and
     * the screen it names was two navigations away from where the tap landed.
     */
    @Test
    fun `a settings link opens the section it names`() {
        assertEquals(
            DeepLink.Settings(SettingsSection.Billing),
            deepLinkFor(listOf("settings", "billing")),
        )
        assertEquals(
            DeepLink.Settings(SettingsSection.Numbers),
            deepLinkFor(listOf("settings", "numbers")),
        )
    }

    /**
     * EVERY SETTINGS LINK THE SERVER SENDS, resolved against the server's own
     * source rather than against a path copied into this file.
     *
     * Four pushes point into settings — the #523 hold, the cancellation notice
     * and both grace warnings — and all four resolved to null. A test carrying
     * its own copy of "/settings/billing" would keep passing on the day one of
     * them starts pointing somewhere this client cannot open, which is the only
     * way this defect can come back.
     */
    @Test
    fun `every settings path the API pushes resolves to a section`() {
        val paths = listOf(
            "apps/api/src/webhooks/stripe.ts",
            "apps/api/src/billing/grace.ts",
            "apps/api/src/billing/cancellation-notice.ts",
        ).flatMap { file ->
            Regex("path:\\s*\"(/settings[^\"]*)\"").findAll(repoDir(file).readText())
                .map { file to it.groupValues[1] }
                .toList()
        }
        assertTrue(
            "no `path: \"/settings…\"` found in the notification senders. If the " +
                "pushes moved, point this guard at the new files rather than " +
                "deleting it — an unresolvable push is a tap that opens the inbox",
            paths.isNotEmpty(),
        )
        paths.forEach { (file, path) ->
            val link = deepLinkFor(path.trim('/').split("/"))
            assertNotNull("$file pushes `$path`, which this client cannot open", link)
            val section = (link as DeepLink.Settings).section
            assertNotNull(
                "$file pushes `$path` and it resolves only to the settings hub. " +
                    "The reader was told something specific and has to go looking " +
                    "for it — add the slug to settingsSectionFor()",
                section,
            )
        }
    }

    /**
     * THE SLUGS ARE THE WEB'S ROUTE FOLDERS, and this is what makes that claim
     * true rather than a comment.
     *
     * The server builds these links out of `APP_ORIGIN`, so the set it can send
     * is exactly what exists under the web's settings routes. A slug invented
     * here would be a mapping that never fires; a web route renamed without this
     * client noticing is a push that quietly lands on the hub. Both fail here.
     */
    @Test
    fun `every mapped slug is a real settings route on the web`() {
        val src = mainSource("MainActivity.kt")
        val start = src.indexOf("fun settingsSectionFor(")
        assertTrue("settingsSectionFor was renamed; point this guard at it", start > 0)
        val body = src.substring(start, src.indexOf("else ->", start))
        val slugs = Regex("\"([a-z-]+)\"").findAll(body).map { it.groupValues[1] }.toList()
        assertTrue("the mapping table is empty", slugs.size >= 10)

        val routes = webSettingsRoutes()
        slugs.forEach { slug ->
            assertTrue(
                "`$slug` is mapped to a settings section but there is no " +
                    "apps/web/src/app/(app)/settings/$slug for the server to link " +
                    "to. Either it was never a route or the web renamed it, and a " +
                    "push aimed at the new name now opens the hub. Routes found: " +
                    routes.sorted(),
                routes.contains(slug),
            )
        }
    }

    /**
     * AN UNKNOWN SLUG OPENS THE HUB, WHICH IS NOT A GUESS.
     *
     * Every one of these IS a settings link, so the settings hub is a true answer
     * to it — one tap from the section, with the section list in front of the
     * reader. The alternative is null, and null means the inbox: a screen with no
     * relationship at all to what the notification said. Same call `parsePush`
     * makes for an unknown `kind`, and for the same reason — a slug this build
     * does not know is a newer server, not a bad link.
     */
    @Test
    fun `a settings link this build does not know still lands in settings`() {
        assertEquals(DeepLink.Settings(null), deepLinkFor(listOf("settings")))
        assertEquals(
            DeepLink.Settings(null),
            deepLinkFor(listOf("settings", "something-shipped-last-tuesday")),
        )
    }

    // -- reading the other languages ------------------------------------------

    /**
     * Fails rather than skips when the other tree is not there. A cross-language
     * guard that quietly passes because it could not find the other language
     * reads as protection in the file and provides none.
     */
    private fun repoDir(relative: String): File {
        listOf("", "../", "../../", "../../../").forEach { prefix ->
            val f = File("$prefix$relative")
            if (f.exists()) return f
        }
        fail("$relative not found from ${File(".").absolutePath}")
        error("unreachable")
    }

    /**
     * The settings route folders, plus an old address the web still sends on to
     * one of them. A redirect to anywhere else does not count.
     */
    private fun webSettingsRoutes(): Set<String> {
        val folders = repoDir("apps/web/src/app/(app)/settings")
            .listFiles()
            .orEmpty()
            .filter { it.isDirectory }
            .map { it.name }
            .toSet()
        val redirects = Regex(
            "source: \"/settings/([a-z-]+)\",\\s*destination: \"/settings/([a-z-]+)\"",
        ).findAll(repoDir("apps/web/next.config.ts").readText())
            .filter { it.groupValues[2] in folders }
            .map { it.groupValues[1] }
        return folders + redirects
    }

    private fun mainSource(relative: String): String {
        listOf(
            "src/main/kotlin/com/loonext/android",
            "app/src/main/kotlin/com/loonext/android",
            "apps/android/app/src/main/kotlin/com/loonext/android",
        ).forEach { base ->
            val f = File(base, relative)
            if (f.exists()) return f.readText()
        }
        fail("source not found: $relative (cwd=${File(".").absolutePath})")
        error("unreachable")
    }
}
