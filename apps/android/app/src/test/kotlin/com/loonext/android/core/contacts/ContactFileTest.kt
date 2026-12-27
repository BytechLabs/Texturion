package com.loonext.android.core.contacts

import com.loonext.android.core.model.ImportResult
import java.io.File
import java.util.Base64
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The files people really have, from `packages/shared/vectors/contact-files.json`: Excel's
 * semicolons and Windows letters, and an Android phone's vCard. The server and the website run the
 * same cases, because the server refuses columns or properties it doesn't see itself.
 */
class ContactFileTest {
    private val cases = Json.parseToJsonElement(
        generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "packages/shared/vectors/contact-files.json") }
            .first { it.exists() }
            .readText(),
    ).jsonObject

    private fun cases(kind: String) = cases.getValue(kind).jsonArray.map { it.jsonObject }
    private fun JsonObject.text(key: String) = getValue(key).jsonPrimitive.contentOrNull
    private fun JsonObject.texts(key: String) = getValue(key).jsonArray.map { it.jsonPrimitive.content }
    private fun JsonObject.file(): ByteArray = Base64.getDecoder().decode(text("file"))

    @Test
    fun `a spreadsheet is read into the same rows as on the server`() {
        for (case in cases("csv")) {
            val text = ContactFile.text(case.file())
            assertEquals(case.text("name"), case.text("delimiter"), ContactFile.delimiter(text).toString())
            val rows = case.getValue("rows").jsonArray.map { row -> row.jsonArray.map { it.jsonPrimitive.content } }
            assertEquals(case.text("name"), rows, ImportColumns.parseRows(text))
        }
    }

    @Test
    fun `a vCard asks about the same properties as the server`() {
        for (case in cases("cards")) {
            assertEquals(case.text("name"), case.texts("properties"), VCardProperties.undeclared(case.file()))
        }
    }

    @Test
    fun `a card goes by the name written on it`() {
        for (case in cases("cards")) {
            val shown = case.texts("shown")
            val result = ImportResult(
                imported = 0,
                updated = 0,
                skipped = 0,
                errors = shown.indices.map { ImportResult.ImportRowError(it + 1, "no phone number") },
            )
            val names = ImportNames.of(ContactImportKind.VCARD, case.file(), emptyList(), result)
            assertEquals(case.text("name"), shown, shown.indices.map { names[it + 1].orEmpty() })
        }
    }

    @Test
    fun `the address column is the address`() {
        for (case in cases("headings")) {
            val headings = case.texts("headings")
            val found = ImportColumns.detectColumns(headings)["address"]?.let(headings::get)
            assertEquals(case.text("name"), case.text("address"), found)
        }
    }

    @Test
    fun `every Windows letter is read`() {
        val bytes = listOf(0x80, 0x85, 0x99, 0x9F, 0xA0, 0xFF).map { it.toByte() }.toByteArray()
        assertEquals("€…™Ÿ\u00A0ÿ", ContactFile.text(bytes))
    }
}
