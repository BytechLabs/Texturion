package com.loonext.android.features.tasks

import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.net.ApiClient
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Wire-level checks of the binding task invariants: derived done is ALWAYS a
 * message PATCH (a task has no done column), metadata clears send explicit
 * JSON nulls, and delete is the task soft-delete route.
 */
class TaskMutationsTest {

    private class FakeSessions : SessionSource {
        val flow = MutableStateFlow<Session?>(
            Session(
                accessToken = "token-1",
                refreshToken = "refresh-1",
                expiresAt = System.currentTimeMillis() / 1000 + 3600,
                userId = "user-1",
                email = "a@b.c",
            ),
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
    private lateinit var mutations: TaskMutations

    @Before
    fun setUp() {
        server = MockWebServer().also { it.start() }
        val api = ApiClient(
            http = OkHttpClient(),
            baseUrl = server.url("/").toString().trimEnd('/'),
            sessionStore = FakeSessions(),
            supabaseAuth = SupabaseAuth(
                client = OkHttpClient(),
                supabaseUrl = server.url("/gotrue").toString(),
                publishableKey = "pk",
            ),
        )
        mutations = TaskMutations(api)
    }

    @After
    fun tearDown() {
        server.close()
    }

    private val messageBody = """
        {"id":"m1","conversation_id":"cv1","direction":"inbound","body":"hi",
         "status":"received","created_at":"2026-07-15T12:00:00Z",
         "done_at":"2026-07-15T13:00:00Z","done_by_user_id":"u1"}
    """.trimIndent()

    private val taskBody = """
        {"id":"t1","company_id":"c1","message_id":"m1","conversation_id":"cv1",
         "title":"Send the quote","created_by_user_id":"u1",
         "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z",
         "done":false,"status":"open"}
    """.trimIndent()

    @Test
    fun `derived done writes PATCH on the SOURCE MESSAGE, never a task route`() = runTest {
        server.enqueue(MockResponse(body = messageBody))
        mutations.setTaskDone("c1", null, "m1", true)
        val recorded = server.takeRequest()
        assertEquals("PATCH", recorded.method)
        assertEquals("/v1/messages/m1", recorded.url.encodedPath)
        assertEquals("""{"done":true}""", recorded.body?.utf8())
        assertEquals("c1", recorded.headers["X-Company-Id"])
    }

    @Test
    fun `clearing the due date sends an explicit JSON null`() = runTest {
        server.enqueue(MockResponse(body = taskBody))
        mutations.setDue("c1", "t1", null, ZoneId.of("America/Toronto"))
        val recorded = server.takeRequest()
        assertEquals("PATCH", recorded.method)
        assertEquals("/v1/tasks/t1", recorded.url.encodedPath)
        assertEquals("""{"due_at":null}""", recorded.body?.utf8())
    }

    @Test
    fun `a due day goes out as a day, and gains a time only when it has one`() = runTest {
        val toronto = ZoneId.of("America/Toronto")
        val day = LocalDate.of(2026, 12, 24)
        repeat(2) { server.enqueue(MockResponse(body = taskBody)) }
        mutations.setDue("c1", "t1", TaskDue(day), toronto)
        assertEquals("""{"due_on":"2026-12-24"}""", server.takeRequest().body?.utf8())
        mutations.setDue("c1", "t1", TaskDue(day, LocalTime.of(9, 0)), toronto)
        assertEquals("""{"due_at":"2026-12-24T09:00:00-05:00"}""", server.takeRequest().body?.utf8())
    }

    @Test
    fun `replacing the crew sends assignee_ids and an empty list unassigns everyone`() = runTest {
        server.enqueue(MockResponse(body = taskBody))
        mutations.setAssignees("c1", "t1", listOf("u1", "u2"))
        assertEquals("""{"assignee_ids":["u1","u2"]}""", server.takeRequest().body?.utf8())
        server.enqueue(MockResponse(body = taskBody))
        mutations.setAssignees("c1", "t1", emptyList())
        assertEquals("""{"assignee_ids":[]}""", server.takeRequest().body?.utf8())
    }

    private suspend fun keyOfCreate(answer: MockResponse, title: String = "Pour the slab"): String {
        server.enqueue(answer)
        runCatching { mutations.create(companyId = "c1", title = title) }
        return server.takeRequest().headers["Idempotency-Key"].orEmpty()
    }

    @Test
    fun `the same task keeps its key until it is made, then a new one starts`() = runTest {
        val failed = MockResponse(code = 500, body = """{"error":{"code":"internal_error","message":"No."}}""")
        val first = keyOfCreate(failed)
        assertTrue(first.isNotEmpty())
        assertEquals(first, keyOfCreate(MockResponse(code = 201, body = "cut off")))
        assertEquals(first, keyOfCreate(MockResponse(code = 201, body = taskBody)))
        assertNotEquals(first, keyOfCreate(MockResponse(code = 201, body = taskBody)))
    }

    @Test
    fun `a changed task gets its own key, and so does one whose key was turned down`() = runTest {
        val failed = MockResponse(code = 500, body = """{"error":{"code":"internal_error","message":"No."}}""")
        val first = keyOfCreate(failed)
        val changed = keyOfCreate(MockResponse(code = 409, body = """{"error":{"code":"conflict","message":"Used."}}"""), title = "Pour the step")
        assertNotEquals(first, changed)
        assertNotEquals(changed, keyOfCreate(failed, title = "Pour the step"))
    }

    @Test
    fun `create sends the whole crew, and an empty one means nobody`() = runTest {
        server.enqueue(MockResponse(code = 201, body = taskBody))
        mutations.create(
            companyId = "c1",
            title = "Pour the slab",
            assigneeIds = listOf("u1", "u2"),
            dueAt = null,
        )
        assertEquals(
            """{"title":"Pour the slab","assignee_ids":["u1","u2"]}""",
            server.takeRequest().body?.utf8(),
        )
        server.enqueue(MockResponse(code = 201, body = taskBody))
        mutations.create(
            companyId = "c1", title = "Nobody",
            assigneeIds = emptyList(), dueAt = null,
        )
        assertEquals("""{"title":"Nobody","assignee_ids":[]}""", server.takeRequest().body?.utf8())
    }

    @Test
    fun `bulk assign adds people by assignee_ids`() = runTest {
        server.enqueue(MockResponse(body = """{"action":"assign","matched":1}"""))
        mutations.bulk("c1", listOf("t1"), BulkTaskChange("assign", assigneeIds = listOf("u2", "u3")))
        assertEquals(
            """{"action":"assign","ids":["t1"],"assignee_ids":["u2","u3"]}""",
            server.takeRequest().body?.utf8(),
        )
    }

    @Test
    fun `bulk unassign sends an explicit JSON null`() = runTest {
        server.enqueue(MockResponse(body = """{"action":"assign","matched":1}"""))
        mutations.bulk("c1", listOf("t1"), BulkTaskChange("assign", unassign = true))
        assertEquals(
            """{"action":"assign","ids":["t1"],"target_user_id":null}""",
            server.takeRequest().body?.utf8(),
        )
    }

    @Test
    fun `the open list reads every page and keeps a task that moved between them once`() = runTest {
        fun page(ids: List<String>, next: String?) = MockResponse(
            body = """{"data":[${ids.joinToString(",") { taskBody.replace("\"t1\"", "\"$it\"") }}],"next_cursor":${next?.let { "\"$it\"" }}}""",
        )
        server.enqueue(page(listOf("a", "b"), next = "p2"))
        server.enqueue(page(listOf("b", "c"), next = null))
        val list = mutations.openTasks("c1")
        assertEquals(listOf("a", "b", "c"), list.data.map { it.id })
        assertEquals(null, list.next_cursor)
        val first = server.takeRequest().url
        assertEquals("open", first.queryParameter("status"))
        assertEquals("all", first.queryParameter("assigned_user_id"))
        assertEquals("100", first.queryParameter("limit"))
        assertEquals("p2", server.takeRequest().url.queryParameter("cursor"))
    }

    @Test
    fun `create threads the confirmed address as a nested block with provenance`() = runTest {
        server.enqueue(MockResponse(code = 201, body = taskBody))
        mutations.create(
            companyId = "c1",
            messageId = "m1",
            title = "Fix the sink",
            dueAt = null,
            address = com.loonext.android.core.model.TaskAddressInput(
                street = "12 Elm St",
                unit = null,
                city = "Toronto",
                state = null,
                postal_code = null,
                country = null,
                provenance = "message",
            ),
        )
        val recorded = server.takeRequest()
        assertEquals("POST", recorded.method)
        assertEquals("/v1/tasks", recorded.url.encodedPath)
        assertEquals(
            """{"message_id":"m1","independent_source":true,"title":"Fix the sink","address":""" +
                """{"street":"12 Elm St","unit":null,"city":"Toronto","state":null,""" +
                """"postal_code":null,"country":null,"provenance":"message"}}""",
            recorded.body?.utf8(),
        )
    }

    @Test
    fun `setAddress sends the address object with provenance`() = runTest {
        server.enqueue(MockResponse(body = taskBody))
        mutations.setAddress(
            "c1",
            "t1",
            com.loonext.android.core.model.TaskAddressInput(
                city = "Ottawa",
                provenance = "manual",
            ),
        )
        val recorded = server.takeRequest()
        assertEquals("PATCH", recorded.method)
        assertEquals("/v1/tasks/t1", recorded.url.encodedPath)
        assertEquals(
            """{"address":{"street":null,"unit":null,"city":"Ottawa","state":null,""" +
                """"postal_code":null,"country":null,"provenance":"manual"}}""",
            recorded.body?.utf8(),
        )
    }

    @Test
    fun `clearing the address sends an explicit top-level null`() = runTest {
        server.enqueue(MockResponse(body = taskBody))
        mutations.setAddress("c1", "t1", null)
        assertEquals("""{"address":null}""", server.takeRequest().body?.utf8())
    }

    @Test
    fun `delete is the task soft-delete route`() = runTest {
        server.enqueue(MockResponse(code = 204))
        mutations.delete("c1", "t1")
        val recorded = server.takeRequest()
        assertEquals("DELETE", recorded.method)
        assertEquals("/v1/tasks/t1", recorded.url.encodedPath)
    }

    private val callTaskBody = """
        {"id":"t2","company_id":"c1","message_id":null,"conversation_id":"cv1",
         "source":{"kind":"call","id":"call1"},
         "title":"Call from Ana","created_by_user_id":"u1",
         "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-01T00:00:00Z"}
    """.trimIndent()

    @Test
    fun `a call task writes done on the TASK, a message task on its message`() = runTest {
        val json = kotlinx.serialization.json.Json { ignoreUnknownKeys = true }
        val callTask = json.decodeFromString<com.loonext.android.core.model.Task>(callTaskBody)
        val messageTask = json.decodeFromString<com.loonext.android.core.model.Task>(taskBody)

        server.enqueue(MockResponse(body = callTaskBody))
        mutations.setTaskDone("c1", callTask.id, callTask.message_id, true)
        val call = server.takeRequest()
        assertEquals("PATCH", call.method)
        assertEquals("/v1/tasks/t2", call.url.encodedPath)
        assertEquals("""{"done":true}""", call.body?.utf8())

        server.enqueue(MockResponse(body = messageBody))
        mutations.setTaskDone("c1", messageTask.id, messageTask.message_id, true)
        assertEquals("/v1/messages/m1", server.takeRequest().url.encodedPath)
    }

    @Test
    fun `promoting a call sends source_call_id and no message_id`() = runTest {
        server.enqueue(MockResponse(code = 201, body = callTaskBody))
        mutations.create(
            companyId = "c1",
            title = "Call from Ana",
            dueAt = null,
            sourceCallId = "call1",
        )
        val recorded = server.takeRequest()
        assertEquals("/v1/tasks", recorded.url.encodedPath)
        assertEquals("""{"source_call_id":"call1","independent_source":true,"title":"Call from Ana"}""", recorded.body?.utf8())
    }

    @Test
    fun `a standalone task sends a title and its links, no source`() = runTest {
        server.enqueue(MockResponse(code = 201, body = callTaskBody))
        mutations.create(
            companyId = "c1",
            title = "Order a filter",
            assigneeIds = listOf("u1"),
            dueAt = null,
            contactId = "k1",
        )
        assertEquals(
            """{"title":"Order a filter","assignee_ids":["u1"],"contact_id":"k1"}""",
            server.takeRequest().body?.utf8(),
        )

        server.enqueue(MockResponse(code = 201, body = callTaskBody))
        mutations.create(
            companyId = "c1",
            title = "Call back",
            dueAt = null,
            conversationId = "v1",
        )
        assertEquals("""{"title":"Call back","conversation_id":"v1"}""", server.takeRequest().body?.utf8())
    }

    @Test
    fun `comments go to the task's own routes and the activity pages by cursor`() = runTest {
        val comment = """
            {"kind":"comment","id":"k1","body":"hi","created_at":"2026-11-10T12:00:00Z",
             "author":{"user_id":"u1","display_name":"Rehman"},"attachments":[]}
        """.trimIndent()
        server.enqueue(MockResponse(code = 201, body = comment))
        assertEquals("k1", mutations.addComment("c1", "t1", "hi", "k1", "user-1").id)
        val posted = server.takeRequest()
        // D226: the comment's own id, so a second try saves it once.
        assertEquals("k1", posted.headers["Idempotency-Key"])
        assertEquals("POST", posted.method)
        assertEquals("/v1/tasks/t1/comments", posted.url.encodedPath)
        assertEquals("""{"body":"hi"}""", posted.body?.utf8())

        server.enqueue(MockResponse(body = """{"data":[$comment],"next_cursor":"abc"}"""))
        val page = mutations.activity("c1", "t1", cursor = "abc")
        assertEquals("abc", page.next_cursor)
        val fetched = server.takeRequest()
        assertEquals("/v1/tasks/t1/activity", fetched.url.encodedPath)
        assertEquals("abc", fetched.url.queryParameter("cursor"))

        server.enqueue(MockResponse(code = 204))
        mutations.deleteComment("c1", "t1", "k1")
        val deleted = server.takeRequest()
        assertEquals("DELETE", deleted.method)
        assertEquals("/v1/tasks/t1/comments/k1", deleted.url.encodedPath)
    }
}
