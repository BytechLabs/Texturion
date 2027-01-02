package com.loonext.android.features.tasks

import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionSource
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.data.OfflineReadCache
import com.loonext.android.core.model.Contact
import com.loonext.android.core.net.ApiClient
import com.loonext.android.features.thread.MessagingRepository
import java.time.LocalDate
import java.util.concurrent.CopyOnWriteArrayList
import javax.crypto.KeyGenerator
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import mockwebserver3.SocketEffect
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

private fun id(n: Int) = "aaaa0000-0000-4000-8000-00000000000$n"

/** D352: somebody's own day opens with no signal, also what they never looked at before. */
class MyDayTest {
    @get:Rule val temp = TemporaryFolder()

    private val asked = CopyOnWriteArrayList<String>()
    private val server = MockWebServer()
    private var elapsed = 0L
    private var status = 200
    private var refused: String? = null
    private var broken: String? = null
    private var signal = true

    private val api by lazy {
        val session = object : SessionSource {
            override val session = MutableStateFlow<Session?>(Session("jwt", "refresh", System.currentTimeMillis() / 1000 + 3600, "me", "a@example.test"))
            override suspend fun current() = session.value
            override suspend fun save(session: Session) = Unit
            override suspend fun clear() = Unit
        }
        val url = server.url("/").toString().trimEnd('/')
        val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
        ApiClient(OkHttpClient(), url, session, SupabaseAuth(OkHttpClient(), url, "pk"), OfflineReadCache(temp.newFolder(), key))
    }
    private val day by lazy { MyDay(api) { elapsed } }

    /** Wednesday. */
    private val today = LocalDate.parse("2027-01-06")
    private val monday = LocalDate.parse("2027-01-04")

    private fun booking(n: Int, date: String, who: String?) =
        """{"id":"b$n","task_id":"${id(n)}","assignee_id":${who?.let { "\"$it\"" }},"date":"$date","start":"09:00","end":"10:00"}"""

    @Before
    fun setUp() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (!signal) return MockResponse.Builder().onResponseStart(SocketEffect.CloseSocket()).build()
                val path = request.url.encodedPath
                asked += path + (request.url.queryParameter("day")?.let { "?$it" } ?: "")
                val last = path.substringAfterLast('/')
                val body = when {
                    path == "/v1/planner" -> """{"today":"2027-01-06","days":["2027-01-04"],"people":[],"tasks":[],"bookings":[
                        ${booking(1, "2027-01-06", "me")},${booking(2, "2027-01-07", "me")},${booking(3, "2027-01-08", "me")},
                        ${booking(4, "2027-01-06", "sam")},${booking(5, "2027-01-06", null)}]}"""
                    last == "activity" -> """{"data":[{"kind":"comment","id":"n1","body":"The gate code is 4410","created_at":"2027-01-05T10:00:00Z"}],"next_cursor":null}"""
                    path.startsWith("/v1/tasks/") -> """{"id":"$last","company_id":"c1","title":"Job $last","contact":{"id":"${id(9)}"},
                        "created_by_user_id":"me","created_at":"2027-01-01T00:00:00Z","updated_at":"2027-01-01T00:00:00Z"}"""
                    else -> """{"id":"$last","phone_e164":"+14165550142","created_at":"2027-01-01T00:00:00Z","updated_at":"2027-01-01T00:00:00Z"}"""
                }
                if (path == broken) return MockResponse(code = 503, body = "{}")
                return if (status == 200 && path != refused) MockResponse(body = body) else MockResponse(code = if (status == 200) 404 else status, body = "{}")
            }
        }
        server.start()
    }

    @After
    fun tearDown() = server.close()

    @Test
    fun `today and tomorrow open with no signal, with the task and the customer`() = runTest {
        day.keep("c1", "me", today)
        // Nobody else's visits, and nothing later.
        assertEquals(
            listOf(
                "/v1/planner?2027-01-04", "/v1/tasks/${id(1)}/activity", "/v1/tasks/${id(1)}",
                "/v1/tasks/${id(2)}/activity", "/v1/tasks/${id(2)}", "/v1/contacts/${id(9)}",
            ),
            asked.toList(),
        )

        server.close()
        assertEquals(5, PlannerApi(api, "c1").keptWeek(monday)?.bookings?.size)
        assertEquals(listOf(true, true, false), (1..3).map { api.isKept("/v1/tasks/${id(it)}", "c1") })
        assertEquals("Job ${id(1)}", TaskMutations(api).detail("c1", id(1)).title)
        assertEquals("The gate code is 4410", TaskMutations(api).activity("c1", id(1)).data.single().body)
        assertEquals("+14165550142", MessagingRepository(api).contact("c1", id(9)).phone_e164)
    }

    @Test
    fun `it is read again after half an hour, or on another day`() = runTest {
        day.keep("c1", "me", today)
        val once = asked.size
        day.keep("c1", "me", today)
        assertEquals(once, asked.size)
        elapsed = 30 * 60 * 1000L
        day.keep("c1", "me", today)
        assertEquals(2 * once, asked.size)
        // The weekend is close, so the next week is kept too.
        asked.clear()
        day.keep("c1", "me", LocalDate.parse("2027-01-08"))
        assertEquals(listOf("/v1/planner?2027-01-04", "/v1/planner?2027-01-11"), asked.take(2))
    }

    @Test
    fun `a change in the Planner drops the old weeks and reads only those again`() = runTest {
        day.keep("c1", "me", today)
        asked.clear()
        api.raw("PUT", "/v1/planner/bookings", body = "{}", companyId = "c1")
        signal = false
        assertTrue(PlannerApi(api, "c1").keptWeek(monday) == null)
        signal = true
        day.keep("c1", "me", today)
        day.keep("c1", "me", today)
        assertEquals(listOf("/v1/planner/bookings", "/v1/planner?2027-01-04"), asked.toList())
    }

    @Test
    fun `what the phone kept is not taken for a fresh answer`() = runTest {
        day.keep("c1", "me", today)
        asked.clear()
        signal = false
        elapsed = 30 * 60 * 1000L
        day.keep("c1", "me", today)
        signal = true
        day.keep("c1", "me", today)
        assertEquals(6, asked.size)
    }

    @Test
    fun `one task that is gone doesn't cost the others`() = runTest {
        refused = "/v1/tasks/${id(1)}"
        day.keep("c1", "me", today)
        assertEquals("/v1/contacts/${id(9)}", asked.last())
    }

    @Test
    fun `a planner change whose answer was lost is looked at again, and the week stays meanwhile`() = runTest {
        day.keep("c1", "me", today)
        signal = false
        runCatching { api.raw("PUT", "/v1/planner/bookings", body = "{}", companyId = "c1") }
        assertEquals(5, PlannerApi(api, "c1").keptWeek(monday)?.bookings?.size)
        signal = true
        asked.clear()
        day.keep("c1", "me", today)
        assertEquals(listOf("/v1/planner?2027-01-04"), asked.toList())
    }

    @Test
    fun `a deleted customer takes everything along, for their name is in the task too`() = runTest {
        day.keep("c1", "me", today)
        refused = "/v1/contacts/${id(9)}"
        assertTrue(api.renewKeptContact("c1", id(9)))
        signal = false
        assertTrue(runCatching { TaskMutations(api).detail("c1", id(1)) }.isFailure)
        signal = true
        asked.clear()
        // One the phone doesn't keep isn't read for a change somewhere else.
        assertFalse(api.renewKeptContact("c1", id(9)))
        assertTrue(asked.isEmpty())
        day.keepAgain()
        assertEquals(6, asked.size)
    }

    @Test
    fun `after several customers changed at once only those of the day are read again`() = runTest {
        day.keep("c1", "me", today)
        asked.clear()
        assertTrue(api.renewKeptContact("c1", null))
        day.keepAgain()
        assertEquals(listOf("/v1/contacts/${id(9)}"), asked.toList())
    }

    @Test
    fun `a customer deleted while the app was closed goes with the next day that is read`() = runTest {
        val before = "/v1/contacts/${id(8)}"
        api.get<Contact>(before, companyId = "c1")
        temp.root.walk().filter { it.name.startsWith("contact-") }.forEach { it.setLastModified(System.currentTimeMillis() - 60_000) }
        day.keep("c1", "me", today)
        signal = false
        assertTrue(runCatching { api.get<Contact>(before, companyId = "c1") }.isFailure)
        assertTrue(runCatching { MessagingRepository(api).contact("c1", id(9)) }.isSuccess)
    }

    @Test
    fun `nothing stays once a number or a role is gone, and a new number changes nothing`() = runTest {
        assertFalse(api.keepOnlyFor("c1", listOf("n1", "n2", "role:member")))
        day.keep("c1", "me", today)
        assertFalse(api.keepOnlyFor("c1", listOf("n1", "n2", "n3", "role:member")))
        signal = false
        assertTrue(runCatching { TaskMutations(api).detail("c1", id(1)) }.isSuccess)
        assertTrue(api.keepOnlyFor("c1", listOf("n1", "n3", "role:member")))
        assertTrue(runCatching { TaskMutations(api).detail("c1", id(1)) }.isFailure)
        assertFalse(api.keepOnlyFor("c1", listOf("n1", "n3", "role:member")))
    }

    @Test
    fun `one task the server can't read doesn't cost the others, and is asked for again soon`() = runTest {
        broken = "/v1/tasks/${id(1)}/activity"
        day.keep("c1", "me", today)
        assertEquals("/v1/contacts/${id(9)}", asked.last())
        broken = null
        asked.clear()
        elapsed = 2 * 60 * 1000L
        day.keep("c1", "me", today)
        assertEquals(6, asked.size)
    }

    @Test
    fun `a server in trouble is asked again after two minutes`() = runTest {
        status = 503
        day.keep("c1", "me", today)
        day.keep("c1", "me", today)
        assertEquals(1, asked.size)
        status = 200
        elapsed = 2 * 60 * 1000L
        day.keep("c1", "me", today)
        assertEquals(7, asked.size)
    }

    @Test
    fun `a role that can't see the Planner is asked once`() = runTest {
        status = 403
        day.keep("c1", "me", today)
        day.keep("c1", "me", today)
        assertEquals(1, asked.size)
    }
}
