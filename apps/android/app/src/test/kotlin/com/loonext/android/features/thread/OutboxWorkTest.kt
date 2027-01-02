package com.loonext.android.features.thread

import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.data.SavedTick
import com.loonext.android.core.model.ChecklistChange
import com.loonext.android.core.model.ChecklistLine
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.ApiException
import com.loonext.android.features.contacts.MultipartClient
import com.loonext.android.features.tasks.TaskMutations
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import mockwebserver3.SocketEffect
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** D226: ticks and notes made with no signal are kept, and go once there is one. */
class OutboxWorkTest {
    private class Request(val path: String, val body: String, val key: String?)

    private class FakeSessions : SessionSource {
        override val session = MutableStateFlow<Session?>(
            Session("jwt", "refresh", System.currentTimeMillis() / 1000 + 3600, "u1", "a@example.test"),
        )

        override suspend fun current() = session.value
        override suspend fun save(session: Session) = Unit
        override suspend fun clear() = Unit
    }

    private val store = FakeOutbox()
    private val notices = mutableListOf<QueuedSend>()
    private val requests = CopyOnWriteArrayList<Request>()
    private lateinit var server: MockWebServer
    private lateinit var outbox: OutboxCoordinator
    private var signal = true
    private var answer: (Request) -> MockResponse = ::ok

    private val uploads get() = requests.filter { it.path == "/v1/attachments" }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (!signal) return dropped()
                val seen = Request(request.url.encodedPath, request.body?.utf8().orEmpty(), request.headers["Idempotency-Key"])
                requests += seen
                return answer(seen)
            }
        }
        server.start()
        val base = server.url("/").toString().trimEnd('/')
        val http = OkHttpClient.Builder().retryOnConnectionFailure(false).build()
        val api = ApiClient(http, base, FakeSessions(), SupabaseAuth(http, base, "pk"))
        outbox = OutboxCoordinator(
            store = store,
            repository = MessagingRepository(api),
            tasks = TaskMutations(api),
            files = MultipartClient(api, base),
            activeUserId = { "u1" },
            locale = { "en" },
            notice = { notices += it },
        )
    }

    @After
    fun tearDown() = server.close()

    private fun dropped() = MockResponse.Builder().onResponseStart(SocketEffect.CloseSocket()).build()

    private fun ok(request: Request): MockResponse = MockResponse(
        code = 200,
        body = when {
            request.path.endsWith("/notes") ->
                """{"id":"n1","conversation_id":"cv1","direction":"note","body":"Done","created_at":"2026-12-25T10:00:00Z"}"""
            request.path.endsWith("/comments") ->
                """{"kind":"comment","id":"k1","body":"Done","created_at":"2026-12-25T10:00:00Z","attachments":[]}"""
            request.path == "/v1/attachments" ->
                """{"id":"a1","owner_type":"note","owner_id":"n1","created_at":"2026-12-25T10:00:00Z"}"""
            else -> "{}"
        },
    )

    private fun refuse(status: Int, code: String) =
        MockResponse(code = status, body = """{"error":{"code":"$code","message":"No."}}""")

    private fun note(conversationId: String = "cv1") = QueuedSend(
        localId = "note-1",
        companyId = "c1",
        conversationId = conversationId,
        body = "Done",
        createdAt = "2026-12-25T10:00:00Z",
        ownerUserId = "u1",
        kind = QueuedKind.NOTE,
        taskId = "t1",
    )

    private fun files(vararg names: String) = names.map { name -> OutboxMediaBytes("text/plain", name) { name.encodeToByteArray() } }

    @Test
    fun `a tick made with no signal is kept, shown, and sent when there is one`() = runTest {
        signal = false
        outbox.setTaskDone("c1", "t1", "m1", true)
        assertEquals(listOf("t1" to true), outbox.savedTicks().map { it.taskId to it.done })

        signal = true
        outbox.flush()
        assertEquals(listOf("/v1/messages/m1"), requests.map { it.path })
        assertEquals(emptyList<SavedTick>(), outbox.savedTicks())
    }

    @Test
    fun `only the last answer for a task is sent`() = runTest {
        signal = false
        outbox.setTaskDone("c1", "t1", null, true)
        outbox.setTaskDone("c1", "t1", null, false)
        signal = true
        outbox.flush()
        assertEquals(listOf("""{"done":false}"""), requests.map { it.body })
    }

    @Test
    fun `changes to a checklist wait for a signal and go in order`() = runTest {
        signal = false
        outbox.changeChecklist("c1", "t1", ChecklistChange(add = listOf(ChecklistLine("l1", "Mop")), at = 0))
        outbox.changeChecklist("c1", "t1", ChecklistChange(id = "l1", done = true))
        outbox.changeChecklist("c1", "t1", ChecklistChange(remove = "l2"))
        assertEquals(3, outbox.savedTicks().mapNotNull { it.checklist }.size)

        signal = true
        outbox.flush()
        assertEquals(
            listOf(
                """/v1/tasks/t1/checklist {"items":[{"id":"l1","text":"Mop"}],"at":0}""",
                """/v1/tasks/t1/checklist/l1 {"done":true}""",
                "/v1/tasks/t1/checklist/l2",
            ),
            requests.map { "${it.path} ${it.body}".trim() },
        )
        assertEquals(emptyList<SavedTick>(), outbox.savedTicks())
    }

    @Test
    fun `a tick the server refuses says so to whoever is looking`() = runTest {
        answer = { refuse(403, "forbidden") }
        assertTrue(runCatching { outbox.setTaskDone("c1", "t1", null, true) }.exceptionOrNull() is ApiException)
        assertTrue(store.rows.isEmpty())
        assertTrue(notices.isEmpty())
    }

    @Test
    fun `a tick refused later is told by a notification and is not kept`() = runTest {
        signal = false
        outbox.setTaskDone("c1", "t1", null, true)
        signal = true
        answer = { refuse(404, "not_found") }
        outbox.flush()
        assertEquals(listOf("t1"), notices.map { it.taskId })
        assertTrue(store.rows.isEmpty())
    }

    @Test
    fun `a note goes on once with its files, picking up where the signal dropped`() = runTest {
        assertTrue(outbox.keep(note(), files("one.txt", "two.txt")))
        answer = { request -> if (uploads.size == 2) dropped() else ok(request) }
        outbox.flush()
        val left = store.rows.single()
        assertEquals("n1", left.savedNoteId)
        assertEquals(listOf("two.txt"), left.media.map { it.name })

        answer = ::ok
        outbox.flush()
        assertTrue(store.rows.isEmpty())
        assertEquals("note-1", requests.single { it.path.endsWith("/notes") }.key)
        assertTrue(uploads.last().body.contains("two.txt"))
    }

    @Test
    fun `a note waits when the answer to it or to its file is cut off halfway`() = runTest {
        fun cutShort() = MockResponse.Builder().body("{}".padEnd(4_000)).onResponseBody(SocketEffect.CloseSocket()).build()
        outbox.keep(note(), files("one.txt"))
        answer = { cutShort() }
        outbox.flush()
        assertFalse(store.rows.single().blocked)

        answer = { request -> if (uploads.isEmpty()) ok(request) else cutShort() }
        outbox.flush()
        assertFalse(store.rows.single().blocked)

        answer = ::ok
        outbox.flush()
        assertTrue(store.rows.isEmpty())
    }

    @Test
    fun `one file the server will not take does not hold back the others`() = runTest {
        outbox.keep(note(), files("bad.txt", "good.txt"))
        answer = { request -> if ("bad.txt" in request.body) refuse(422, "validation_failed") else ok(request) }
        outbox.flush()
        val left = store.rows.single()
        assertEquals(listOf("bad.txt"), left.media.map { it.name })
        assertTrue(left.blocked)
        assertEquals(2, uploads.size)
    }

    @Test
    fun `a note on a task with no conversation is a comment under its own id`() = runTest {
        outbox.keep(note(conversationId = ""), files("one.txt"))
        outbox.flush()
        assertEquals("note-1", requests.single { it.path == "/v1/tasks/t1/comments" }.key)
        assertTrue(uploads.single().body.contains("task_comment"))
    }

    @Test
    fun `a week without a signal does not make a note stale`() = runTest {
        outbox.keep(note().copy(createdAt = "2020-01-01T00:00:00Z"), emptyList())
        outbox.flush()
        assertTrue(store.rows.isEmpty())
    }

    private val firstText = ComposeBody(phone_e164 = "+14165550142", phone_number_id = "n1", body = "Hi, it's Sam.")
    private val conversation = """{"conversation":{"id":"c9","company_id":"co1","contact_id":"p9","phone_number_id":"n1",
        "status":"open","is_spam":false,"last_message_at":"2026-12-25T12:00:00Z","created_at":"2026-12-25T12:00:00Z",
        "updated_at":"2026-12-25T12:00:00Z"}}"""
    private val madeTask = """{"id":"t9","company_id":"co1","title":"Order the valve","created_by_user_id":"u1","status":"open","done":false,
        "created_at":"2026-12-25T12:00:00Z","updated_at":"2026-12-25T12:00:00Z"}"""

    private suspend fun sendFirst() =
        outbox.sendFirstText("co1", firstText, "Maria Alvarez", listOf(OutboxMediaBytes("image/jpeg", byteArrayOf(1, 2))), "k1")

    private suspend fun makeTask() = outbox.createTask(
        "co1", "Order the valve", QueuedTask(buildJsonObject { put("title", "Order the valve") }, listOf("parts")), "k2",
    )

    @Test
    fun `a first text with no signal is kept with its photo and goes once there is one`() = runTest {
        signal = false
        assertNull(sendFirst())
        assertEquals("Maria Alvarez", store.rows.single().title)

        // The old words must not go out while somebody is changing them.
        outbox.hold("k1")
        signal = true
        answer = { MockResponse(code = 201, body = conversation) }
        outbox.flush()
        assertTrue(requests.isEmpty())
        outbox.changeWords("k1", "Hi, it's Sam from Brightside.")
        outbox.release("k1")
        outbox.flush()
        assertTrue(store.rows.isEmpty())
        val sent = requests.single()
        assertTrue("Hi, it's Sam from Brightside." in sent.body)
        assertEquals("/v1/conversations" to "k1", sent.path to sent.key)
        assertTrue("AQI=" in sent.body && "+14165550142" in sent.body)
        assertTrue(notices.isEmpty())
    }

    @Test
    fun `a first text that is turned down at once is not kept`() = runTest {
        answer = { MockResponse(code = 403, body = """{"error":{"code":"forbidden","message":"No."}}""") }
        assertTrue(runCatching { sendFirst() }.exceptionOrNull() is ApiException)
        assertTrue(store.rows.isEmpty())
        assertTrue(notices.isEmpty())
    }

    @Test
    fun `one that would arrive at night waits for a yes, and sending it again is that yes`() = runTest {
        signal = false
        sendFirst()
        signal = true
        answer = { MockResponse(code = 409, body = """{"error":{"code":"quiet_hours_confirmation_required","message":"It's late."}}""") }
        outbox.flush()
        val kept = store.rows.single()
        assertTrue(kept.blocked && kept.asksAboutNight)
        assertEquals(listOf("k1"), notices.map { it.localId })

        answer = { MockResponse(code = 201, body = conversation) }
        outbox.retry("k1")
        assertTrue("\"quiet_hours_confirmed\":true" in requests.last().body)
        assertTrue(store.rows.isEmpty())
    }

    @Test
    fun `one whose time went by with no signal goes at once when it is sent again`() = runTest {
        signal = false
        val text = firstText.copy(send_at = "2026-12-26T09:00:00Z", quiet_hours_confirmed = true)
        outbox.sendFirstText("co1", text, "Maria Alvarez", emptyList(), "k1")
        signal = true
        answer = { MockResponse(code = 422, body = """{"error":{"code":"validation_failed","message":"That time has already passed."}}""") }
        outbox.flush()
        assertTrue(store.rows.single().blocked)

        answer = { MockResponse(code = 201, body = conversation) }
        outbox.retry("k1")
        assertTrue("send_at" !in requests.last().body)
        assertTrue("quiet_hours_confirmed" !in requests.last().body)
        assertTrue(store.rows.isEmpty())
    }

    @Test
    fun `a new task with no signal is made later with its new tag, even after a refusal`() = runTest {
        signal = false
        assertNull(makeTask())
        signal = true
        answer = { MockResponse(code = 403, body = """{"error":{"code":"forbidden","message":"No."}}""") }
        outbox.flush()
        assertTrue(store.rows.single().blocked)
        requests.clear()

        outbox.changeWords("k2", "Order\ntwo valves")
        answer = { MockResponse(code = 201, body = if (it.path == "/v1/tasks") madeTask else """{"labels":[]}""") }
        outbox.retry("k2")
        outbox.flush()
        assertEquals(listOf("/v1/tasks", "/v1/tasks/t9/tags"), requests.map { it.path })
        assertEquals("k2", requests.first().key)
        assertTrue("Order two valves" in requests.first().body)
        assertTrue(store.rows.isEmpty())
    }

    @Test
    fun `a task made with a signal is answered at once, and its form adds the new tag`() = runTest {
        answer = { MockResponse(code = 201, body = madeTask) }
        assertEquals("t9", makeTask()?.id)
        assertEquals(listOf("/v1/tasks"), requests.map { it.path })
        assertTrue(store.rows.isEmpty())
    }
}
