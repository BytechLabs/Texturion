package com.loonext.android.core.auth

import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Test

class SupabaseAuthEnrolTest {
    @Test
    fun `starting setup again removes the one that was never finished`() = runBlocking {
        MockWebServer().use { server ->
            server.start()
            server.enqueue(
                MockResponse(
                    code = 200,
                    body = """
                        {"factors":[
                          {"id":"unfinished","status":"unverified"},
                          {"id":"in-use","status":"verified"}
                        ]}
                    """.trimIndent(),
                ),
            )
            server.enqueue(MockResponse(code = 200, body = "{}"))
            server.enqueue(MockResponse(code = 200, body = """{"id":"fresh"}"""))
            val auth = SupabaseAuth(OkHttpClient(), server.url("/").toString().trimEnd('/'), "test-key")

            auth.enrollTotp("session", "Loonext")

            val sent = List(3) {
                val request = checkNotNull(server.takeRequest(1, TimeUnit.SECONDS))
                "${request.method} ${request.url.encodedPath}"
            }
            assertEquals(
                listOf(
                    "GET /auth/v1/user",
                    "DELETE /auth/v1/factors/unfinished",
                    "POST /auth/v1/factors",
                ),
                sent,
            )
        }
    }
}
