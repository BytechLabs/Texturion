package com.loonext.android.core.net

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ApiPathTest {
    private val base = "https://api.example.test"
    private val id = "c0000000-0000-4000-8000-000000000001"

    @Test
    fun `a value stays one segment of the path it is placed in`() {
        assertEquals(id, pathSegment(id))
        assertEquals("a%2Fb%3Fc%23d", pathSegment("a/b?c#d"))
        assertEquals("a%252Fb", pathSegment("a%2Fb"))
        assertEquals("v3:leg-1_a", pathSegment("v3:leg-1_a"))
        assertEquals(
            listOf("v1", "tasks", "a/b?c", "comments"),
            apiUrl(base, "/v1/tasks/${pathSegment("a/b?c")}/comments").pathSegments,
        )
    }

    @Test
    fun `a value that names no record is not looked up`() {
        for (value in listOf("", ".", "..", "%2e%2E", "%2e")) {
            if (value.startsWith("%")) {
                assertEquals(listOf("v1", "tasks", value), apiUrl(base, "/v1/tasks/${pathSegment(value)}").pathSegments)
            } else {
                assertEquals(404, assertThrows(ApiException::class.java) { pathSegment(value) }.httpStatus)
            }
        }
    }

    @Test
    fun `a path that would resolve to another route is refused`() {
        for (path in listOf("/v1/tasks/../me", "/v1/tasks/%2e%2e/me", "/v1/tasks?a=b", "/v1/tasks#a", "v1/tasks")) {
            assertThrows(path, ApiException::class.java) { apiUrl(base, path) }
        }
    }

    @Test
    fun `query values are encoded and empty ones are left out`() {
        assertEquals(
            "$base/v1/search?q=a%26b",
            apiUrl(base, "/v1/search", mapOf("q" to "a&b", "cursor" to null)).toString(),
        )
        assertEquals("$base/prefix/v1/me", apiUrl("$base/prefix", "/v1/me").toString())
    }

    @Test
    fun `only a whole record id is one`() {
        assertEquals(id, id.asRecordId())
        for (value in listOf(null, "", "thread-1", "$id/read", " $id", "$id\n", id.dropLast(1))) {
            assertNull(value.asRecordId())
        }
    }

    @Test
    fun `every value in an API path is placed with pathSegment`() {
        val sources = File(mainSources()).walkTopDown().filter { it.extension == "kt" }.toList()
        assertTrue(sources.size > 100)
        val path = Regex("\"(?:\\\$baseUrl)?/v1/[^\"\\n]*")
        val bad = sources.flatMap { file ->
            path.findAll(file.readText()).map { it.value }.filter { found ->
                // A path that stops at a slash is waiting for a value to be added to it.
                if (found.endsWith("/")) return@filter found != "\"/v1/calls/live/" || file.name != "ApiClient.kt"
                val rest = found.replace(Regex("\\\$\\{pathSegment\\([\\w.]+\\)\\}"), "").replace("\$baseUrl", "")
                '$' in rest || '?' in rest
            }.map { "${file.name}: $it" }
        }
        assertEquals(emptyList<String>(), bad)
    }

    private fun mainSources(): String =
        listOf("src/main/kotlin", "app/src/main/kotlin", "apps/android/app/src/main/kotlin").first { File(it).isDirectory }
}
