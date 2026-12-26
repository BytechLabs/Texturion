package com.loonext.android.core.dashboard

import java.io.File
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Test

/** The list For you leads with (D247), against the examples the website and the iPhone run too. */
class NeedsYouTest {
    @Serializable
    private data class Row(
        val kind: String,
        val id: String,
        val at: String? = null,
        val late: Boolean = false,
    )

    @Serializable
    private data class Example(
        val name: String,
        val needs: List<Row>,
        val order: List<String>,
        val first: List<String>,
    )

    private data class Listed(
        override val kind: NeedKind,
        override val id: String,
        override val at: String?,
        override val late: Boolean,
    ) : Need

    @Test
    fun `every shared example`() {
        val examples = Json.decodeFromString<List<Example>>(sharedFile("packages/shared/vectors/needs-you.json"))
        assertEquals(7, examples.size)
        for (example in examples) {
            val needs = example.needs.map { row ->
                Listed(NeedKind.entries.single { it.wire == row.kind }, row.id, row.at, row.late)
            }
            val inOrder = NeedsYou.inOrder(needs)
            assertEquals(example.name, example.order, inOrder.map { it.id })
            assertEquals(example.name, example.first, NeedsYou.first(inOrder).map { it.id })
        }
    }

    private fun sharedFile(path: String): String =
        generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, path) }.first { it.exists() }.readText()
}
