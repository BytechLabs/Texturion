package com.loonext.android.features.tasks

import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.model.TaskFeedItem
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.features.compose.ComposerDrafts
import com.loonext.android.features.compose.ComposerState
import com.loonext.android.features.thread.PickedMention
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** #690 and #689 G: links, references and quick add. */
class TaskLinksTest {
    private val me = "11111111-1111-4111-8111-111111111111"
    private val sam = "22222222-2222-4222-8222-222222222222"
    private val customer = "44444444-4444-4444-8444-444444444444"

    private fun obj(vararg pairs: Pair<String, Any>): JsonObject = buildJsonObject {
        for ((k, v) in pairs) {
            when (v) {
                is Boolean -> put(k, JsonPrimitive(v))
                else -> put(k, JsonPrimitive(v.toString()))
            }
        }
    }

    // --- activity sentences ------------------------------------------------------

    private fun feed(kind: String, build: (TaskFeedItem) -> TaskFeedItem = { it }) =
        build(TaskFeedItem(kind = kind, id = "i1", created_at = "2026-11-10T12:00:00Z"))

    @Test
    fun `a link event reads as blocked by, sub-task of and their removals`() {
        fun event(name: String, relation: String, side: String): TaskFeedItem {
            val link = obj("relation" to relation, "task_id" to sam, "title" to "Order the part").let {
                JsonObject(it + ("number" to JsonPrimitive(4)))
            }
            return feed("event") { item ->
                item.copy(event = name, to = if (side == "to") link else null, from = if (side == "from") link else null)
            }
        }
        assertEquals(
            "Rehman marked it blocked by T-4 Order the part",
            taskHistorySentence(event("link_added", "blocked_by", "to"), "Rehman"),
        )
        assertEquals(
            "Rehman made it a sub-task of T-4 Order the part",
            taskHistorySentence(event("link_added", "parent", "to"), "Rehman"),
        )
        assertEquals(
            "Rehman removed T-4 Order the part as a sub-task",
            taskHistorySentence(event("link_removed", "sub_task", "from"), "Rehman"),
        )
        assertEquals("Rehman updated this task", taskHistorySentence(feed("event") { it.copy(event = "link_added") }, "Rehman"))
    }

    @Test
    fun `a reference reads as where it was written and who wrote it`() {
        val inNote = feed("reference") {
            it.copy(
                direction = "in", source_kind = "note",
                contact = com.loonext.android.core.model.TaskRefContact("c1", "Jane Smith"),
            )
        }
        assertEquals(
            "Referenced in a note on the conversation with Jane Smith, by Rehman",
            taskReferenceSentence(inNote, "Rehman"),
        )
        val fromTask = feed("reference") {
            it.copy(
                direction = "in", source_kind = "task_description",
                task = com.loonext.android.core.model.TaskRefTask("t1", 139, "Order the part"),
            )
        }
        assertEquals("Referenced from T-139 Order the part, by Rehman", taskReferenceSentence(fromTask, "Rehman"))
        val toContact = feed("reference") {
            it.copy(
                direction = "out", target_kind = "contact",
                contact = com.loonext.android.core.model.TaskRefContact("c1", "Jane Smith"),
            )
        }
        assertEquals("Linked to customer Jane Smith, by Rehman", taskReferenceSentence(toContact, "Rehman"))
        // French reads too, and no key is left showing.
        assertFalse(taskReferenceSentence(toContact, "Rehman", "fr-CA").contains("taskLinks."))
    }

    @Test
    fun `a refused link is said plainly`() {
        val loop = ApiException(ApiErrorCode.VALIDATION_FAILED, "task_id: that would make a loop.", 422)
        val parent = ApiException(ApiErrorCode.CONFLICT, "That task already has a parent. Remove it first.", 409)
        assertEquals("That would make the two tasks wait on each other.", linkErrorMessage(loop, "en"))
        assertEquals("That task already has a parent.", linkErrorMessage(parent, "en"))
    }

    @Test
    fun `a task is named by its number and title`() {
        assertEquals("T-142 Fix furnace", taskLinkLabel(142, "Fix furnace"))
        assertEquals("Fix furnace", taskLinkLabel(null, "Fix furnace"))
    }

    // --- the SMS composer ------------------------------------------------------

    @Test
    fun `typing a hash into a text to a customer leaves it plain and opens nothing`() {
        assertNull(composerReferenceQuery(isInternalNote = false, text = "#T-142"))
        assertNull(composerReferenceQuery(isInternalNote = false, text = "call #"))
        // The same words in an internal note do open the picker: the gate, not the text, decides.
        assertNotNull(composerReferenceQuery(isInternalNote = true, text = "see #T-14"))

        val drafts = object : ComposerDrafts {
            override suspend fun load(conversationId: String) = ""
            override suspend fun save(conversationId: String, text: String) = Unit
            override suspend fun clear(conversationId: String) = Unit
            override suspend fun loadMentions(conversationId: String) = emptyList<PickedMention>()
            override suspend fun saveMentions(conversationId: String, mentions: List<PickedMention>) = Unit
        }
        val state = ComposerState("conv-1", drafts)
        state.onTextChange("#T-142")
        assertEquals("#T-142", state.text)
    }

    // --- the wire --------------------------------------------------------------

    private class FakeSessions : SessionSource {
        val flow = MutableStateFlow<Session?>(
            Session("token-1", "refresh-1", System.currentTimeMillis() / 1000 + 3600, "user-1", "a@b.c"),
        )
        override val session = flow
        override suspend fun current(): Session? = flow.value
        override suspend fun save(session: Session) {
            flow.value = session
        }

        override suspend fun clear() {
            flow.value = null
        }
    }

    private lateinit var server: MockWebServer
    private lateinit var repo: ReferenceRepository

    @Before
    fun setUp() {
        server = MockWebServer().also { it.start() }
        val api = ApiClient(
            http = OkHttpClient(),
            baseUrl = server.url("/").toString().trimEnd('/'),
            sessionStore = FakeSessions(),
            supabaseAuth = SupabaseAuth(OkHttpClient(), server.url("/gotrue").toString(), "pk"),
        )
        repo = ReferenceRepository(api)
    }

    @After
    fun tearDown() {
        server.close()
    }

    private val links = """{"data":[{"relation":"blocked_by","task_id":"t2","number":4,"title":"Order the part","done":true}]}"""

    @Test
    fun `adding and removing a link use the routes and bodies the server defines`() = runTest {
        server.enqueue(MockResponse(code = 201, body = links))
        val added = repo.addLink("co", "t1", TaskRelation.BLOCKED_BY, "t2")
        val post = server.takeRequest()
        assertEquals("POST", post.method)
        assertEquals("/v1/tasks/t1/links", post.url.encodedPath)
        assertEquals("""{"relation":"blocked_by","task_id":"t2"}""", post.body?.utf8())
        assertEquals(4, added.single().number)
        assertTrue(added.single().done)

        server.enqueue(MockResponse(body = """{"data":[]}"""))
        assertTrue(repo.removeLink("co", "t1", "t2", TaskRelation.BLOCKED_BY).isEmpty())
        val delete = server.takeRequest()
        assertEquals("DELETE", delete.method)
        assertEquals("/v1/tasks/t1/links/t2", delete.url.encodedPath)
        assertEquals("blocked_by", delete.url.queryParameter("relation"))
    }

    @Test
    fun `chips resolve in one request and are remembered`() = runTest {
        server.enqueue(
            MockResponse(
                body = """{"tasks":[{"number":142,"id":"t9","title":"Fix furnace","done":true}],
                    "contacts":[{"prefix":"1a2b3c4d","id":"c1","name":"Jane Smith"}],"conversations":[]}""",
            ),
        )
        val tokens = parseReferenceTokens("see #T-142, #contact-1A2B3C4D and #conv-abcdef01")
        val first = repo.resolve("co-resolve", tokens)
        val request = server.takeRequest()
        assertEquals("/v1/references/resolve", request.url.encodedPath)
        assertEquals("142", request.url.queryParameter("tasks"))
        assertEquals("1a2b3c4d", request.url.queryParameter("contacts"))
        assertEquals("abcdef01", request.url.queryParameter("conversations"))
        val task = first["t:142"] as ResolvedRef.TaskRef
        assertTrue(task.done)
        assertEquals("T-142 Fix furnace, finished", referenceChipLabel(tokens[0], task, "en"))
        assertEquals("Jane Smith", referenceChipLabel(tokens[1], first["c:1a2b3c4d"]!!, "en"))
        // The conversation that did not resolve stays plain text.
        assertNull(first["v:abcdef01"])
        // A second read inside the minute asks nobody.
        val before = server.requestCount
        repo.resolve("co-resolve", tokens)
        assertEquals(before, server.requestCount)
    }

    @Test
    fun `a task is found by number or title without naming a status`() = runTest {
        server.enqueue(MockResponse(body = """{"data":[]}"""))
        repo.searchTasks("co", "T-142")
        val request = server.takeRequest()
        assertEquals("/v1/tasks", request.url.encodedPath)
        assertEquals("T-142", request.url.queryParameter("q"))
        assertNull(request.url.queryParameter("status"))
    }

    @Test
    fun `a conversation and a customer list their linked tasks`() = runTest {
        server.enqueue(MockResponse(body = """{"data":[{"id":"t1","number":7,"title":"Visit","done":false,"how":["anchored","mentioned"]}]}"""))
        val rows = repo.linkedTasksOfConversation("co", "cv1")
        assertEquals("/v1/conversations/cv1/linked-tasks", server.takeRequest().url.encodedPath)
        assertEquals(listOf("anchored", "mentioned"), rows.single().how)
        server.enqueue(MockResponse(body = """{"data":[]}"""))
        repo.linkedTasksOfContact("co", "ct1")
        assertEquals("/v1/contacts/ct1/linked-tasks", server.takeRequest().url.encodedPath)
    }

    @Test
    fun `quick add preview names only what was understood`() {
        val result = parseQuickAdd(
            "Fix furnace @sam tomorrow 9am #urgent",
            QuickAddContext(
                now = java.time.Instant.parse("2026-11-11T15:30:00Z"),
                timeZone = "America/Toronto",
                selfUserId = me,
                members = listOf(QuickAddMember(sam, "Sam Rivera")),
                labels = emptyList(),
            ),
        )
        val lines = quickAddPreviewLines(result, dueText = { "due:$it" }, priorityText = { "pri:$it" })
        assertEquals(
            listOf("quickAdd.assigneeLabel", "quickAdd.dueLabel", "quickAdd.priorityLabel"),
            lines.map { it.labelKey },
        )
        assertEquals("Fix furnace", result.title)
        assertTrue(quickAddPreviewLines(parseQuickAdd("Order the part", QuickAddContext(java.time.Instant.EPOCH, "UTC", me, emptyList(), emptyList())), { it }, { it }).isEmpty())
    }
}
