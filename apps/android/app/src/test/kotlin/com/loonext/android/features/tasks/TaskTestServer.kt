package com.loonext.android.features.tasks

import androidx.test.core.app.ApplicationProvider
import com.loonext.android.AppGraph
import com.loonext.android.end
import com.loonext.android.core.auth.Session
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.model.ChecklistChange
import com.loonext.android.core.model.ChecklistLine
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.rules.ExternalResource

internal const val CREW = """{"data":[
  {"id":"mem_1","user_id":"usr_1","role":"owner","created_at":"2026-01-01T00:00:00Z","display_name":"Jordan Lee"},
  {"id":"mem_2","user_id":"usr_2","role":"member","created_at":"2026-02-01T00:00:00Z","display_name":"Sam Okafor"}
],"next_cursor":null}"""

internal const val ONE_PERSON = """{"data":[
  {"id":"mem_1","user_id":"usr_1","role":"owner","created_at":"2026-01-01T00:00:00Z","display_name":"Jordan Lee"}
],"next_cursor":null}"""

/** The app over a server that keeps one task, makes the changes it's sent, and remembers them. */
internal class TaskTestServer(private val preferences: SessionPreferencesRule) : ExternalResource() {
    lateinit var graph: AppGraph
        private set
    private lateinit var server: MockWebServer

    val url: String get() = server.url("/").toString().trimEnd('/')

    @Volatile
    var task = JsonObject(emptyMap())

    /** Every write, oldest first: "PATCH /v1/tasks/t1 {…}". */
    val sent = CopyOnWriteArrayList<String>()

    /** The Idempotency-Key of each task made. */
    val keys = CopyOnWriteArrayList<String>()

    /** What names each text, so the same one sent again is still one text. */
    val sentKeys = CopyOnWriteArrayList<String>()

    /** Every read, oldest first: "GET /v1/tasks?q=tap". */
    val asked = CopyOnWriteArrayList<String>()

    /** Answers by "GET /v1/path", or with its "?query", over the ones below. */
    val answers = ConcurrentHashMap<String, MockResponse>()

    /** Refuses writes until it's cleared. */
    @Volatile
    var refusal: MockResponse? = null

    /** Answers a write by its route before anything else does, or null to leave it. */
    @Volatile
    var writes: (String) -> MockResponse? = { null }

    fun answer(route: String, body: String) {
        answers[route] = MockResponse(body = body)
    }

    /**
     * "Running late" by half an hour, for the visit of a customer who was told a quarter of an hour
     * after its time. Answers what they were told.
     */
    fun runsLate(zone: ZoneId, title: String = "Fix the sink"): ZonedDateTime {
        val promised = Instant.ofEpochSecond((Instant.now().epochSecond / 900 + 2) * 900).atZone(zone)
        val day = promised.toLocalDate()
        fun clock(minutes: Long) = promised.plusMinutes(minutes).toLocalTime().toString()
        answer(
            "GET /v1/planner/late",
            """{"to":"$day","visits":[{"task_id":"t1","title":"$title","date":"$day","start":"${clock(30)}","end":"${clock(90)}",
                "was":{"start":"${clock(0)}","end":"${clock(60)}"},"assignee_ids":["usr_1"]}],
                "save":[{"id":"b1","task_id":"t1","assignee_id":"usr_1","date":"$day","start":"${clock(30)}","end":"${clock(90)}"}],"texts":["t1"]}""",
        )
        val offers = """[{"id":"s1","task_id":"t1","conversation_id":"th1","recipient":"Maria Alvarez",
            "visit":{"at":"${promised.plusMinutes(30).toInstant()}","on":null,"timezone":"UTC"},
            "body":"Brightside Plumbing is running late, sorry. Your appointment is now at about ${clock(30).trimStart('0')} AM. Reply here if you need a different time."}]"""
        answer(
            "PUT /v1/planner/bookings",
            """{"week":{"today":"$day","days":[],"people":[],"tasks":[],"bookings":[]},"undo":{"remove":["b1"]},"offers":$offers}""",
        )
        // The same text, for whoever pressed "Don't send" and wants it back.
        answer("POST /v1/tasks/t1/late-text", """{"offers":$offers}""")
        answer("POST /v1/scheduled-messages/send", """{"sent":[{"id":"s1","sends_at":null}]}""")
        answers["POST /v1/scheduled-messages/drop"] = MockResponse(code = 204)
        return promised
    }

    override fun before() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = respond(request)
        }
        server.start()
        answer("GET /v1/members", CREW)
        graph = AppGraph(
            ApplicationProvider.getApplicationContext(),
            supabaseUrl = server.url("/gotrue").toString(),
            apiUrl = server.url("/").toString().trimEnd('/'),
            sessionPreferences = preferences.dataStore,
        )
        runBlocking {
            // One file for the whole run, so a change an earlier test left waiting would be sent here.
            graph.outbox.store.clear()
            graph.sessionStore.save(
                Session("token-1", "refresh-1", System.currentTimeMillis() / 1000 + 3600, "usr_1", "jordan@example.com"),
            )
        }
    }

    override fun after() {
        graph.end()
        server.close()
    }

    private fun respond(request: RecordedRequest): MockResponse {
        val path = request.url.encodedPath
        val route = "${request.method} $path"
        val read = request.method == "GET"
        val query = request.url.query?.let { "?$it" }.orEmpty()
        if (read) {
            asked += "$route$query"
        } else {
            val body = request.body?.utf8().orEmpty()
            // Lou's reading of a text and the report on it are not changes to a task.
            if (path != "/v1/tasks/enrich") sent += "$route$query $body".trim()
            request.headers["Idempotency-Key"]?.let { key -> if (route == "POST /v1/tasks") keys += key else sentKeys += key }
            refusal?.let { return it }
            writes(route)?.let { return it }
            if (path.startsWith("/v1/tasks/t1/checklist")) return changeChecklist(request.method, path.substringAfter("checklist").trim('/'), body)
            if (path == "/v1/tasks/t1" && request.method == "PATCH") change(Json.parseToJsonElement(body).jsonObject)
            if (path == "/v1/tasks/t1/subscription") task = JsonObject(task + ("subscribed" to JsonPrimitive(request.method != "DELETE")))
            if (path == "/v1/tasks/t1/confirmation") {
                val confirmed = Json.parseToJsonElement(body).jsonObject["confirmed"] == JsonPrimitive(true)
                task = JsonObject(task + ("confirmed_at" to if (confirmed) JsonPrimitive("2026-12-23T10:00:00Z") else JsonNull))
            }
        }
        (answers["$route$query"] ?: answers[route])?.let { return it }
        return when {
            path == "/v1/me" -> MockResponse(body = """{"user_id":"usr_1","display_name":"Jordan Lee","memberships":[]}""")
            path == "/v1/tasks" && !read -> MockResponse(code = 201, body = "$task")
            path == "/v1/tasks/t1" && request.method != "DELETE" -> MockResponse(body = "$task")
            path == "/v1/tasks/t1/activity" && !read -> MockResponse(code = 201, body = """{"kind":"comment","id":"n9","created_at":"2026-12-23T10:00:00Z"}""")
            read -> MockResponse(body = EMPTY_PAGE)
            else -> MockResponse(body = "{}")
        }
    }

    private fun changeChecklist(method: String, line: String, body: String): MockResponse {
        val sent = if (body.isEmpty()) JsonObject(emptyMap()) else Json.parseToJsonElement(body).jsonObject
        val lines = task["checklist"]?.let { Json.decodeFromJsonElement<List<ChecklistLine>>(it) }.orEmpty()
        val change = when (method) {
            "DELETE" -> ChecklistChange(remove = line)
            "POST" -> ChecklistChange(
                add = Json.decodeFromJsonElement<List<ChecklistLine>>(sent.getValue("items")),
                at = sent["at"]?.let { Json.decodeFromJsonElement<Int>(it) },
            )
            else -> Json.decodeFromJsonElement<ChecklistChange>(sent).copy(id = line)
        }
        val list = Json.encodeToJsonElement(change.applyTo(lines))
        task = JsonObject(task + ("checklist" to list))
        return MockResponse(body = """{"checklist":$list}""")
    }

    private fun change(body: JsonObject) {
        val address = body["address"]
        val parts = when (address) {
            null -> emptyMap()
            is JsonObject -> address.mapKeys { (key, _) -> "addr_$key" }
            else -> listOf("street", "unit", "city", "state", "postal_code", "country", "provenance").associate { "addr_$it" to JsonNull }
        }
        // A task has one or the other.
        val due: Map<String, JsonElement> = when {
            "due_on" in body -> mapOf("due_at" to JsonNull)
            "due_at" in body -> mapOf("due_on" to JsonNull)
            else -> emptyMap()
        }
        task = JsonObject(task + (body - setOf("address", "scope")) + parts + due)
    }

    companion object {
        /** Where it is some time after eight, so that no time of a test is on another day. */
        fun zoneWhereItIsMorning(): ZoneOffset = ZoneOffset.ofHours(8 - ZonedDateTime.now(ZoneOffset.UTC).hour)

        const val EMPTY_PAGE = """{"data":[],"next_cursor":null}"""

        /** [fields] is JSON, such as `"done":true`. */
        fun task(title: String, vararg fields: String): JsonObject {
            val all = listOf(
                """"id":"t1","company_id":"co_1","number":142,"viewer_level":"text","created_by_user_id":"usr_1","subscribed":true""",
                """"created_at":"2026-12-20T15:00:00Z","updated_at":"2026-12-20T15:00:00Z"""",
                """"title":${JsonPrimitive(title)}""",
            ) + fields
            return Json.parseToJsonElement(all.joinToString(",", "{", "}")).jsonObject
        }
    }
}
