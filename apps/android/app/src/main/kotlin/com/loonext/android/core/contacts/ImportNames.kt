package com.loonext.android.core.contacts

import com.loonext.android.core.model.ImportResult

/**
 * Who each row or card of an imported file is. The server reports a problem by number only, and
 * "Row 41" says little to somebody who knows these people by name.
 */
object ImportNames {

    /** The names of the rows [result] mentions, by the server's number. Nameless ones are missing. */
    fun of(
        kind: ContactImportKind,
        bytes: ByteArray,
        declarations: List<String>,
        result: ImportResult,
    ): Map<Int, String> {
        val wanted = (result.errors + result.consent_refusals + result.detail_warnings)
            .mapTo(mutableSetOf()) { it.row }
        if (wanted.isEmpty()) return emptyMap()
        val text = String(bytes, Charsets.UTF_8)
        val names = when (kind) {
            ContactImportKind.CSV -> rowNames(text, declarations)
            ContactImportKind.VCARD -> cardNames(text)
        }
        return names.filterKeys { it in wanted }
    }

    /** From the columns somebody said hold the name, or else the number as the file has it. */
    private fun rowNames(text: String, declarations: List<String>): Map<Int, String> {
        val columns = declarations.mapNotNull(ImportColumns::parse).associate { it.action to it.index }
        val names = mutableMapOf<Int, String>()
        // The server counts every line, the header and the blank ones too.
        ImportColumns.parseLines(text).forEachIndexed { index, cells ->
            fun cell(action: String) = columns[action]?.let(cells::getOrNull)?.trim().orEmpty()
            val name = listOf(cell("first_name"), cell("last_name")).filter { it != "" }.joinToString(" ")
                .ifEmpty { cell("name") }
                .ifEmpty { cell(ImportColumns.FIELD_PHONE) }
            if (name != "") names[index + 1] = name
        }
        return names
    }

    private fun cardNames(text: String): Map<Int, String> {
        val names = mutableMapOf<Int, String>()
        var card = 0
        for (line in VCardProperties.unfold(text)) {
            if (line.trim().equals("BEGIN:VCARD", ignoreCase = true)) card++
            val parts = VCardProperties.lineValues(line)
            val (property, value) = parts.firstOrNull() ?: continue
            // An encoded name would show as its codes, so that card goes by its number.
            if (property != "FN" || card in names || parts.any { it.first == "FN;ENCODING" }) continue
            val name = ESCAPED.replace(value) { it.groupValues[1] }.trim()
            if (name != "") names[card] = name
        }
        return names
    }

    private val ESCAPED = Regex("""\\([,;\\])""")
}
