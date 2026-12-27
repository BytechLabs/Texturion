package com.loonext.android.features.thread

import com.loonext.android.core.compose.OnMyWay
import com.loonext.android.core.compose.OnTheWay
import com.loonext.android.core.model.Message
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.Instant

/** Who told the customer they are coming is read the same on every client (D245). */
class OnTheWayTest {
    @Serializable
    private data class Way(val by: String, val there_at: String, val driving: Boolean)

    @Serializable
    private data class Case(val name: String, val texts: List<JsonObject>, val now: String, val way: Way?)

    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun `the shared cases say the same person is on the way`() {
        val cases = json.decodeFromString<List<Case>>(vectors().readText())
        assertTrue(cases.isNotEmpty())
        cases.forEach { case ->
            val texts = case.texts.mapIndexed { at, text ->
                val whole = JsonObject(text + mapOf("id" to JsonPrimitive("m$at"), "conversation_id" to JsonPrimitive("c1")))
                json.decodeFromJsonElement(Message.serializer(), whole)
            }
            val way = case.way?.let { OnTheWay(it.by, Instant.parse(it.there_at), it.driving) }
            assertEquals(case.name, way, OnMyWay.onTheWay(texts, Instant.parse(case.now)))
        }
    }

    private fun vectors(): File = generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "packages/shared/vectors/on-the-way.json") }
        .first { it.exists() }
}
