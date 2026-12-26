package com.loonext.android.features.thread

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The line under a customer's name picks the same thing on every client (D245). */
class ConversationLeadTest {
    @Serializable
    private data class Case(val name: String, val facts: LeadFacts, val lead: Lead?)

    @Test
    fun `the shared cases lead with the same thing`() {
        val cases = Json.decodeFromString<List<Case>>(vectors().readText())
        assertTrue(cases.isNotEmpty())
        cases.forEach { assertEquals(it.name, it.lead, conversationLead(it.facts)) }
    }

    @Test
    fun `a long text and a photo count for more than a short text`() {
        assertEquals(3, linesOf("Ok", hasMedia = false))
        assertEquals(5, linesOf("The kitchen faucet drips too, by the way. Could you look at that?", hasMedia = false))
        assertEquals(10, linesOf("", hasMedia = true))
    }

    private fun vectors(): File = generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "packages/shared/vectors/conversation-lead.json") }
        .first { it.exists() }
}
