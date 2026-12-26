package com.loonext.android.features.thread

import com.loonext.android.core.model.Message
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** A text that didn't go and was sent again is only the one sent last, on every client. */
class ResentTextsTest {
    @Serializable
    private data class Case(val name: String, val messages: List<Message>, val resent: Map<String, String>)

    @Test
    fun `the shared cases stand for each other the same way`() {
        val cases = Json.decodeFromString<List<Case>>(vectors().readText())
        assertTrue(cases.isNotEmpty())
        cases.forEach { case -> assertEquals(case.name, case.resent, resentTexts(case.messages)) }
    }

    private fun vectors(): File = generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "packages/shared/vectors/resent-texts.json") }
        .first { it.exists() }
}
