package com.loonext.android.core.realtime

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class RealtimeFramesTest {
    private class Socket(private val request: Request) : WebSocket {
        val sent = mutableListOf<String>()
        var closed = false

        override fun request() = request
        override fun queueSize() = 0L
        override fun send(text: String) = sent.add(text)
        override fun send(bytes: ByteString) = false
        override fun close(code: Int, reason: String?): Boolean {
            closed = true
            return true
        }
        override fun cancel() = Unit
    }

    private class Server : WebSocket.Factory {
        lateinit var socket: Socket
        lateinit var listener: WebSocketListener

        override fun newWebSocket(request: Request, listener: WebSocketListener): WebSocket {
            this.listener = listener
            return Socket(request).also { socket = it }
        }

        fun deliver(frame: String) = listener.onMessage(socket, frame)
    }

    @Test
    fun `a change is about one customer, or about several at once`() {
        fun changed(payload: String) = RealtimeEvent("contact.changed", Json.parseToJsonElement(payload).jsonObject)
        assertTrue(changed("""{"contact_id":"k1"}""").changesContact("k1"))
        assertFalse(changed("""{"contact_id":"k1"}""").changesContact("k2"))
        assertTrue(changed("""{"contact_id":null}""").changesContact("k2"))
        assertFalse(changed("""{"contact_id":null}""").changesContact(null))
        assertFalse(RealtimeEvent("task.changed", Json.parseToJsonElement("{}").jsonObject).changesContact("k1"))
    }

    @Test
    fun `a read is only for its own person`() {
        fun event(name: String) = RealtimeEvent(name, Json.parseToJsonElement("""{"user_id":"u1"}""").jsonObject)
        assertTrue(event("read.conversation").isReadBy("u1"))
        assertFalse(event("read.conversation").isReadBy("u2"))
        assertFalse(event("task.changed").isReadBy("u1"))
    }

    private val presence = "realtime:company:c1:number:n1:presence"

    private fun TestScope.connected(server: Server, scope: CoroutineScope = backgroundScope): RealtimeClient {
        val client = RealtimeClient(server, "https://example.supabase.co", "pk", scope)
        client.connect("c1", "token", listOf("n1"), "me")
        runCurrent()
        server.deliver("""{"topic":"realtime:company:c1","event":"phx_reply","payload":{"status":"ok"}}""")
        return client
    }

    private fun meta(user: String) =
        """{"$user":{"metas":[{"user_id":"$user","conversation_id":"t1","display_name":"Dana","at":5,"typing":false}]}}"""

    @Test
    fun `a frame with fields of the wrong type is ignored and the next one is read`() = runTest {
        val server = Server()
        val client = connected(server)
        for (frame in listOf(
            "[]",
            "nonsense",
            """{"event":{},"topic":"$presence","payload":{}}""",
            """{"event":"broadcast","topic":[],"payload":{"event":[]}}""",
            """{"event":"presence_state","topic":["x"],"payload":{}}""",
            """{"event":"phx_reply","topic":"phoenix","payload":{"status":{}}}""",
            """{"event":"presence_state","topic":"$presence","payload":{"a":{"metas":"x"},"b":[]}}""",
        )) {
            server.deliver(frame)
        }

        server.deliver("""{"event":"presence_state","topic":"$presence","payload":${meta("dana")}}""")

        assertEquals("Dana", presenceEntries(client.presence.value.getValue(presence)).single().displayName)
        assertEquals(RealtimeState.Joined, client.state.value)
    }

    @Test
    fun `disconnecting closes the channels and forgets who was here`() = runTest {
        val server = Server()
        val client = connected(server)
        val late = """{"event":"presence_state","topic":"$presence","payload":${meta("dana")}}"""
        server.deliver(late)

        client.disconnect()
        server.deliver(late)

        assertTrue(server.socket.closed)
        assertEquals(emptyMap<String, PresenceMap>(), client.presence.value)
        assertEquals(RealtimeState.Disconnected, client.state.value)
    }
}
