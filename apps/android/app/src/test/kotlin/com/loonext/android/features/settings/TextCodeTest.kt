package com.loonext.android.features.settings

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TextCodeTest {
    @Test
    fun `draws every code the website draws`() {
        val vectors = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "packages/shared/vectors/text-code.json") }
            .first { it.exists() }
        val cases = Json.parseToJsonElement(vectors.readText()).jsonArray.map { it.jsonObject }
        assertTrue("no codes to compare", cases.isNotEmpty())
        for (case in cases) {
            val number = case.getValue("number").jsonPrimitive.content
            assertEquals(
                number,
                case.getValue("rows").jsonArray.map { it.jsonPrimitive.content },
                textCode(number)?.map { row -> row.joinToString("") { if (it) "1" else "0" } },
            )
        }
    }

    @Test
    fun `draws nothing for what isn't a number we give out`() {
        for (number in listOf("", "4155550100", "+441632960961", "+1415555010")) assertNull(textCode(number))
    }
}
